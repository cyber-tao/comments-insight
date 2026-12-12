import { Comment, Platform } from '../types';
import { PageController } from './PageController';
import { Logger } from '@/utils/logger';
import { ErrorCode, ExtensionError } from '@/utils/error-types';
import { ConfiguredStrategy } from './strategies/ConfiguredStrategy';
import type { ProgressCallback } from './strategies/ExtractionStrategy';
import {
  EXTRACTION,
  EXTRACTION_DEFAULTS,
  EXTRACTION_PROGRESS,
  ANALYSIS_FORMAT,
  MESSAGES,
} from '@/config/constants';
import { getCurrentHostname } from '@/utils/url';
import { sendMessage } from '@/utils/chrome-message';
import { countComments, trimCommentsToDepth, trimCommentsToLimit } from '@/utils/comment-tree';
import { CrawlingConfig } from '../types';

export class CommentExtractor {
  constructor(private pageController: PageController) {}

  async extractWithRule(
    maxComments: number,
    platform: Platform,
    onProgress?: ProgressCallback,
    signal?: AbortSignal,
    maxReplyDepth: number = EXTRACTION_DEFAULTS.MAX_REPLY_DEPTH,
  ): Promise<Comment[]> {
    Logger.info('[CommentExtractor] Starting extraction process', {
      maxComments,
      maxReplyDepth,
    });

    // Resolve again when the queued task actually runs. A missing rule must
    // never change a local extraction into an AI request.
    let config: CrawlingConfig | null;
    try {
      const response = await sendMessage<{ config?: CrawlingConfig | null; error?: unknown }>({
        type: MESSAGES.GET_CRAWLING_CONFIG,
        payload: { domain: getCurrentHostname() },
      });
      if (!response || response.error !== undefined || response.config === undefined) {
        throw new Error('Invalid rule lookup response');
      }
      config = response.config;
    } catch (error) {
      Logger.warn('[CommentExtractor] Rule lookup failed', { error });
      throw new ExtensionError(
        ErrorCode.STORAGE_READ_ERROR,
        'Failed to read extraction rule',
        {
          messageKey: 'errors.storageReadError',
        },
        true,
      );
    }
    if (!config) {
      throw new ExtensionError(ErrorCode.INVALID_CONFIG, 'No extraction rule for this page', {
        messageKey: 'errors.crawlingRuleMissing',
      });
    }
    const strategy = new ConfiguredStrategy(this.pageController, config);
    try {
      const validationBuffer = Math.min(
        EXTRACTION.VALIDATION_BUFFER_MAX,
        Math.max(
          EXTRACTION.VALIDATION_BUFFER_MIN,
          Math.ceil(maxComments * EXTRACTION.VALIDATION_BUFFER_RATIO),
        ),
      );
      const targetComments = maxComments + validationBuffer;
      const progressAdapter: ProgressCallback | undefined = onProgress
        ? (progress, message, stage, current, total) => {
            const safeCurrent =
              typeof current === 'number' ? Math.min(current, maxComments) : current;
            const safeTotal = typeof total === 'number' ? maxComments : total;
            onProgress(progress, message, stage, safeCurrent, safeTotal);
          }
        : undefined;

      // Execute strategy
      const comments = await strategy.execute(
        targetComments,
        platform,
        progressAdapter,
        signal,
        maxReplyDepth,
      );

      const rawTotal = Math.min(countComments(comments), maxComments);
      onProgress?.(EXTRACTION_PROGRESS.VALIDATING, '', 'validating', 0, Math.max(1, rawTotal));
      const validComments = this.validateComments(comments, platform);
      const depthLimited = trimCommentsToDepth(validComments, maxReplyDepth);
      const limitedComments = trimCommentsToLimit(depthLimited, maxComments);
      const finalCount = countComments(limitedComments);
      onProgress?.(
        EXTRACTION_PROGRESS.VALIDATING,
        '',
        'validating',
        Math.max(1, finalCount),
        Math.max(1, finalCount),
      );

      return limitedComments;
    } finally {
      strategy.cleanup();
    }
  }

  private validateComments(comments: Comment[], platform: Platform): Comment[] {
    return comments.reduce<Comment[]>((acc, comment) => {
      // Must have content
      if (!comment.content || comment.content.trim().length === 0) {
        return acc;
      }

      // Must have username
      if (!comment.username || comment.username.trim().length === 0) {
        return acc;
      }

      const validReplies = Array.isArray(comment.replies)
        ? this.validateComments(comment.replies, platform)
        : [];

      acc.push({
        ...comment,
        platform, // Ensure platform is set
        likes: Math.max(0, typeof comment.likes === 'number' ? comment.likes : 0),
        timestamp: comment.timestamp || ANALYSIS_FORMAT.UNKNOWN_TIMESTAMP,
        replies: validReplies,
      });

      return acc;
    }, []);
  }
}

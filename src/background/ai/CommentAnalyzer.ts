import {
  AIConfig,
  AIStreamProgress,
  Comment,
  AnalysisResult,
  AnalysisMetadata,
  TaskProgressMessageParams,
} from '../../types';
import { Logger } from '../../utils/logger';
import { createAIError, ErrorCode, ExtensionError } from '../../utils/errors';
import { AI as AI_CONST, LANGUAGES, TEXT, ANALYSIS_FORMAT } from '@/config/constants';
import { Tokenizer } from '../../utils/tokenizer';
import { runWithConcurrencyLimit } from '../../utils/promise';
import i18n from '@/utils/i18n';

import { PromptBuilder } from './PromptBuilder';
import { AIService } from '../AIService';

interface AnalysisProgressUpdate {
  current: number;
  total: number;
  stageMessage: string;
  stageMessageKey?: string;
  stageMessageParams?: TaskProgressMessageParams;
}

type AnalysisProgressCallback = (progress: AnalysisProgressUpdate) => void;

export class CommentAnalyzer {
  constructor(private readonly aiService: AIService) {}

  async analyzeComments(
    comments: Comment[],
    config: AIConfig,
    promptTemplate: string,
    language?: string,
    metadata?: AnalysisMetadata,
    signal?: AbortSignal,
    timeout?: number,
    onProgress?: AnalysisProgressCallback,
  ): Promise<AnalysisResult> {
    const resolvedLanguage = language || LANGUAGES.DEFAULT;
    const sanitizedMetadata = this.sanitizeAnalysisMetadata(metadata);
    const promptOverheadTokens = this.estimateAnalysisPromptOverheadTokens(
      promptTemplate,
      sanitizedMetadata,
      resolvedLanguage,
    );
    const batches = this.splitCommentsForAnalysis(comments, config, promptOverheadTokens);
    if (!batches.length) {
      throw createAIError(ErrorCode.AI_INVALID_RESPONSE, TEXT.NO_ANALYZABLE_COMMENTS, {}, false);
    }

    // Validate the actual rendered requests before sending any batch. A custom
    // template may interpolate the same comment data more than once.
    const budget =
      config.contextWindowSize -
      (config.maxOutputTokens || AI_CONST.DEFAULT_MAX_OUTPUT_TOKENS) -
      AI_CONST.INPUT_TOKEN_BUFFER;
    const prompts: string[] = [];
    const prepare = (batch: Comment[]) => {
      const { text, total } = PromptBuilder.serializeCommentsDense(batch);
      const prompt = PromptBuilder.buildAnalysisPromptWrapper(
        text,
        promptTemplate,
        sanitizedMetadata,
        total,
        resolvedLanguage,
      );
      if (Tokenizer.estimateTokens(prompt) <= budget) {
        prompts.push(prompt);
        return;
      }
      if (batch.length === 1) {
        throw createAIError(
          ErrorCode.INVALID_CONFIG,
          'The rendered analysis prompt exceeds the context window. Shorten the template or increase the window.',
          { messageKey: 'errors.analysisContextExceeded' },
          false,
        );
      }
      const middle = Math.floor(batch.length / 2);
      prepare(batch.slice(0, middle));
      prepare(batch.slice(middle));
    };
    batches.forEach(prepare);

    Logger.info('[CommentAnalyzer] Analyzing comments', {
      batches: prompts.length,
    });

    const progressTracker = this.createAnalysisProgressTracker(prompts.length, onProgress);
    progressTracker.reportWaiting();

    if (prompts.length === 1) {
      const result = await this.analyzeSingleBatch(
        prompts[0],
        config,
        signal,
        timeout,
        (progress) => progressTracker.reportStreamProgress(0, progress),
      );
      progressTracker.reportBatchComplete(0);
      progressTracker.reportAllComplete();
      return result;
    } else {
      const tasks = prompts.map((prompt, index) => async () => {
        try {
          const result = await this.analyzeSingleBatch(
            prompt,
            config,
            signal,
            timeout,
            (progress) => progressTracker.reportStreamProgress(index, progress),
          );
          progressTracker.reportBatchComplete(index);
          return { ok: true as const, result };
        } catch (error) {
          if (error instanceof ExtensionError && error.code === ErrorCode.TASK_CANCELLED) {
            throw error;
          }
          Logger.error(`[CommentAnalyzer] Analysis batch ${index + 1} failed`, { error });
          return { ok: false as const, error };
        }
      });

      const results = await runWithConcurrencyLimit(tasks, AI_CONST.MAX_CONCURRENT_REQUESTS);
      const failed = results.filter((item) => !item.ok);
      if (failed.length > 0) {
        throw createAIError(
          ErrorCode.AI_INVALID_RESPONSE,
          `${failed.length} analysis batch${failed.length === 1 ? '' : 'es'} failed; no partial report was saved`,
          { totalBatches: results.length, failedBatches: failed.length },
          false,
        );
      }

      const successful = results.filter((item) => item.ok).map((item) => item.result);
      const merged = PromptBuilder.mergeAnalysisResults(successful, resolvedLanguage);
      progressTracker.reportAllComplete();
      return merged;
    }
  }

  private createAnalysisProgressTracker(
    totalBatches: number,
    onProgress?: AnalysisProgressCallback,
  ) {
    const safeTotalBatches = Math.max(1, totalBatches);
    const batchUnits = Array.from({ length: safeTotalBatches }, () => 0);
    const batchCharacters = Array.from({ length: safeTotalBatches }, () => 0);
    const batchChunks = Array.from({ length: safeTotalBatches }, () => 0);
    const totalUnits = safeTotalBatches * AI_CONST.ANALYSIS_STREAM_BATCH_UNITS;
    const messages = AI_CONST.ANALYSIS_PROGRESS_MESSAGES;
    const messageKeys = AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS;
    const paramKeys = AI_CONST.ANALYSIS_PROGRESS_PARAM_KEYS;

    const createMessage = (
      baseMessage: string,
      messageKey: string,
      batchMessageKey: string,
      batchIndex?: number,
    ): Pick<AnalysisProgressUpdate, 'stageMessage' | 'stageMessageKey' | 'stageMessageParams'> => {
      const charactersReceived = batchCharacters.reduce((sum, count) => sum + count, 0);
      if (safeTotalBatches <= 1 || batchIndex === undefined) {
        return {
          stageMessage:
            charactersReceived > 0
              ? `${baseMessage}, ${charactersReceived} ${messages.CHARS_LABEL}`
              : baseMessage,
          stageMessageKey: messageKey,
          stageMessageParams: { [paramKeys.CHARACTERS]: charactersReceived },
        };
      }

      return {
        stageMessage: `${baseMessage}, ${messages.BATCH_LABEL} ${batchIndex + 1}/${safeTotalBatches}, ${charactersReceived} ${messages.CHARS_LABEL}`,
        stageMessageKey: batchMessageKey,
        stageMessageParams: {
          [paramKeys.BATCH]: batchIndex + 1,
          [paramKeys.TOTAL_BATCHES]: safeTotalBatches,
          [paramKeys.CHARACTERS]: charactersReceived,
        },
      };
    };

    const emit = ({
      stageMessage,
      stageMessageKey,
      stageMessageParams,
    }: Pick<
      AnalysisProgressUpdate,
      'stageMessage' | 'stageMessageKey' | 'stageMessageParams'
    >): void => {
      if (!onProgress) {
        return;
      }

      const current = Math.min(
        totalUnits,
        batchUnits.reduce((sum, units) => sum + units, 0),
      );
      onProgress({ current, total: totalUnits, stageMessage, stageMessageKey, stageMessageParams });
    };

    return {
      reportWaiting: (): void => {
        emit({
          stageMessage: messages.WAITING,
          stageMessageKey: messageKeys.WAITING,
        });
      },
      reportStreamProgress: (batchIndex: number, progress: AIStreamProgress): void => {
        if (batchIndex < 0 || batchIndex >= safeTotalBatches) {
          return;
        }

        batchCharacters[batchIndex] = Math.max(
          batchCharacters[batchIndex],
          progress.charactersReceived,
        );
        batchChunks[batchIndex] = Math.max(batchChunks[batchIndex], progress.chunksReceived);
        const streamUnits = Math.min(
          AI_CONST.ANALYSIS_STREAM_MAX_UNITS_PER_BATCH,
          Math.max(
            1,
            Math.floor(batchCharacters[batchIndex] / AI_CONST.ANALYSIS_STREAM_CHARS_PER_UNIT),
          ),
        );
        batchUnits[batchIndex] = Math.max(batchUnits[batchIndex], streamUnits);
        emit(
          createMessage(
            messages.RECEIVING,
            messageKeys.RECEIVING,
            messageKeys.RECEIVING_BATCH,
            batchIndex,
          ),
        );
      },
      reportBatchComplete: (batchIndex: number): void => {
        if (batchIndex < 0 || batchIndex >= safeTotalBatches) {
          return;
        }

        batchUnits[batchIndex] = AI_CONST.ANALYSIS_STREAM_BATCH_UNITS;
        emit(
          createMessage(
            messages.COMPLETE,
            messageKeys.COMPLETE,
            messageKeys.COMPLETE_BATCH,
            batchIndex,
          ),
        );
      },
      reportAllComplete: (): void => {
        for (let batchIndex = 0; batchIndex < batchUnits.length; batchIndex += 1) {
          batchUnits[batchIndex] = AI_CONST.ANALYSIS_STREAM_BATCH_UNITS;
        }
        emit({
          stageMessage: messages.COMPLETE,
          stageMessageKey: messageKeys.COMPLETE,
        });
      },
    };
  }

  private async analyzeSingleBatch(
    prompt: string,
    config: AIConfig,
    signal?: AbortSignal,
    timeout?: number,
    onStreamProgress?: (progress: AIStreamProgress) => void,
  ): Promise<AnalysisResult> {
    const response = await this.aiService.callAI({
      prompt,
      config,
      signal,
      timeout,
      onStreamProgress,
    });

    const markdown = response.content;

    return {
      markdown,
      tokensUsed: response.tokensUsed,
      generatedAt: Date.now(),
    };
  }

  private estimateAnalysisPromptOverheadTokens(
    promptTemplate: string,
    metadata?: AnalysisMetadata,
    language: string = LANGUAGES.DEFAULT,
  ): number {
    const probePrompt = PromptBuilder.buildAnalysisPromptWrapper(
      ANALYSIS_FORMAT.COMMENT_HEADER,
      promptTemplate,
      metadata,
      0,
      language,
    );
    return Tokenizer.estimateTokens(probePrompt);
  }

  private trimAnalysisField(value: string | undefined, maxChars: number): string | undefined {
    if (typeof value !== 'string') {
      return value;
    }

    if (value.length <= maxChars) {
      return value;
    }

    return value.slice(0, maxChars) + TEXT.TRUNCATED_SUFFIX;
  }

  private sanitizeAnalysisMetadata(metadata?: AnalysisMetadata): AnalysisMetadata | undefined {
    if (!metadata) {
      return metadata;
    }

    return {
      ...metadata,
      title: this.trimAnalysisField(metadata.title, AI_CONST.ANALYSIS_TITLE_MAX_CHARS),
      url: this.trimAnalysisField(metadata.url, AI_CONST.ANALYSIS_URL_MAX_CHARS),
      postContent: this.trimAnalysisField(
        metadata.postContent,
        AI_CONST.ANALYSIS_POST_CONTENT_MAX_CHARS,
      ),
    };
  }

  private splitCommentsForAnalysis(
    comments: Comment[],
    config: AIConfig,
    promptOverheadTokens: number = 0,
  ): Comment[][] {
    if (comments.length === 0) {
      return [];
    }

    const batches: Comment[][] = [];
    let currentBatch: Comment[] = [];
    let currentTokens = 0;

    const maxOutput = config.maxOutputTokens || AI_CONST.DEFAULT_MAX_OUTPUT_TOKENS;
    const availableTokens =
      config.contextWindowSize - maxOutput - AI_CONST.INPUT_TOKEN_BUFFER - promptOverheadTokens;
    if (availableTokens < AI_CONST.MIN_AVAILABLE_TOKENS) {
      throw createAIError(
        ErrorCode.INVALID_CONFIG,
        'The model context window is too small for the configured output and prompt',
        { contextWindowSize: config.contextWindowSize, maxOutput, promptOverheadTokens },
        false,
      );
    }
    const metadataReserve = AI_CONST.METADATA_RESERVE_TOKENS;
    const maxContentTokens = Math.max(0, availableTokens - metadataReserve);
    const maxContentChars = maxContentTokens * AI_CONST.CHARS_PER_TOKEN_RATIO;

    for (const comment of comments) {
      let commentForBatch = comment;
      let commentTokens = PromptBuilder.estimateTokensForComment(commentForBatch);
      const contentExceedsCharBudget =
        typeof comment.content === 'string' && comment.content.length > maxContentChars;

      if (commentTokens > availableTokens || contentExceedsCharBudget) {
        Logger.warn('[CommentAnalyzer] Comment exceeds context limit, truncating', {
          commentTokens,
          availableTokens,
        });

        if (typeof comment.content === 'string' && comment.content.length > 0) {
          const originalLength = comment.content.length;
          // Start from the char heuristic, then shrink via binary search if dense
          // scripts (e.g. CJK at 1.5 tokens/char) still exceed the token budget.
          const candidate = {
            ...comment,
            content:
              (contentExceedsCharBudget
                ? comment.content.substring(0, maxContentChars)
                : comment.content) + (contentExceedsCharBudget ? TEXT.TRUNCATED_SUFFIX : ''),
          };
          const candidateTokens = PromptBuilder.estimateTokensForComment(candidate);
          if (candidateTokens > availableTokens) {
            const emptyRootTokens = PromptBuilder.estimateTokensForComment({
              ...comment,
              content: TEXT.TRUNCATED_SUFFIX,
            });
            if (emptyRootTokens <= availableTokens) {
              let low = 0;
              let high = Math.min(originalLength, maxContentChars);
              while (low < high) {
                const mid = Math.ceil((low + high) / 2);
                const probe = {
                  ...comment,
                  content: comment.content.substring(0, mid) + TEXT.TRUNCATED_SUFFIX,
                };
                if (PromptBuilder.estimateTokensForComment(probe) <= availableTokens) {
                  low = mid;
                } else {
                  high = mid - 1;
                }
              }
              commentForBatch = {
                ...comment,
                content: comment.content.substring(0, low) + TEXT.TRUNCATED_SUFFIX,
              };
              commentTokens = PromptBuilder.estimateTokensForComment(commentForBatch);
            } else {
              commentForBatch = candidate;
              commentTokens = candidateTokens;
            }
          } else {
            commentForBatch = candidate;
            commentTokens = candidateTokens;
          }

          if (commentForBatch.content !== comment.content) {
            Logger.info('[CommentAnalyzer] Comment truncated', {
              originalLength,
              newLength: commentForBatch.content.length,
              newTokens: commentTokens,
            });
          }
        }

        if (commentTokens > availableTokens) {
          throw createAIError(
            ErrorCode.AI_INVALID_RESPONSE,
            TEXT.NO_ANALYZABLE_COMMENTS,
            {
              commentId: comment.id,
              commentTokens,
              availableTokens,
              reason:
                'A comment thread exceeds the context budget; no partial report was generated',
            },
            false,
          );
        }
      }

      if (currentTokens + commentTokens > availableTokens && currentBatch.length > 0) {
        batches.push(currentBatch);
        currentBatch = [];
        currentTokens = 0;
      }

      currentBatch.push(commentForBatch);
      currentTokens += commentTokens;
    }

    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }

    return batches;
  }

  async generateDynamicHtml(
    analysisMarkdown: string,
    config: AIConfig,
    promptTemplate?: string,
    language?: string,
    metadata?: AnalysisMetadata,
    totalComments: number = 0,
    signal?: AbortSignal,
    timeout?: number,
    onStreamProgress?: (progress: AIStreamProgress) => void,
    comments?: Comment[],
  ): Promise<{ html: string; tokensUsed: number }> {
    const resolvedLanguage = language || LANGUAGES.DEFAULT;
    const sanitizedMetadata = this.sanitizeAnalysisMetadata(metadata);

    const systemPrompt =
      'You are an expert web developer and UI designer. Output ONLY valid, standalone, self-contained static HTML5 without scripts, event handlers, forms, frames, external resources, or markdown fences. If no representative comments are provided, do not invent them.';
    const inputBudget =
      config.contextWindowSize -
      (config.maxOutputTokens || AI_CONST.DEFAULT_MAX_OUTPUT_TOKENS) -
      AI_CONST.INPUT_TOKEN_BUFFER;
    const systemTokens = Tokenizer.estimateTokens(systemPrompt);
    const buildPrompt = (topComments: Comment[]): string =>
      PromptBuilder.buildDynamicReportPromptWrapper(
        analysisMarkdown,
        promptTemplate,
        {
          ...sanitizedMetadata,
          topCommentsData: topComments.length
            ? PromptBuilder.serializeCommentsDense(topComments).text
            : undefined,
        },
        totalComments,
        resolvedLanguage,
      );

    let prompt = buildPrompt([]);
    if (Tokenizer.estimateTokens(prompt) + systemTokens > inputBudget) {
      const messageKey = 'errors.dynamicReportContextExceeded';
      throw createAIError(
        ErrorCode.INVALID_CONFIG,
        i18n.t(messageKey, { lng: resolvedLanguage }),
        { messageKey },
        false,
      );
    }

    const topComments = (comments || [])
      .toSorted((a, b) => (b.likes || 0) - (a.likes || 0))
      .slice(0, 10);
    let includedComments = 0;
    for (let count = 1; count <= topComments.length; count += 1) {
      const candidate = buildPrompt(topComments.slice(0, count));
      // Measure the rendered prompt: custom templates can repeat source placeholders.
      if (Tokenizer.estimateTokens(candidate) + systemTokens > inputBudget) break;
      prompt = candidate;
      includedComments = count;
    }

    Logger.info('[CommentAnalyzer] Generating dynamic HTML report', {
      promptLength: prompt.length,
      language: resolvedLanguage,
      hasTopComments: includedComments > 0,
    });

    const response = await this.aiService.callAI({
      prompt,
      systemPrompt,
      config,
      signal,
      timeout,
      onStreamProgress,
    });

    const html = PromptBuilder.extractCleanHtml(response.content);
    return {
      html,
      tokensUsed: response.tokensUsed,
    };
  }
}

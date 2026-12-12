import { z } from 'zod';
import { Message, Task } from '@/types';
import { HandlerContext } from './types';
import { Logger } from '@/utils/logger';
import { ExtensionError, ErrorCode } from '@/utils/errors';
import { AI as AI_CONST, ANALYSIS_FORMAT, TEXT } from '@/config/constants';
import { createAnalysisDeadline } from './utils/task-completion';
import { getDomain } from '@/utils/url';
import { generateUniqueId } from '@/utils/id-generator';
import { cleanAndParseJsonObject } from '@/utils/json-parser';
import { countComments } from '@/utils/comment-tree';

const detectedSectionSchema = z.object({
  selectors: z.object({ commentContainer: z.string().trim().min(1) }),
  confidence: z.number().min(0).max(1).optional(),
});

interface AIAnalyzeStructureResponse {
  data?: z.infer<typeof detectedSectionSchema>;
  error?: string;
}

interface StartAnalysisResponse {
  taskId: string;
}

function createHistoryNotFoundError(historyId: string): ExtensionError {
  return new ExtensionError(ErrorCode.TASK_NOT_FOUND, `History item not found: ${historyId}`, {
    historyId,
  });
}

export async function handleStartAnalysis(
  message: Extract<Message, { type: 'START_ANALYSIS' }>,
  context: HandlerContext,
): Promise<StartAnalysisResponse> {
  const { comments: suppliedComments, metadata, historyId } = message.payload || {};

  if (!historyId && !suppliedComments?.length) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Comments array is required');
  }

  const finalUrl = metadata?.url;
  const domain = finalUrl ? getDomain(finalUrl) || TEXT.UNKNOWN : TEXT.UNKNOWN;

  const taskId = context.taskManager.createTask('analyze', finalUrl || TEXT.UNKNOWN, domain);

  context.taskManager.setExecutor(taskId, async (task: Task, signal: AbortSignal) => {
    const settings = await context.settingsStore.getSettings();
    const analysisModel = settings.aiModel;

    // Analyze tasks have no tab to watch, so enforce a wall clock instead of
    // letting a wedged LLM call leave the task running forever.
    const deadline = createAnalysisDeadline(signal);
    const combinedSignal = deadline.signal;

    try {
      context.taskManager.updateDetailedProgress(taskId, {
        stage: 'analyzing',
        current: 0,
        total: AI_CONST.ANALYSIS_STREAM_BATCH_UNITS,
        stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.WAITING,
      });

      let comments = suppliedComments;
      let platform = ANALYSIS_FORMAT.UNKNOWN_PLATFORM;
      let url = ANALYSIS_FORMAT.UNKNOWN_URL;
      let title = ANALYSIS_FORMAT.UNKNOWN_TITLE;
      let videoTime = ANALYSIS_FORMAT.UNKNOWN_TIMESTAMP;
      let postContent = ANALYSIS_FORMAT.UNKNOWN_CONTENT;

      if (historyId) {
        const historyItem = await context.historyStore.getHistoryItem(historyId);
        if (!historyItem) {
          throw createHistoryNotFoundError(historyId);
        }
        // Use one persisted snapshot for both the comment tree and its source.
        comments = historyItem.comments;
        platform = historyItem.platform || ANALYSIS_FORMAT.UNKNOWN_PLATFORM;
        url = historyItem.url || ANALYSIS_FORMAT.UNKNOWN_URL;
        title = historyItem.title || TEXT.UNTITLED;
        videoTime = historyItem.videoTime || ANALYSIS_FORMAT.UNKNOWN_TIMESTAMP;
        postContent = historyItem.postContent || ANALYSIS_FORMAT.UNKNOWN_CONTENT;
      } else {
        platform = task.platform || ANALYSIS_FORMAT.UNKNOWN_PLATFORM;
        url = task.url || ANALYSIS_FORMAT.UNKNOWN_URL;
        title = metadata?.title || title;
        videoTime = metadata?.videoTime || videoTime;
        postContent = metadata?.postContent || postContent;
      }

      if (!comments?.length) {
        throw new ExtensionError(ErrorCode.VALIDATION_ERROR, TEXT.NO_ANALYZABLE_COMMENTS, {
          messageKey: 'errors.noCommentsFound',
        });
      }
      const analysisMetadata = { platform, url, title, videoTime, postContent };
      const result = await context.commentAnalyzer.analyzeComments(
        comments,
        analysisModel,
        settings.analyzerPromptTemplate,
        settings.language,
        analysisMetadata,
        combinedSignal,
        settings.aiTimeout,
        (progress) => {
          context.taskManager.updateDetailedProgress(taskId, {
            stage: 'analyzing',
            current: progress.current,
            total: progress.total,
            stageMessageKey: progress.stageMessageKey,
            stageMessageParams: progress.stageMessageParams,
          });
        },
      );

      if (combinedSignal.aborted) {
        throw new ExtensionError(ErrorCode.TASK_CANCELLED, 'Analysis cancelled before persistence');
      }

      const totalCommentsCount = countComments(comments);
      const savedHistoryId = historyId || generateUniqueId('history');
      try {
        if (historyId) {
          const historyItem = await context.historyStore.getHistoryItem(historyId);
          if (!historyItem) {
            throw createHistoryNotFoundError(historyId);
          }
          if (combinedSignal.aborted) {
            throw new ExtensionError(
              ErrorCode.TASK_CANCELLED,
              'Analysis cancelled before persistence',
            );
          }
          const updated = await context.historyStore.updateHistory(
            { ...historyItem, analysis: result, analyzedAt: Date.now() },
            combinedSignal,
          );
          if (!updated) {
            throw createHistoryNotFoundError(historyId);
          }
        } else {
          await context.historyStore.createHistory(
            {
              id: savedHistoryId,
              url: task.url,
              title: `Analysis ${new Date().toLocaleString()}`,
              platform: task.platform || ANALYSIS_FORMAT.UNKNOWN_PLATFORM,
              postContent: metadata?.postContent,
              extractedAt: Date.now(),
              commentsCount: totalCommentsCount,
              comments,
              analysis: result,
              analyzedAt: Date.now(),
            },
            combinedSignal,
          );
        }
      } catch (saveError) {
        Logger.error('[AnalysisHandler] Failed to save analysis history', { taskId, saveError });
        if (saveError instanceof ExtensionError) {
          throw saveError;
        }
        throw new ExtensionError(ErrorCode.STORAGE_WRITE_ERROR, 'Failed to save analysis history');
      }

      let tokensUsed = result.tokensUsed;
      let dynamicReportFailed = false;
      if (settings.generateDynamicReport !== false && result.markdown && !combinedSignal.aborted) {
        context.taskManager.updateDetailedProgress(taskId, {
          stage: 'generating',
          current: 0,
          total: 100,
          stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.GENERATING_DYNAMIC,
        });

        try {
          const dynamicResult = await context.commentAnalyzer.generateDynamicHtml(
            result.markdown,
            analysisModel,
            settings.dynamicReportPromptTemplate,
            settings.language,
            analysisMetadata,
            totalCommentsCount,
            combinedSignal,
            settings.aiTimeout,
            (progress) => {
              context.taskManager.updateDetailedProgress(taskId, {
                stage: 'generating',
                current: Math.min(
                  100,
                  Math.floor(
                    progress.charactersReceived / AI_CONST.DYNAMIC_REPORT_PROGRESS_CHARS_PER_UNIT,
                  ),
                ),
                total: 100,
                stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.RECEIVING,
                stageMessageParams: {
                  [AI_CONST.ANALYSIS_PROGRESS_PARAM_KEYS.CHARACTERS]: progress.charactersReceived,
                },
              });
            },
            comments,
          );

          combinedSignal.throwIfAborted();
          if (!dynamicResult.html) {
            throw new ExtensionError(
              ErrorCode.AI_INVALID_RESPONSE,
              'Empty HTML received from model',
            );
          }
          const updated = await context.historyStore.updateDynamicReport(
            savedHistoryId,
            result,
            dynamicResult,
            combinedSignal,
          );
          if (!updated) throw createHistoryNotFoundError(savedHistoryId);
          tokensUsed += dynamicResult.tokensUsed;
        } catch (dynamicError) {
          if (
            signal.aborted ||
            (dynamicError instanceof ExtensionError &&
              dynamicError.code === ErrorCode.TASK_NOT_FOUND)
          ) {
            throw dynamicError;
          }
          dynamicReportFailed = true;
          Logger.warn('[AnalysisHandler] Dynamic HTML report unavailable; Markdown report saved', {
            taskId,
            error: dynamicError,
          });
        }
      }

      if (signal.aborted) {
        throw new ExtensionError(ErrorCode.TASK_CANCELLED, 'Analysis cancelled');
      }
      return {
        tokensUsed,
        ...(dynamicReportFailed ? { dynamicReportFailed: true } : {}),
        commentsCount: totalCommentsCount,
        title,
        historyId: savedHistoryId,
        historyTab: 'analysis' as const,
      };
    } catch (error) {
      return deadline.rethrow(error);
    } finally {
      deadline.dispose();
    }
  });

  return { taskId };
}

export interface GenerateDynamicReportResponse {
  success: boolean;
  taskId?: string;
  error?: string;
}

export async function handleGenerateDynamicReport(
  message: Extract<Message, { type: 'GENERATE_DYNAMIC_REPORT' }>,
  context: HandlerContext,
): Promise<GenerateDynamicReportResponse> {
  const { historyId } = message.payload || {};

  if (!historyId) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'History ID is required');
  }

  const historyItem = await context.historyStore.getHistoryItem(historyId);
  if (!historyItem) {
    throw createHistoryNotFoundError(historyId);
  }

  if (!historyItem.analysis?.markdown) {
    throw new ExtensionError(
      ErrorCode.VALIDATION_ERROR,
      'Analysis report does not exist for this history item',
    );
  }

  const domain = historyItem.url ? getDomain(historyItem.url) || TEXT.UNKNOWN : TEXT.UNKNOWN;
  const taskId = context.taskManager.createTask('analyze', historyItem.url || TEXT.UNKNOWN, domain);

  context.taskManager.setExecutor(taskId, async (_task: Task, signal: AbortSignal) => {
    const deadline = createAnalysisDeadline(signal);
    signal = deadline.signal;
    try {
      const historyItem = await context.historyStore.getHistoryItem(historyId);
      if (!historyItem) throw createHistoryNotFoundError(historyId);
      if (!historyItem.analysis?.markdown) {
        throw new ExtensionError(
          ErrorCode.VALIDATION_ERROR,
          'Analysis report does not exist for this history item',
        );
      }
      const source = {
        markdown: historyItem.analysis.markdown,
        generatedAt: historyItem.analysis.generatedAt,
      };
      const settings = await context.settingsStore.getSettings();
      const analysisModel = settings.aiModel;

      context.taskManager.updateDetailedProgress(taskId, {
        stage: 'generating',
        current: 0,
        total: 100,
        stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.GENERATING_DYNAMIC,
      });

      const dynamicResult = await context.commentAnalyzer.generateDynamicHtml(
        historyItem.analysis!.markdown,
        analysisModel,
        settings.dynamicReportPromptTemplate,
        settings.language,
        {
          platform: historyItem.platform,
          url: historyItem.url,
          title: historyItem.title,
          videoTime: historyItem.videoTime,
          postContent: historyItem.postContent,
        },
        historyItem.commentsCount || countComments(historyItem.comments),
        signal,
        settings.aiTimeout,
        (progress) => {
          context.taskManager.updateDetailedProgress(taskId, {
            stage: 'generating',
            current: Math.min(
              100,
              Math.floor(
                progress.charactersReceived / AI_CONST.DYNAMIC_REPORT_PROGRESS_CHARS_PER_UNIT,
              ),
            ),
            total: 100,
            stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.RECEIVING,
            stageMessageParams: {
              [AI_CONST.ANALYSIS_PROGRESS_PARAM_KEYS.CHARACTERS]: progress.charactersReceived,
            },
          });
        },
        historyItem.comments,
      );

      if (!dynamicResult.html) {
        throw new ExtensionError(ErrorCode.AI_INVALID_RESPONSE, 'Empty HTML received from model');
      }
      if (signal.aborted) {
        throw new ExtensionError(ErrorCode.TASK_CANCELLED, 'Report generation cancelled');
      }

      const updated = await context.historyStore.updateDynamicReport(
        historyId,
        source,
        dynamicResult,
        signal,
      );
      if (!updated) {
        throw createHistoryNotFoundError(historyId);
      }

      context.taskManager.updateDetailedProgress(taskId, {
        stage: 'complete',
        current: 100,
        total: 100,
        stageMessageKey: AI_CONST.ANALYSIS_PROGRESS_MESSAGE_KEYS.DYNAMIC_COMPLETE,
      });

      return {
        tokensUsed: dynamicResult.tokensUsed,
        title: historyItem.title,
        historyId,
        historyTab: 'dynamic' as const,
      };
    } catch (error) {
      return deadline.rethrow(error);
    } finally {
      deadline.dispose();
    }
  });

  return { success: true, taskId };
}

export async function handleAIAnalyzeStructure(
  message: Extract<Message, { type: 'AI_ANALYZE_STRUCTURE' }>,
  context: HandlerContext,
): Promise<AIAnalyzeStructureResponse> {
  const { prompt } = message.payload || {};

  if (!prompt) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Prompt is required');
  }

  try {
    const settings = await context.settingsStore.getSettings();

    const response = await context.aiService.callAI({
      prompt,
      systemPrompt:
        'You MUST respond with ONLY valid JSON, no markdown, no explanations, no code blocks. Start with { and end with }.',
      config: settings.aiModel,
      timeout: settings.aiTimeout,
      signal: context.requestSignal,
    });

    const data = detectedSectionSchema.parse(cleanAndParseJsonObject(response.content));
    return { data };
  } catch (error) {
    Logger.error('[AnalysisHandler] AI structure analysis failed', { error });
    return {
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

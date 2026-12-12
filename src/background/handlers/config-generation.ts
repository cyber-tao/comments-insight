import { Message, Task, CrawlingConfig } from '@/types';
import { HandlerContext } from './types';
import { Logger } from '@/utils/logger';
import { ExtensionError, ErrorCode } from '@/utils/errors';
import { crawlingConfigsFingerprint } from '@/utils/crawling-config';
import { AI, MESSAGES, TEXT, TIMEOUT, CONFIG_GENERATION_PROGRESS } from '@/config/constants';
import { Tokenizer } from '@/utils/tokenizer';
import { getDomain } from '@/utils/url';
import i18n from '@/utils/i18n';
import { resolveTabId } from '@/utils/chrome-message';
import { cleanAndParseJsonObject } from '@/utils/json-parser';
import { resolveRunningCompletionTask, runSourceTask } from './utils/task-completion';

// Bind the precondition to the background task object, never to content input.
// If a worker restart loses the snapshot, a late result must be regenerated.
const generationSnapshots = new WeakMap<Task, { fingerprint: string; saving: boolean }>();

interface StartConfigGenerationResponse {
  taskId: string;
}

interface ConfigCompletionResponse {
  success: boolean;
}

export async function handleStartConfigGeneration(
  message: Extract<Message, { type: 'START_CONFIG_GENERATION' }>,
  context: HandlerContext,
): Promise<StartConfigGenerationResponse> {
  const { url, tabId: payloadTabId } = message.payload || {};

  if (!url) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'URL is required');
  }

  const domain = getDomain(url) || TEXT.UNKNOWN;

  const tabId = await resolveTabId(payloadTabId, context.sender?.tab?.id);
  if (!tabId) {
    throw new ExtensionError(ErrorCode.EXTRACTION_FAILED, 'No tab ID available');
  }

  Logger.info('[ConfigGenerationHandler] Starting config generation', { domain });

  const { crawlingConfigs } = await context.settingsStore.getSettings();
  const original = crawlingConfigs.find((rule) => rule.domain.trim().toLowerCase() === domain);
  const fingerprint = crawlingConfigsFingerprint(original ? [original] : []);
  const taskId = context.taskManager.createTask('config', url, domain, 0, tabId);

  context.taskManager.setExecutor(taskId, async (task: Task, signal: AbortSignal) => {
    generationSnapshots.set(task, { fingerprint, saving: false });
    try {
      return await runSourceTask(
        task,
        signal,
        context,
        {
          type: MESSAGES.RUN_CONFIG_GENERATION,
          payload: { taskId: task.id, expectedUrl: task.url },
        },
        {
          timeoutMs: TIMEOUT.CONFIG_TASK_COMPLETION_MS,
          timeoutMessage: TEXT.CONFIG_TASK_TIMEOUT,
          tabClosedMessage: TEXT.TASK_SOURCE_TAB_CLOSED,
          cancelWarnLabel:
            '[ConfigGenerationHandler] Failed to send config cancel to content script',
          timeoutWarnLabel:
            '[ConfigGenerationHandler] Failed to send config timeout cancel to content script',
        },
      );
    } finally {
      generationSnapshots.delete(task);
    }
  });

  return { taskId };
}

export async function handleConfigGenerationCompleted(
  message: Extract<Message, { type: 'CONFIG_GENERATION_COMPLETED' }>,
  context: HandlerContext,
): Promise<ConfigCompletionResponse> {
  const payload = message.payload;
  if (!payload?.taskId) {
    Logger.warn('[ConfigGenerationHandler] Invalid config completion payload', { payload });
    return { success: false };
  }
  const { taskId, success, error, errorKey } = payload;
  const task = resolveRunningCompletionTask(taskId, context, 'config');

  if (!task) {
    return { success: false };
  }

  const snapshot = generationSnapshots.get(task);
  if (snapshot?.saving) return { success: false };
  if (success) {
    const configDomain = getDomain(task.url);
    const signal = context.taskManager.getAbortSignal(taskId);
    const config = payload.config;
    if (!snapshot || !signal || signal.aborted || !task.sourceDocumentId) {
      context.taskManager.failTask(taskId, i18n.t('errors.taskInterruptedByRestart'));
      return { success: false };
    }
    if (!configDomain || config?.domain !== configDomain) {
      context.taskManager.failTask(taskId, i18n.t('errors.invalidConfig'));
      return { success: false };
    }
    snapshot.saving = true;
    context.taskManager.updateTaskProgress(taskId, CONFIG_GENERATION_PROGRESS.SAVING);
    try {
      await context.crawlingConfigStore.saveCrawlingConfig(config, {
        signal,
        expectedRuleFingerprint: snapshot.fingerprint,
        onCommit: () => context.taskManager.beginRuleCommit(task),
      });
    } catch (saveError) {
      if (!signal.aborted && task.status === 'running') {
        const key = saveError instanceof ExtensionError ? saveError.details?.messageKey : undefined;
        context.taskManager.failTask(
          taskId,
          i18n.t(typeof key === 'string' && i18n.exists(key) ? key : 'errors.storageWriteError'),
        );
      }
      return { success: false };
    }
    context.taskManager.completeTask(taskId, { tokensUsed: 0, commentsCount: 0, configDomain });
    try {
      await context.crawlingConfigUpdateService.reconcileWithLocalConfigs();
    } catch (error) {
      Logger.warn('[ConfigGenerationHandler] Failed to refresh rule update state', { error });
    }
  } else {
    context.taskManager.failTask(
      taskId,
      errorKey && i18n.exists(errorKey) ? i18n.t(errorKey) : error || 'Config generation failed',
    );
  }

  return { success: true };
}

export async function handleGenerateCrawlingConfig(
  message: Extract<Message, { type: 'GENERATE_CRAWLING_CONFIG' }>,
  context: HandlerContext,
): Promise<{ config: CrawlingConfig | null; error?: string }> {
  const { prompt } = message.payload || {};

  if (!prompt) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Prompt is required');
  }

  const settings = await context.settingsStore.getSettings();
  const systemPrompt =
    'You are a config generator. Return ONLY valid JSON matching the requested interface. No markdown.';
  // The model settings can change while the content script is collecting DOM samples.
  const { contextWindowSize, maxOutputTokens = AI.DEFAULT_MAX_OUTPUT_TOKENS } = settings.aiModel;
  const inputBudget = contextWindowSize - maxOutputTokens - AI.INPUT_TOKEN_BUFFER;
  if (Tokenizer.estimateTokens(prompt) + Tokenizer.estimateTokens(systemPrompt) > inputBudget) {
    throw new ExtensionError(
      ErrorCode.INVALID_CONFIG,
      'Rule generation exceeds the model context limit. Increase the context window.',
      { messageKey: 'errors.analysisContextExceeded' },
      false,
    );
  }

  try {
    const response = await context.aiService.callAI({
      prompt,
      systemPrompt,
      config: settings.aiModel,
      timeout: settings.aiTimeout,
      signal: context.requestSignal,
    });

    const config = cleanAndParseJsonObject<CrawlingConfig>(response.content);
    return { config };
  } catch (error) {
    Logger.error('[ConfigGenerationHandler] Config generation failed', { error });
    return {
      config: null,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

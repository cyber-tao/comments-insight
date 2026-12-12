import {
  AIBridgeMessage,
  Message,
  PortMessage,
  MessageType,
  PORT_CANCEL_MESSAGE_TYPE,
} from '../types';
import { Logger } from '../utils/logger';
import { ErrorHandler, ExtensionError, ErrorCode, toExtensionErrorPayload } from '../utils/errors';
import { MESSAGES } from '@/config/constants';
import { isTaskSource } from './handlers/utils/task-completion';
import { HandlerContext } from './handlers/types';
import type { ServiceInstances } from './ServiceContainer';
import { validateMessagePayload } from '@/utils/message-validation';
import { PORT_ACTIVITY_MESSAGE_TYPE } from '@/types/handlers';

import * as extractionHandlers from './handlers/extraction';
import * as analysisHandlers from './handlers/analysis';
import * as configGenerationHandlers from './handlers/config-generation';
import * as settingsHandlers from './handlers/settings';
import * as historyHandlers from './handlers/history';
import * as taskHandlers from './handlers/task';
import * as miscHandlers from './handlers/misc';

const CONTENT_ONLY_MESSAGE_TYPES = new Set<string>([
  MESSAGES.RUN_EXTRACTION,
  MESSAGES.RUN_CONFIG_GENERATION,
  MESSAGES.CANCEL_EXTRACTION,
  MESSAGES.GET_PLATFORM_INFO,
  MESSAGES.GET_DOM_STRUCTURE,
]);
const CONTENT_ALLOWED_MESSAGE_TYPES = new Set<string>([
  MESSAGES.PING,
  MESSAGES.APPEND_SYSTEM_LOG,
  MESSAGES.GET_SETTINGS,
  MESSAGES.GET_CRAWLING_CONFIG,
  MESSAGES.UPDATE_FIELD_VALIDATION,
  MESSAGES.CACHE_SELECTOR,
  MESSAGES.EXTRACTION_PROGRESS,
  MESSAGES.EXTRACTION_COMPLETED,
  MESSAGES.CONFIG_GENERATION_COMPLETED,
  MESSAGES.AI_ANALYZE_STRUCTURE,
  MESSAGES.GENERATE_CRAWLING_CONFIG,
]);
const KNOWN_MESSAGE_TYPES = new Set<string>(
  Object.values(MESSAGES).filter((type) => !CONTENT_ONLY_MESSAGE_TYPES.has(type)),
);
export function isLogMessageType(type: unknown): boolean {
  return (
    type === MESSAGES.APPEND_SYSTEM_LOG ||
    type === MESSAGES.DELETE_LOG ||
    type === MESSAGES.CLEAR_LOGS
  );
}

/**
 * Determine whether a message sender originates from a web page content script
 * rather than an extension-privileged context (popup, options, history, logs, service worker).
 *
 * Extension pages opened in tabs (e.g. options/history/logs) carry `sender.tab`
 * with an extension-origin `sender.url` (`chrome-extension://<id>/...`), while
 * injected content scripts carry a non-extension `sender.url` (e.g. `https://...`).
 */
export function isContentScriptSender(sender?: chrome.runtime.MessageSender): boolean {
  if (!sender) {
    return false;
  }
  const extensionOriginPrefix =
    typeof chrome !== 'undefined' && chrome.runtime?.id
      ? `chrome-extension://${chrome.runtime.id}/`
      : 'chrome-extension://';
  const senderUrl = sender.url ?? sender.origin;
  if (typeof senderUrl === 'string' && senderUrl.length > 0) {
    if (senderUrl.startsWith(extensionOriginPrefix)) {
      return false;
    }
    if (sender.tab) {
      return true;
    }
  }
  return false;
}

function isKnownMessageType(type: unknown): type is Message['type'] {
  return typeof type === 'string' && KNOWN_MESSAGE_TYPES.has(type);
}

function ensurePortSender(
  sender: chrome.runtime.MessageSender | undefined,
): chrome.runtime.MessageSender {
  if (!sender) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Port sender is required');
  }
  return sender;
}

function toMessage(message: PortMessage): Message {
  if (
    typeof message.id !== 'string' ||
    message.id.length === 0 ||
    !isKnownMessageType(message.type)
  ) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Invalid port message received', {
      id: message.id,
      type: message.type,
    });
  }

  if (typeof message.payload === 'undefined') {
    return { type: message.type } as Message;
  }

  return {
    type: message.type,
    payload: message.payload,
  } as Message;
}

type HandlerFunction<T extends Message = Message> = {
  bivarianceHack: (message: T, context: HandlerContext) => Promise<unknown> | unknown;
}['bivarianceHack'];

// Covers the content bridge's 1 + 2 + 4 second reconnect backoff.
const REPLAY_WINDOW_MS = 10_000;
const MAX_REPLAYS = 24;
const MAX_REPLAY_BYTES = 256 * 1024;

interface ActiveRequest {
  taskId: string;
  promise: Promise<unknown>;
  controller: AbortController;
  ports: Set<chrome.runtime.Port>;
}
interface CompletedRequest {
  taskId: string;
  result: string;
  dispose: () => void;
}

/**
 * MessageRouter handles all incoming messages and routes them
 * to the appropriate service using a registry pattern
 */
export class MessageRouter {
  private handlers = new Map<MessageType, HandlerFunction>();
  private activeRequests = new Map<string, ActiveRequest>();
  private completedRequests = new Map<string, CompletedRequest>();
  private replayBytes = 0;
  private readyPromise?: Promise<unknown>;

  private context: Omit<HandlerContext, 'sender'>;

  constructor(services: ServiceInstances, options?: { readyPromise?: Promise<unknown> }) {
    this.context = { ...services };
    this.readyPromise = options?.readyPromise;
    this.registerHandlers();
  }

  private async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      return;
    }
    try {
      await this.readyPromise;
    } catch (error) {
      throw new ExtensionError(
        ErrorCode.INITIALIZATION_FAILED,
        'Extension initialization failed',
        { originalError: error instanceof Error ? error.message : String(error) },
        false,
      );
    }
  }

  /**
   * Register all message handlers in the registry
   */
  private registerHandlers(): void {
    this.register(MESSAGES.PING, miscHandlers.handlePing);
    this.register(MESSAGES.ENSURE_CONTENT_SCRIPT, miscHandlers.handleEnsureContentScript);
    this.register(MESSAGES.START_EXTRACTION, extractionHandlers.handleStartExtraction);
    this.register(
      MESSAGES.START_CONFIG_GENERATION,
      configGenerationHandlers.handleStartConfigGeneration,
    );
    this.register(MESSAGES.AI_ANALYZE_STRUCTURE, analysisHandlers.handleAIAnalyzeStructure);
    this.register(
      MESSAGES.GENERATE_CRAWLING_CONFIG,
      configGenerationHandlers.handleGenerateCrawlingConfig,
    );
    this.register(MESSAGES.EXTRACTION_COMPLETED, extractionHandlers.handleExtractionCompleted);
    this.register(
      MESSAGES.CONFIG_GENERATION_COMPLETED,
      configGenerationHandlers.handleConfigGenerationCompleted,
    );
    this.register(MESSAGES.EXTRACTION_PROGRESS, extractionHandlers.handleExtractionProgress);
    this.register(MESSAGES.START_ANALYSIS, analysisHandlers.handleStartAnalysis);
    this.register(MESSAGES.GENERATE_DYNAMIC_REPORT, analysisHandlers.handleGenerateDynamicReport);
    this.register(MESSAGES.GET_TASK_STATUS, taskHandlers.handleGetTaskStatus);
    this.register(MESSAGES.CANCEL_TASK, taskHandlers.handleCancelTask);
    this.register(MESSAGES.GET_SETTINGS, settingsHandlers.handleGetSettings);
    this.register(MESSAGES.SAVE_SETTINGS, settingsHandlers.handleSaveSettings);
    this.register(MESSAGES.IMPORT_SETTINGS, settingsHandlers.handleImportSettings);
    this.register(MESSAGES.CACHE_SELECTOR, settingsHandlers.handleCacheSelector);
    this.register(MESSAGES.GET_CRAWLING_CONFIG, settingsHandlers.handleGetCrawlingConfig);
    this.register(MESSAGES.UPDATE_FIELD_VALIDATION, settingsHandlers.handleUpdateFieldValidation);
    this.register(
      MESSAGES.GET_CRAWLING_CONFIG_UPDATE_STATE,
      settingsHandlers.handleGetCrawlingConfigUpdateState,
    );
    this.register(
      MESSAGES.CHECK_CRAWLING_CONFIG_UPDATES,
      settingsHandlers.handleCheckCrawlingConfigUpdates,
    );
    this.register(
      MESSAGES.DISMISS_CRAWLING_CONFIG_UPDATE,
      settingsHandlers.handleDismissCrawlingConfigUpdate,
    );
    this.register(MESSAGES.GET_HISTORY, historyHandlers.handleGetHistory);
    this.register(MESSAGES.GET_HISTORY_BY_URL, historyHandlers.handleGetHistoryByUrl);
    this.register(MESSAGES.EXPORT_DATA, historyHandlers.handleExportData);
    this.register(MESSAGES.DELETE_HISTORY, historyHandlers.handleDeleteHistory);
    this.register(MESSAGES.CLEAR_ALL_HISTORY, historyHandlers.handleClearAllHistory);
    this.register(MESSAGES.GET_AVAILABLE_MODELS, miscHandlers.handleGetAvailableModels);
    this.register(MESSAGES.TEST_MODEL, miscHandlers.handleTestModel);
    this.register(MESSAGES.TEST_SELECTOR, miscHandlers.handleTestSelector);
  }

  /**
   * Register a handler for a specific message type
   */
  private register<T extends MessageType>(
    type: T,
    handler: HandlerFunction<Extract<Message, { type: T }>>,
  ): void {
    this.handlers.set(type, handler as HandlerFunction);
  }

  handlePortDisconnect(port: chrome.runtime.Port): void {
    for (const activity of this.activeRequests.values()) {
      activity.ports.delete(port);
    }
  }

  private releaseTaskRequests(taskId: string): void {
    for (const entry of this.completedRequests.values()) {
      if (entry.taskId === taskId) entry.dispose();
    }
    for (const entry of this.activeRequests.values()) {
      if (entry.taskId === taskId) entry.controller.abort();
    }
  }

  private rememberResult(
    key: string,
    taskId: string,
    response: unknown,
    signal: AbortSignal,
  ): void {
    if (signal.aborted || this.context.taskManager.getTask(taskId)?.status !== 'running') return;
    const result = JSON.stringify(response);
    if (!result) return;
    const bytes = new TextEncoder().encode(key + taskId + result).byteLength;
    if (bytes > MAX_REPLAY_BYTES) return;
    while (
      this.completedRequests.size >= MAX_REPLAYS ||
      this.replayBytes + bytes > MAX_REPLAY_BYTES
    ) {
      this.completedRequests.values().next().value!.dispose();
    }
    const dispose = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', dispose);
      if (this.completedRequests.delete(key)) this.replayBytes -= bytes;
    };
    const timer = setTimeout(dispose, REPLAY_WINDOW_MS);
    signal.addEventListener('abort', dispose, { once: true });
    this.completedRequests.set(key, { taskId, result, dispose });
    this.replayBytes += bytes;
  }

  private configSignal(taskId: string, sender: chrome.runtime.MessageSender): AbortSignal {
    const task = this.context.taskManager.getTask(taskId);
    const signal = this.context.taskManager.getAbortSignal(taskId);
    if (
      !task ||
      task.type !== 'config' ||
      task.status !== 'running' ||
      !task.sourceDocumentId ||
      !isTaskSource(task, sender) ||
      !signal ||
      signal.aborted
    ) {
      throw new ExtensionError(
        ErrorCode.TASK_NOT_FOUND,
        'No active rule generation for this document',
      );
    }
    return signal;
  }

  async handlePortMessage(port: chrome.runtime.Port, message: AIBridgeMessage): Promise<void> {
    const id = message.id;
    try {
      await this.ensureReady();
      if (typeof id !== 'string' || !id.length) {
        throw new ExtensionError(
          ErrorCode.VALIDATION_ERROR,
          'Port message correlation ID is required',
        );
      }
      const sender = ensurePortSender(port.sender);
      const key = JSON.stringify([sender.tab?.id, sender.documentId, id]);
      if (message.type === PORT_CANCEL_MESSAGE_TYPE) {
        this.completedRequests.get(key)?.dispose();
        this.activeRequests.get(key)?.controller.abort();
        return;
      }

      const request = toMessage(message);
      if (
        request.type !== MESSAGES.AI_ANALYZE_STRUCTURE &&
        request.type !== MESSAGES.GENERATE_CRAWLING_CONFIG
      ) {
        const response = await this.handleMessage(request, sender);
        port.postMessage({ id, response });
        return;
      }
      const taskId = request.payload?.taskId;
      const signal = this.configSignal(taskId, sender);
      const completed = this.completedRequests.get(key);
      if (completed && completed.taskId === taskId) {
        port.postMessage({ id, response: JSON.parse(completed.result) });
        return;
      }
      completed?.dispose();
      let active = this.activeRequests.get(key);
      if (active && active.taskId !== taskId) {
        throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Request ID belongs to another task');
      }
      if (!active) {
        const controller = new AbortController();
        const ports = new Set<chrome.runtime.Port>();
        const timer = setInterval(() => {
          for (const target of ports) {
            try {
              target.postMessage({ id, type: PORT_ACTIVITY_MESSAGE_TYPE });
            } catch {
              ports.delete(target);
            }
          }
        }, 1000);
        const promise = this.handleMessage(request, sender, { requestSignal: controller.signal })
          .catch((error) => ({ error: toExtensionErrorPayload(error) }))
          .then((response) => {
            if (!controller.signal.aborted) this.rememberResult(key, taskId, response, signal);
            return response;
          })
          .finally(() => {
            clearInterval(timer);
            this.activeRequests.delete(key);
          });
        active = { taskId, promise, ports, controller };
        this.activeRequests.set(key, active);
      }
      active.ports.add(port);
      const response = await active.promise;
      if (active.ports.has(port)) port.postMessage({ id, response });
    } catch (error) {
      Logger.error('[MessageRouter] Port message handling failed', { error, type: message.type });
      try {
        port.postMessage({ id, response: { error: toExtensionErrorPayload(error) } });
      } catch (postError) {
        Logger.debug('[MessageRouter] Port disconnected before error response', {
          error: postError,
          id,
        });
      }
    }
  }

  /**
   * Handle incoming message
   * @param message - Message to handle
   * @param sender - Message sender
   * @returns Response data
   */
  async handleMessage(
    message: Message,
    sender: chrome.runtime.MessageSender,
    options: { requestSignal?: AbortSignal } = {},
  ): Promise<unknown> {
    await this.ensureReady();
    const validatedMessage = validateMessagePayload(message);

    if (
      isContentScriptSender(sender) &&
      !CONTENT_ALLOWED_MESSAGE_TYPES.has(validatedMessage.type)
    ) {
      throw new ExtensionError(
        ErrorCode.VALIDATION_ERROR,
        `Message type ${validatedMessage.type} is not permitted from content script senders`,
        { type: validatedMessage.type },
      );
    }

    // Logging its own transport would enqueue another log indefinitely.
    if (validatedMessage.type === MESSAGES.APPEND_SYSTEM_LOG) {
      await this.context.logStore.saveSystemLog(validatedMessage.payload.entry);
      return { success: true };
    }
    if (validatedMessage.type === MESSAGES.DELETE_LOG) {
      await this.context.logStore.deleteLog(
        validatedMessage.payload.key,
        validatedMessage.payload.kind,
      );
      return { success: true };
    }
    if (validatedMessage.type === MESSAGES.CLEAR_LOGS) {
      await this.context.logStore.clearLogs(validatedMessage.payload.kind);
      return { success: true };
    }

    Logger.debug('[MessageRouter] Handling message', {
      type: validatedMessage.type,
    });

    let requestSignal = options.requestSignal;
    if (
      validatedMessage.type === MESSAGES.AI_ANALYZE_STRUCTURE ||
      validatedMessage.type === MESSAGES.GENERATE_CRAWLING_CONFIG
    ) {
      const taskSignal = this.configSignal(validatedMessage.payload.taskId, sender);
      requestSignal = requestSignal ? AbortSignal.any([taskSignal, requestSignal]) : taskSignal;
    }
    const context: HandlerContext = {
      ...this.context,
      sender,
      requestSignal,
    };

    const handler = this.handlers.get(validatedMessage.type);

    if (!handler) {
      throw new ExtensionError(
        ErrorCode.VALIDATION_ERROR,
        `Unknown message type: ${validatedMessage.type}`,
        { type: validatedMessage.type },
      );
    }

    try {
      const result = await handler(validatedMessage, context);
      if (validatedMessage.type === MESSAGES.CONFIG_GENERATION_COMPLETED) {
        const { taskId } = validatedMessage.payload;
        if (context.taskManager.getTask(taskId)?.status !== 'running')
          this.releaseTaskRequests(taskId);
      }
      return result;
    } catch (error) {
      await ErrorHandler.handleError(
        error as Error,
        `MessageRouter.handleMessage(${validatedMessage.type})`,
      );
      throw error;
    }
  }
}

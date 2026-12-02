/**
 * @vitest-environment jsdom
 */

import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_KEYS, MESSAGES, RETRY, TIMING } from '../src/config/constants';
import { useTask } from '../src/popup/hooks/useTask';
import { usePageInfo } from '../src/popup/hooks/usePageInfo';
import type { Comment, HistoryItem, Task } from '../src/types';
import i18n from '../src/utils/i18n';

const TAB_ID = 7;
const PAGE_URL = 'https://www.youtube.com/watch?v=abc123';
const PAGE_TITLE = 'Video Title';
const HISTORY_ID = 'history-1';
const TASK_ID = 'task-1';

const extensionApiMock = vi.hoisted(() => ({
  cancelTask: vi.fn(),
  ensureContentScript: vi.fn(),
  getCrawlingConfig: vi.fn(),
  getHistoryByUrl: vi.fn(),
  getTaskStatus: vi.fn(),
  getTasks: vi.fn(),
  startAnalysis: vi.fn(),
  startConfigGeneration: vi.fn(),
  startExtraction: vi.fn(),
}));

const loggerMock = vi.hoisted(() => ({
  debug: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}));
const tabsQueryMock = vi.hoisted(() => vi.fn());
const runtimeListeners = vi.hoisted(
  () => [] as Array<(message: unknown, sender?: unknown, sendResponse?: unknown) => void>,
);
const runtimeAddListenerMock = vi.hoisted(() =>
  vi.fn((listener: (message: unknown) => void) => {
    runtimeListeners.push(listener);
  }),
);
const runtimeRemoveListenerMock = vi.hoisted(() =>
  vi.fn((listener: (message: unknown) => void) => {
    const idx = runtimeListeners.indexOf(listener);
    if (idx !== -1) runtimeListeners.splice(idx, 1);
  }),
);

vi.mock('../src/utils/extension-api', () => ({
  ExtensionAPI: extensionApiMock,
}));

vi.mock('../src/utils/logger', () => ({
  Logger: loggerMock,
}));

vi.stubGlobal('chrome', {
  tabs: {
    query: tabsQueryMock,
  },
  runtime: {
    onMessage: {
      addListener: runtimeAddListenerMock,
      removeListener: runtimeRemoveListenerMock,
    },
  },
});

function createComments(): Comment[] {
  return [
    {
      id: 'comment-1',
      username: 'user',
      content: 'content',
      timestamp: '2025-01-01 12:00',
      likes: 1,
      replies: [],
    },
  ];
}

function createTask(overrides: Partial<Task> = {}): Task {
  return {
    id: TASK_ID,
    type: 'extract',
    status: 'pending',
    progress: 0,
    url: PAGE_URL,
    startTime: Date.now(),
    tokensUsed: 0,
    ...overrides,
  } as Task;
}

function createHistoryItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return {
    id: HISTORY_ID,
    url: PAGE_URL,
    title: PAGE_TITLE,
    platform: 'youtube',
    extractedAt: 1700000000000,
    analyzedAt: 1700000001000,
    commentsCount: 12,
    comments: createComments(),
    analysis: {
      markdown: '# Analysis',
      tokensUsed: 10,
      generatedAt: 1700000000000,
    },
    ...overrides,
  };
}

describe('popup hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtimeListeners.length = 0;
    vi.useRealTimers();
    tabsQueryMock.mockResolvedValue([
      { id: TAB_ID, url: PAGE_URL, title: PAGE_TITLE } as chrome.tabs.Tab,
    ]);
    extensionApiMock.cancelTask.mockResolvedValue(undefined);
    extensionApiMock.ensureContentScript.mockResolvedValue(undefined);
    extensionApiMock.getCrawlingConfig.mockResolvedValue({ selectors: {} });
    extensionApiMock.getHistoryByUrl.mockResolvedValue(createHistoryItem());
    extensionApiMock.getTaskStatus.mockResolvedValue(null);
    extensionApiMock.getTasks.mockResolvedValue([]);
    extensionApiMock.startAnalysis.mockResolvedValue({ taskId: TASK_ID });
    extensionApiMock.startConfigGeneration.mockResolvedValue({ taskId: TASK_ID });
    extensionApiMock.startExtraction.mockResolvedValue({ taskId: TASK_ID });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('useTask loads current url task and clears it after completion', async () => {
    vi.useFakeTimers();
    const onStatusRefresh = vi.fn().mockResolvedValue(undefined);
    const onTaskComplete = vi.fn();

    extensionApiMock.getTasks.mockResolvedValue([
      createTask({
        id: TASK_ID,
        type: 'config',
        status: 'pending',
        message: 'queued',
      }),
    ]);
    extensionApiMock.getTaskStatus
      .mockResolvedValueOnce(
        createTask({ id: TASK_ID, type: 'config', status: 'running', progress: 45 }),
      )
      .mockResolvedValueOnce(
        createTask({ id: TASK_ID, type: 'config', status: 'completed', progress: 100 }),
      );

    const { result } = renderHook(() => useTask({ onStatusRefresh, onTaskComplete }));

    await act(async () => {
      await result.current.loadCurrentTask(PAGE_URL);
      await Promise.resolve();
    });

    expect(result.current.currentTask).toMatchObject({
      id: TASK_ID,
      type: 'config',
      status: 'running',
      progress: 45,
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS);
    });

    expect(onStatusRefresh).toHaveBeenCalledOnce();
    expect(onTaskComplete).toHaveBeenCalledWith(
      expect.objectContaining({ id: TASK_ID, status: 'completed', type: 'config' }),
    );
    expect(result.current.currentTask).toMatchObject({ status: 'completed', progress: 100 });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.CLEAR_TASK_DELAY_MS);
    });

    expect(result.current.currentTask).toBeNull();
  });

  it('useTask retries a transient task status error', async () => {
    vi.useFakeTimers();
    extensionApiMock.getTasks.mockResolvedValue([
      createTask({ id: TASK_ID, type: 'extract', status: 'pending', progress: 0 }),
    ]);
    extensionApiMock.getTaskStatus
      .mockRejectedValueOnce(new Error('service worker restarted'))
      .mockResolvedValueOnce(
        createTask({ id: TASK_ID, type: 'extract', status: 'running', progress: 35 }),
      );

    const { result } = renderHook(() => useTask());
    await act(async () => {
      await result.current.loadCurrentTask(PAGE_URL);
      await Promise.resolve();
    });

    expect(result.current.currentTask).toMatchObject({ id: TASK_ID, status: 'pending' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS);
    });

    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledTimes(2);
    expect(result.current.currentTask).toMatchObject({ status: 'running', progress: 35 });
  });

  it('useTask keeps an analysis failure visible with its error after polling finishes', async () => {
    vi.useFakeTimers();
    extensionApiMock.getTaskStatus
      .mockResolvedValueOnce(createTask({ type: 'analyze', status: 'running', progress: 70 }))
      .mockResolvedValueOnce(
        createTask({
          type: 'analyze',
          status: 'failed',
          message: 'Receiving response',
          error: 'Failed to save analysis history',
        }),
      );

    const { result } = renderHook(() => useTask());
    await act(async () => {
      await result.current.startAnalysis(HISTORY_ID, createComments(), { url: PAGE_URL });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS + TIMING.CLEAR_TASK_FAILED_MS);
    });

    expect(result.current.currentTask).toMatchObject({
      type: 'analyze',
      status: 'failed',
      message: 'Failed to save analysis history',
    });
    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledTimes(2);
  });

  it('useTask restores the latest failed analysis for the current page on reopen', async () => {
    extensionApiMock.getTasks.mockResolvedValue([
      createTask({
        id: 'recent-failure',
        type: 'analyze',
        status: 'failed',
        startTime: 2,
        error: 'Failed to save analysis history',
      }),
      createTask({ id: 'old-success', type: 'analyze', status: 'completed', startTime: 1 }),
      createTask({
        id: 'unrelated-analysis',
        type: 'analyze',
        status: 'failed',
        url: 'https://example.com/other',
        startTime: 3,
      }),
    ]);
    const { result } = renderHook(() => useTask());

    await act(async () => {
      await result.current.loadCurrentTask(PAGE_URL, TAB_ID);
    });

    expect(result.current.currentTask).toMatchObject({
      id: 'recent-failure',
      status: 'failed',
      message: 'Failed to save analysis history',
    });
    expect(extensionApiMock.getTaskStatus).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'completed' },
    { status: 'failed', cancelledByUser: true },
    { status: 'failed', error: i18n.t(ERROR_KEYS.TASK_CANCELLED_BY_USER, { lng: 'zh-CN' }) },
  ] satisfies Partial<Task>[])(
    'useTask skips older failures if a later analysis succeeded or was cancelled (%j)',
    async (latestOutcome) => {
      extensionApiMock.getTasks.mockResolvedValue([
        createTask({ id: 'old-failure', type: 'analyze', status: 'failed', startTime: 1 }),
        createTask({ id: 'latest-analysis', type: 'analyze', startTime: 2, ...latestOutcome }),
      ]);
      const { result } = renderHook(() => useTask());

      await act(async () => {
        await result.current.loadCurrentTask(PAGE_URL, TAB_ID);
      });

      expect(result.current.currentTask).toBeNull();
    },
  );

  it('useTask shows an unavailable status when a tracked analysis goes missing', async () => {
    const { result } = renderHook(() => useTask());

    await act(async () => {
      await result.current.startAnalysis(HISTORY_ID, createComments(), { url: PAGE_URL });
    });

    expect(result.current.currentTask).toMatchObject({
      type: 'analyze',
      status: 'unavailable',
      message: i18n.t('errors.taskNotFound'),
    });
  });

  it('useTask shows an unavailable status when analysis polling exhausts retries', async () => {
    vi.useFakeTimers();
    extensionApiMock.getTaskStatus.mockRejectedValue(new Error('Service worker unavailable'));
    const { result } = renderHook(() => useTask());

    await act(async () => {
      await result.current.startAnalysis(HISTORY_ID, createComments(), { url: PAGE_URL });
    });
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledTimes(RETRY.MAX_ATTEMPTS);
    expect(result.current.currentTask).toMatchObject({
      type: 'analyze',
      status: 'unavailable',
      message: 'Service worker unavailable',
    });
  });

  it('useTask matches current task by tab id when multiple tabs share the same url', async () => {
    extensionApiMock.getTasks.mockResolvedValue([
      createTask({
        id: 'task-other-tab',
        tabId: 99,
        status: 'running',
      }),
      createTask({
        id: TASK_ID,
        tabId: TAB_ID,
        status: 'running',
      }),
    ]);
    extensionApiMock.getTaskStatus.mockResolvedValue(
      createTask({ id: TASK_ID, tabId: TAB_ID, status: 'running', progress: 55 }),
    );

    const { result } = renderHook(() => useTask());

    await act(async () => {
      await result.current.loadCurrentTask(PAGE_URL, TAB_ID);
      await Promise.resolve();
    });

    expect(result.current.currentTask).toMatchObject({
      id: TASK_ID,
      status: 'running',
      progress: 55,
    });
    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledWith(TASK_ID);
  });

  it('useTask starts extraction once and blocks duplicate starts while pending', async () => {
    vi.useFakeTimers();
    extensionApiMock.getTaskStatus.mockResolvedValue(
      createTask({ status: 'pending', progress: 0 }),
    );

    const { result } = renderHook(() => useTask());

    let taskId: string | null = null;
    await act(async () => {
      taskId = await result.current.startExtraction(PAGE_URL);
      await Promise.resolve();
    });

    expect(taskId).toBe(TASK_ID);
    expect(vi.mocked(chrome.tabs.query)).toHaveBeenCalledWith({
      active: true,
      currentWindow: true,
    });
    expect(extensionApiMock.ensureContentScript).toHaveBeenCalledWith(TAB_ID);
    expect(extensionApiMock.startExtraction).toHaveBeenCalledWith(PAGE_URL, TAB_ID);
    expect(result.current.currentTask).toMatchObject({
      id: TASK_ID,
      type: 'extract',
      status: 'pending',
    });

    await act(async () => {
      const duplicate = await result.current.startExtraction(PAGE_URL);
      expect(duplicate).toBeNull();
    });

    expect(extensionApiMock.startExtraction).toHaveBeenCalledTimes(1);
  });

  it.each(['startExtraction', 'startConfigGeneration'] as const)(
    'useTask propagates injection and request failures from %s and allows retry',
    async (method) => {
      const { result } = renderHook(() => useTask());
      extensionApiMock.ensureContentScript.mockRejectedValueOnce(new Error('Injection blocked'));
      await act(async () => {
        await expect(result.current[method](PAGE_URL)).rejects.toThrow('Injection blocked');
      });
      expect(extensionApiMock[method]).not.toHaveBeenCalled();

      extensionApiMock[method].mockRejectedValueOnce(new Error('Task could not start'));
      await act(async () => {
        await expect(result.current[method](PAGE_URL)).rejects.toThrow('Task could not start');
      });
      expect(result.current.currentTask).toBeNull();

      extensionApiMock[method].mockResolvedValueOnce({});
      await act(async () => {
        await expect(result.current[method](PAGE_URL)).rejects.toThrow();
      });

      extensionApiMock.getTaskStatus.mockResolvedValue(createTask({ status: 'pending' }));
      await act(async () => {
        await expect(result.current[method](PAGE_URL)).resolves.toBe(TASK_ID);
      });
    },
  );

  it.each(['extract', 'config'] as const)(
    'useTask retains %s failure feedback and hides user cancellation',
    async (type) => {
      vi.useFakeTimers();
      extensionApiMock.getTasks.mockResolvedValue([createTask({ type, status: 'running' })]);
      extensionApiMock.getTaskStatus.mockResolvedValue(
        createTask({ type, status: 'failed', error: 'Task failed' }),
      );
      const { result } = renderHook(() => useTask());
      await act(async () => {
        await result.current.loadCurrentTask(PAGE_URL);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TIMING.CLEAR_TASK_FAILED_MS + 1);
      });
      expect(result.current.currentTask).toMatchObject({
        type,
        status: 'failed',
        message: 'Task failed',
      });

      extensionApiMock.getTaskStatus.mockResolvedValue(
        createTask({ type, status: 'failed', cancelledByUser: true }),
      );
      await act(async () => {
        await result.current.loadCurrentTask(PAGE_URL);
      });
      expect(result.current.currentTask).toBeNull();
    },
  );

  it('useTask clears stale task state when task status is missing', async () => {
    extensionApiMock.getTasks.mockResolvedValue([
      createTask({
        id: TASK_ID,
        type: 'extract',
        status: 'pending',
      }),
    ]);
    extensionApiMock.getTaskStatus.mockResolvedValue(null);

    const { result } = renderHook(() => useTask());

    await act(async () => {
      await result.current.loadCurrentTask(PAGE_URL);
      await Promise.resolve();
    });

    expect(result.current.currentTask).toBeNull();
    expect(loggerMock.warn).toHaveBeenCalledWith(
      '[useTask] Task status returned empty result',
      expect.objectContaining({ taskId: TASK_ID }),
    );
  });

  it('useTask starts analysis and delegates cancellation', async () => {
    vi.useFakeTimers();
    const comments = createComments();
    const metadata = { url: PAGE_URL, platform: 'youtube', title: PAGE_TITLE };
    extensionApiMock.getTaskStatus
      .mockResolvedValueOnce(createTask({ type: 'analyze', status: 'pending', progress: 0 }))
      .mockResolvedValueOnce(
        createTask({ type: 'analyze', status: 'failed', cancelledByUser: true }),
      );

    const { result } = renderHook(() => useTask());

    await act(async () => {
      const taskId = await result.current.startAnalysis(HISTORY_ID, comments, metadata);
      expect(taskId).toBe(TASK_ID);
    });

    expect(extensionApiMock.startAnalysis).toHaveBeenCalledWith({
      comments,
      historyId: HISTORY_ID,
      metadata,
    });
    expect(result.current.currentTask).toMatchObject({ type: 'analyze', status: 'pending' });

    await act(async () => {
      await result.current.cancelTask(TASK_ID);
    });

    expect(extensionApiMock.cancelTask).toHaveBeenCalledWith(TASK_ID);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS);
    });

    expect(result.current.currentTask).toBeNull();
  });

  it('useTask updates extraction progress immediately from pushed TASK_UPDATE messages', async () => {
    vi.useFakeTimers();
    const onStatusRefresh = vi.fn().mockResolvedValue(undefined);
    const onTaskComplete = vi.fn();

    extensionApiMock.getTaskStatus.mockResolvedValue(
      createTask({
        id: TASK_ID,
        type: 'extract',
        status: 'running',
        progress: 5,
        detailedProgress: {
          stage: 'extracting',
          current: 0,
          total: 100,
          estimatedTimeRemaining: -1,
        },
      }),
    );

    const { result } = renderHook(() => useTask({ onStatusRefresh, onTaskComplete }));

    await act(async () => {
      await result.current.startExtraction(PAGE_URL);
      await Promise.resolve();
    });

    expect(runtimeListeners.length).toBe(1);
    expect(result.current.currentTask?.detailedProgress?.current).toBe(0);

    // Push per-comment progress updates without advancing the 1000ms poll timer
    await act(async () => {
      runtimeListeners[0]({
        type: MESSAGES.TASK_UPDATE,
        payload: createTask({
          id: TASK_ID,
          type: 'extract',
          status: 'running',
          progress: 6,
          detailedProgress: {
            stage: 'extracting',
            current: 1,
            total: 100,
            estimatedTimeRemaining: 20,
          },
        }),
      });
    });

    expect(result.current.currentTask?.detailedProgress?.current).toBe(1);
    expect(result.current.currentTask?.progress).toBe(6);

    await act(async () => {
      runtimeListeners[0]({
        type: MESSAGES.TASK_UPDATE,
        payload: createTask({
          id: TASK_ID,
          type: 'extract',
          status: 'running',
          progress: 7,
          detailedProgress: {
            stage: 'extracting',
            current: 2,
            total: 100,
            estimatedTimeRemaining: 19,
          },
        }),
      });
    });

    expect(result.current.currentTask?.detailedProgress?.current).toBe(2);
    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      runtimeListeners[0]({
        type: MESSAGES.TASK_UPDATE,
        payload: createTask({
          id: TASK_ID,
          type: 'extract',
          status: 'completed',
          progress: 100,
        }),
      });
      await Promise.resolve();
    });

    expect(onStatusRefresh).toHaveBeenCalledOnce();
    expect(onTaskComplete).toHaveBeenCalledOnce();
  });

  it('usePageInfo loads page info and preserves config status in page state', async () => {
    const { result } = renderHook(() => usePageInfo());

    let info = null;
    await act(async () => {
      info = await result.current.loadPageInfo();
    });

    expect(info).toEqual({
      url: PAGE_URL,
      title: PAGE_TITLE,
      domain: 'youtube.com',
      tabId: 7,
    });
    expect(extensionApiMock.getCrawlingConfig).toHaveBeenCalledWith('www.youtube.com');
    expect(extensionApiMock.getHistoryByUrl).toHaveBeenCalledWith(PAGE_URL);
    expect(result.current.loading).toBe(false);
    expect(result.current.pageInfo).toEqual(info);
    expect(result.current.pageStatus).toMatchObject({
      extracted: true,
      analyzed: true,
      commentsCount: 12,
      historyId: HISTORY_ID,
      hasConfig: true,
    });
  });

  it('usePageInfo refreshes status and clears hasConfig when config lookup fails', async () => {
    extensionApiMock.getCrawlingConfig
      .mockResolvedValueOnce({ selectors: {} })
      .mockRejectedValueOnce(new Error('config missing'));
    extensionApiMock.getHistoryByUrl
      .mockResolvedValueOnce(createHistoryItem())
      .mockResolvedValueOnce(null);

    const { result } = renderHook(() => usePageInfo());

    await act(async () => {
      await result.current.loadPageInfo();
    });

    await act(async () => {
      await result.current.refreshPageStatus();
    });

    expect(result.current.pageStatus).toEqual({
      extracted: false,
      analyzed: false,
      extractedAt: undefined,
      analyzedAt: undefined,
      commentsCount: undefined,
      historyId: undefined,
      hasConfig: false,
    });
    expect(loggerMock.warn).toHaveBeenCalledWith('[usePageInfo] Failed to check config status', {
      error: expect.any(Error),
    });
  });
});

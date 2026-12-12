/**
 * @vitest-environment jsdom
 */

import * as React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AI, PAGINATION, RETRY, TIMING } from '../src/config/constants';
import { useHistoryData } from '../src/history/hooks/useHistoryData';
import { useHistoryReanalyze } from '../src/history/hooks/useHistoryReanalyze';
import type { HistoryItem } from '../src/types';

const HISTORY_ID = 'history-1';
const SECOND_HISTORY_ID = 'history-2';
const TASK_ID = 'task-1';
const HISTORY_TITLE = 'History Title';
const HISTORY_PLATFORM = 'youtube';
const HISTORY_URL = 'https://example.com/watch?v=1';
const HISTORY_TITLE_UPDATED = 'History Title Updated';
const REANALYZE_FAILED = 'Reanalyze failed';

const extensionApiMock = vi.hoisted(() => ({
  clearAllHistory: vi.fn(),
  deleteHistory: vi.fn(),
  generateDynamicReport: vi.fn(),
  getHistoryItem: vi.fn(),
  getHistoryMetadataPage: vi.fn(),
  getTaskStatus: vi.fn(),
  startAnalysis: vi.fn(),
}));

vi.mock('../src/utils/extension-api', () => ({
  ExtensionAPI: extensionApiMock,
}));

vi.mock('../src/utils/logger', () => ({
  Logger: {
    error: vi.fn(),
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

function createHistoryListEntry(id: string) {
  return {
    id,
    extractedAt: 1700000000000,
    platform: HISTORY_PLATFORM,
    title: `${HISTORY_TITLE}-${id}`,
    url: `${HISTORY_URL}&entry=${id}`,
  };
}

function createHistoryItem(id: string, title: string = HISTORY_TITLE): HistoryItem {
  return {
    id,
    url: HISTORY_URL,
    title,
    platform: HISTORY_PLATFORM,
    extractedAt: 1700000000000,
    commentsCount: 1,
    comments: [
      {
        id: `comment-${id}`,
        username: 'user',
        content: 'content',
        timestamp: '2025-01-01 12:00',
        likes: 1,
        replies: [],
      },
    ],
    analysis: {
      markdown: '# Analysis',
      tokensUsed: 10,
      generatedAt: 1700000000000,
    },
  };
}

async function flushMount(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 4; i += 1) {
      await Promise.resolve();
    }
  });
}

function renderHistoryData() {
  const options = {
    listContainerRef: { current: document.createElement('div') },
    onSelectViewMode: vi.fn(),
  };
  return renderHook(() => useHistoryData(options));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('history hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/history');

    extensionApiMock.getHistoryMetadataPage.mockResolvedValue({
      entries: [createHistoryListEntry(HISTORY_ID), createHistoryListEntry(SECOND_HISTORY_ID)],
      total: 2,
      page: 0,
      pageSize: PAGINATION.DEFAULT_PER_PAGE,
      totalPages: 1,
    });
    extensionApiMock.getHistoryItem.mockImplementation(async (id: string) => createHistoryItem(id));
    extensionApiMock.deleteHistory.mockResolvedValue({ success: true });
    extensionApiMock.clearAllHistory.mockResolvedValue({ success: true });
    extensionApiMock.startAnalysis.mockResolvedValue({ taskId: TASK_ID });
    extensionApiMock.generateDynamicReport.mockResolvedValue({ success: true, taskId: TASK_ID });
    extensionApiMock.getTaskStatus.mockResolvedValue({ status: 'completed', progress: 100 });
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState({}, '', '/history');
  });

  it('loads metadata and auto-selects the item from url params', async () => {
    window.history.replaceState({}, '', `/history?id=${HISTORY_ID}&tab=comments`);

    const listElement = document.createElement('div');
    listElement.scrollTop = 99;
    const listContainerRef = { current: listElement };
    const onSelectViewMode = vi.fn();

    const { result } = renderHook(() =>
      useHistoryData({
        listContainerRef,
        onSelectViewMode,
      }),
    );

    await flushMount();
    expect(result.current.loading).toBe(false);
    expect(result.current.history).toHaveLength(2);
    expect(result.current.selectedHistoryId).toBe(HISTORY_ID);
    expect(result.current.selectedItem?.id).toBe(HISTORY_ID);

    expect(extensionApiMock.getHistoryMetadataPage).toHaveBeenCalledWith(
      0,
      PAGINATION.DEFAULT_PER_PAGE,
      '',
    );
    expect(extensionApiMock.getHistoryItem).toHaveBeenCalledWith(HISTORY_ID);
    expect(onSelectViewMode).toHaveBeenCalledWith('comments');
    expect(listElement.scrollTop).toBe(0);
  });

  it('resets local state after clearing all history', async () => {
    const listContainerRef = { current: document.createElement('div') };
    listContainerRef.current.scrollTop = 30;

    const { result } = renderHook(() =>
      useHistoryData({
        listContainerRef,
        onSelectViewMode: vi.fn(),
      }),
    );

    await flushMount();
    expect(result.current.loading).toBe(false);

    await act(async () => {
      await result.current.handleSelectHistoryItem(createHistoryListEntry(HISTORY_ID));
    });

    await act(async () => {
      await result.current.handleClearAll(true);
    });

    expect(extensionApiMock.clearAllHistory).toHaveBeenCalledOnce();
    expect(result.current.history).toEqual([]);
    expect(result.current.historyPage).toBe(1);
    expect(result.current.historyTotal).toBe(0);
    expect(result.current.historyTotalPages).toBe(0);
    expect(result.current.searchQuery).toBe('');
    expect(result.current.selectedHistoryId).toBeNull();
    expect(result.current.selectedItem).toBeNull();
    expect(result.current.selectedItemError).toBeNull();
    expect(listContainerRef.current.scrollTop).toBe(0);
  });

  it('surfaces selected item load failures', async () => {
    extensionApiMock.getHistoryItem.mockResolvedValueOnce(null);

    const listContainerRef = { current: document.createElement('div') };
    const onSelectViewMode = vi.fn();

    const { result } = renderHook(() =>
      useHistoryData({
        listContainerRef,
        onSelectViewMode,
      }),
    );

    await flushMount();
    expect(result.current.loading).toBe(false);

    await act(async () => {
      await result.current.handleSelectHistoryItem(createHistoryListEntry(HISTORY_ID));
    });

    expect(result.current.selectedHistoryId).toBe(HISTORY_ID);
    expect(result.current.selectedItem).toBeNull();
    expect(result.current.selectedItemLoading).toBe(false);
    expect(result.current.selectedItemError).toBe('history.loadFailed');
  });

  it('bounds the history detail cache with LRU eviction', async () => {
    extensionApiMock.getHistoryItem.mockImplementation(async (id: string) => createHistoryItem(id));
    const { result } = renderHistoryData();
    await flushMount();

    await act(async () => {
      for (let i = 1; i <= 25; i += 1) {
        await result.current.fetchHistoryItemById(`history-${i}`);
      }
    });

    expect(extensionApiMock.getHistoryItem).toHaveBeenCalledTimes(25);

    // Recent item is still cached
    await act(async () => {
      await result.current.fetchHistoryItemById('history-25');
    });
    expect(extensionApiMock.getHistoryItem).toHaveBeenCalledTimes(25);

    // Evicted oldest item must be refetched
    await act(async () => {
      await result.current.fetchHistoryItemById('history-1');
    });
    expect(extensionApiMock.getHistoryItem).toHaveBeenCalledTimes(26);
  });

  it('exposes initial list failure and retries the same query', async () => {
    extensionApiMock.getHistoryMetadataPage.mockRejectedValueOnce(new Error('Read failed'));
    const { result } = renderHistoryData();
    await flushMount();
    expect(result.current.loading).toBe(false);
    expect(result.current.loadError).toBe(true);
    expect(result.current.history).toEqual([]);
    await act(async () => {
      await result.current.retryLoadHistory();
    });
    expect(result.current.loadError).toBe(false);
    expect(result.current.history).toHaveLength(2);
    expect(extensionApiMock.getHistoryMetadataPage).toHaveBeenLastCalledWith(
      0,
      PAGINATION.DEFAULT_PER_PAGE,
      '',
    );
  });

  it.each(['delete', 'clear'] as const)(
    'retains rows and selection after %s failure and retries',
    async (kind) => {
      const { result } = renderHistoryData();
      await flushMount();
      expect(result.current.loading).toBe(false);
      await act(async () => {
        await result.current.handleSelectHistoryItem(createHistoryListEntry(HISTORY_ID));
      });
      const failingApi =
        kind === 'delete' ? extensionApiMock.deleteHistory : extensionApiMock.clearAllHistory;
      failingApi.mockRejectedValueOnce(new Error('Write failed'));
      await act(async () => {
        if (kind === 'delete') await result.current.handleDelete(HISTORY_ID, true);
        else await result.current.handleClearAll(true);
      });
      expect(result.current.history).toHaveLength(2);
      expect(result.current.selectedItem?.id).toBe(HISTORY_ID);
      expect(result.current.failedOperation?.kind).toBe(kind);
      expect(result.current.operationPending).toBe(false);

      extensionApiMock.getHistoryMetadataPage.mockResolvedValue({
        entries: [createHistoryListEntry(SECOND_HISTORY_ID)],
        total: 1,
        totalPages: 1,
      });
      await act(async () => {
        await result.current.retryHistoryOperation();
      });
      expect(failingApi).toHaveBeenCalledTimes(2);
      expect(result.current.failedOperation).toBeNull();
      expect(result.current.selectedItem).toBeNull();
      expect(result.current.history).toHaveLength(kind === 'delete' ? 1 : 0);
    },
  );

  it('keeps loaded rows and selection when refresh fails', async () => {
    const { result } = renderHistoryData();
    await flushMount();
    expect(result.current.loading).toBe(false);
    await act(async () => {
      await result.current.handleSelectHistoryItem(createHistoryListEntry(HISTORY_ID));
    });
    extensionApiMock.getHistoryMetadataPage.mockRejectedValueOnce(new Error('Refresh failed'));
    await act(async () => {
      await result.current.retryLoadHistory();
    });
    expect(result.current.loadError).toBe(true);
    expect(result.current.history).toHaveLength(2);
    expect(result.current.selectedItem?.id).toBe(HISTORY_ID);
  });

  it.each(['resolve', 'reject'] as const)(
    'ignores stale list %s after history is cleared',
    async (completion) => {
      const { result } = renderHistoryData();
      await flushMount();
      expect(result.current.loading).toBe(false);
      const lateRead = deferred<{
        entries: ReturnType<typeof createHistoryListEntry>[];
        total: number;
        totalPages: number;
      }>();
      extensionApiMock.getHistoryMetadataPage.mockReturnValueOnce(lateRead.promise);
      let request!: Promise<void>;
      act(() => {
        request = result.current.retryLoadHistory();
      });
      await act(async () => {
        await result.current.retryLoadHistory();
      });
      await act(async () => {
        await result.current.handleClearAll(true);
      });
      await act(async () => {
        if (completion === 'resolve')
          lateRead.resolve({
            entries: [createHistoryListEntry(HISTORY_ID)],
            total: 1,
            totalPages: 1,
          });
        else lateRead.reject(new Error('Late failure'));
        await request;
      });
      expect(result.current.history).toEqual([]);
      expect(result.current.loadError).toBe(false);
      expect(result.current.loading).toBe(false);
    },
  );

  it.each(['delete', 'clear'] as const)(
    'keeps an in-flight search current when %s is attempted on retained rows',
    async (kind) => {
      const { result } = renderHistoryData();
      await flushMount();
      expect(result.current.loading).toBe(false);
      const pendingSearch = deferred<{
        entries: ReturnType<typeof createHistoryListEntry>[];
        total: number;
        totalPages: number;
      }>();
      extensionApiMock.getHistoryMetadataPage.mockReturnValueOnce(pendingSearch.promise);
      await act(async () => {
        result.current.setSearchQuery('new');
      });
      act(() => {
        result.current.handleSearch();
      });
      expect(result.current.loading).toBe(true);
      expect(result.current.history[0].id).toBe(HISTORY_ID);
      await act(async () => {
        if (kind === 'delete') await result.current.handleDelete(HISTORY_ID, true);
        else await result.current.handleClearAll(true);
      });
      expect(extensionApiMock.deleteHistory).not.toHaveBeenCalled();
      expect(extensionApiMock.clearAllHistory).not.toHaveBeenCalled();
      expect(result.current.loading).toBe(true);
      await act(async () => {
        pendingSearch.resolve({
          entries: [createHistoryListEntry('new')],
          total: 1,
          totalPages: 1,
        });
        await pendingSearch.promise;
      });
      expect(result.current.activeSearchQuery).toBe('new');
      expect(result.current.history.map(({ id }) => id)).toEqual(['new']);
      expect(result.current.loading).toBe(false);
      expect(result.current.loadError).toBe(false);
      expect(result.current.failedOperation).toBeNull();
    },
  );

  it.each(['delete', 'clear'] as const)(
    'blocks %s immediately when a refresh starts before React rerenders',
    async (kind) => {
      const { result } = renderHistoryData();
      await flushMount();
      expect(result.current.loading).toBe(false);
      const actions = result.current;
      await act(async () => {
        const refresh = actions.retryLoadHistory();
        if (kind === 'delete') await actions.handleDelete(HISTORY_ID, true);
        else await actions.handleClearAll(true);
        await refresh;
      });
      expect(extensionApiMock.deleteHistory).not.toHaveBeenCalled();
      expect(extensionApiMock.clearAllHistory).not.toHaveBeenCalled();
      expect(result.current.history).toHaveLength(2);
      expect(result.current.loadError).toBe(false);
    },
  );

  it('ignores an older read failure after a newer refresh succeeds', async () => {
    const { result } = renderHistoryData();
    await flushMount();
    expect(result.current.loading).toBe(false);
    const lateRead = deferred<never>();
    extensionApiMock.getHistoryMetadataPage.mockReturnValueOnce(lateRead.promise);
    let request!: Promise<void>;
    act(() => {
      request = result.current.retryLoadHistory();
    });
    await act(async () => {
      await result.current.retryLoadHistory();
    });
    await act(async () => {
      lateRead.reject(new Error('Old read failed'));
      await request;
    });
    expect(result.current.loadError).toBe(false);
    expect(result.current.history).toHaveLength(2);
  });

  it('polls reanalyze task until completion and refreshes selected item', async () => {
    vi.useFakeTimers();
    const detailedProgress = {
      stage: 'analyzing' as const,
      current: 45,
      total: 100,
      estimatedTimeRemaining: -1,
      stageMessageKey: AI.ANALYSIS_PROGRESS_MESSAGE_KEYS.RECEIVING,
      stageMessageParams: {
        [AI.ANALYSIS_PROGRESS_PARAM_KEYS.CHARACTERS]: 1024,
      },
    };
    extensionApiMock.getTaskStatus
      .mockResolvedValueOnce({ status: 'running', progress: 45, detailedProgress })
      .mockResolvedValueOnce({ status: 'completed', progress: 100 });

    const initialItem = createHistoryItem(HISTORY_ID);
    const refreshedItem = createHistoryItem(HISTORY_ID, HISTORY_TITLE_UPDATED);
    const fetchHistoryItemById = vi.fn().mockResolvedValue(refreshedItem);

    const { result } = renderHook(() => {
      const [selectedItem, setSelectedItem] = React.useState<HistoryItem | null>(initialItem);
      return {
        selectedItem,
        ...useHistoryReanalyze({
          selectedItem,
          fetchHistoryItemById,
          setSelectedItem,
        }),
      };
    });

    await act(async () => {
      await result.current.handleReanalyze();
      await Promise.resolve();
    });

    expect(extensionApiMock.startAnalysis).toHaveBeenCalledWith({
      historyId: HISTORY_ID,
      metadata: { url: initialItem.url },
    });
    expect(result.current.isReanalyzing).toBe(true);
    expect(result.current.reanalyzeProgress).toBe(45);
    expect(result.current.reanalyzeDetailedProgress).toEqual(detailedProgress);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS);
    });

    expect(fetchHistoryItemById).toHaveBeenCalledWith(HISTORY_ID, { force: true });
    expect(result.current.selectedItem?.title).toBe(HISTORY_TITLE_UPDATED);
    expect(result.current.isReanalyzing).toBe(false);
    expect(result.current.reanalyzeTaskId).toBeNull();
    expect(result.current.reanalyzeProgress).toBeNull();
    expect(result.current.reanalyzeDetailedProgress).toBeNull();
  });

  it('keeps the visible report and retries only the read after a completed task', async () => {
    extensionApiMock.getTaskStatus.mockResolvedValue({
      status: 'completed',
      dynamicReportFailed: true,
    });
    const initial = createHistoryItem(HISTORY_ID);
    const fetchHistoryItemById = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...initial, title: 'updated' });
    const { result } = renderHook(() => {
      const [selectedItem, setSelectedItem] = React.useState<HistoryItem | null>(initial);
      return {
        selectedItem,
        ...useHistoryReanalyze({ selectedItem, fetchHistoryItemById, setSelectedItem }),
      };
    });
    await act(async () => {
      await result.current.handleReanalyze();
    });
    expect(result.current.selectedItem).toBe(initial);
    expect(result.current.refreshFailed).toBe(true);
    await act(async () => {
      await result.current.retryRefresh();
    });
    expect(result.current.selectedItem?.title).toBe('updated');
    expect(result.current.partialReport).toBe(true);
    expect(result.current.refreshFailed).toBe(false);
    expect(extensionApiMock.startAnalysis).toHaveBeenCalledOnce();
  });

  it('retries a transient reanalyze status error', async () => {
    vi.useFakeTimers();
    extensionApiMock.getTaskStatus
      .mockRejectedValueOnce(new Error('service worker restarted'))
      .mockResolvedValueOnce({ status: 'completed', progress: 100 });
    const initialItem = createHistoryItem(HISTORY_ID);
    const refreshedItem = createHistoryItem(HISTORY_ID, HISTORY_TITLE_UPDATED);
    const fetchHistoryItemById = vi.fn().mockResolvedValue(refreshedItem);

    const { result } = renderHook(() => {
      const [selectedItem, setSelectedItem] = React.useState<HistoryItem | null>(initialItem);
      return {
        selectedItem,
        ...useHistoryReanalyze({ selectedItem, fetchHistoryItemById, setSelectedItem }),
      };
    });

    await act(async () => {
      await result.current.handleReanalyze();
      await Promise.resolve();
    });
    expect(result.current.isReanalyzing).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS);
    });

    expect(extensionApiMock.getTaskStatus).toHaveBeenCalledTimes(2);
    expect(fetchHistoryItemById).toHaveBeenCalledWith(HISTORY_ID, { force: true });
    expect(result.current.selectedItem?.title).toBe(HISTORY_TITLE_UPDATED);
    expect(result.current.reanalyzeError).toBe('');
  });

  it('surfaces task failure during reanalyze polling', async () => {
    extensionApiMock.getTaskStatus.mockResolvedValue({
      status: 'failed',
      error: REANALYZE_FAILED,
    });

    const initialItem = createHistoryItem(HISTORY_ID);
    const fetchHistoryItemById = vi.fn().mockResolvedValue(initialItem);

    const { result } = renderHook(() => {
      const [selectedItem, setSelectedItem] = React.useState<HistoryItem | null>(initialItem);
      return useHistoryReanalyze({
        selectedItem,
        fetchHistoryItemById,
        setSelectedItem,
      });
    });

    await act(async () => {
      await result.current.handleReanalyze();
    });

    await waitFor(() => {
      expect(result.current.reanalyzeError).toBe(REANALYZE_FAILED);
      expect(result.current.isReanalyzing).toBe(false);
      expect(result.current.reanalyzeTaskId).toBeNull();
    });
    expect(fetchHistoryItemById).not.toHaveBeenCalled();
  });

  it.each([
    [
      { status: 'failed', error: 'Could not save the dynamic report' },
      'Could not save the dynamic report',
    ],
    [null, 'history.reanalyzeTaskMissing'],
  ])('surfaces a dynamic report polling error on the originating item', async (status, message) => {
    vi.useFakeTimers();
    extensionApiMock.getTaskStatus
      .mockResolvedValueOnce({ status: 'running', progress: 45 })
      .mockResolvedValue(status);
    const initialItem = createHistoryItem(HISTORY_ID);
    const otherItem = createHistoryItem(SECOND_HISTORY_ID);
    const fetchHistoryItemById = vi.fn();
    const setSelectedItem = vi.fn();
    const { result, rerender } = renderHook(
      ({ selectedItem }) =>
        useHistoryReanalyze({ selectedItem, fetchHistoryItemById, setSelectedItem }),
      { initialProps: { selectedItem: initialItem } },
    );

    await act(async () => {
      await result.current.handleGenerateDynamicReport();
    });
    expect(result.current.isGeneratingDynamic).toBe(true);
    expect(result.current.isReanalyzing).toBe(false);
    rerender({ selectedItem: otherItem });
    expect(result.current.isGeneratingDynamic).toBe(false);
    expect(result.current.reanalyzeProgress).toBeNull();
    expect(result.current.busyElsewhere).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMING.POLL_TASK_RUNNING_MS * RETRY.MAX_ATTEMPTS ** 2);
    });

    expect(result.current.isReanalyzing).toBe(false);
    expect(result.current.generateDynamicError).toBe('');
    rerender({ selectedItem: initialItem });
    expect(result.current.generateDynamicError).toBe(message);
    expect(result.current.reanalyzeError).toBe('');
    expect(fetchHistoryItemById).not.toHaveBeenCalled();
  });
});

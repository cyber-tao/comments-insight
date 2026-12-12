import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RETRY, TIMING } from '@/config/constants';
import { type HistoryItem, type TaskProgress } from '@/types';
import { ExtensionAPI } from '@/utils/extension-api';
import { Logger } from '@/utils/logger';

interface UseHistoryReanalyzeOptions {
  selectedItem: HistoryItem | null;
  fetchHistoryItemById: (id: string, options?: { force?: boolean }) => Promise<HistoryItem | null>;
  setSelectedItem: React.Dispatch<React.SetStateAction<HistoryItem | null>>;
}

interface HistoryTaskError {
  historyId: string;
  message: string;
}

export function useHistoryReanalyze({
  selectedItem,
  fetchHistoryItemById,
  setSelectedItem,
}: UseHistoryReanalyzeOptions) {
  const { t } = useTranslation();
  const [active, setActive] = useState<{
    kind: 'analysis' | 'dynamic';
    historyId: string;
    taskId?: string;
  } | null>(null);
  const busy = useRef(false);
  const [refreshFailedId, setRefreshFailedId] = useState<string | null>(null);
  const [partialId, setPartialId] = useState<string | null>(null);
  const refreshResult = useCallback(
    async (historyId: string) => {
      let refreshed: HistoryItem | null;
      try {
        refreshed = await fetchHistoryItemById(historyId, { force: true });
      } catch (error) {
        Logger.error('[History] Failed to refresh the saved result', { error });
        refreshed = null;
      }
      if (isUnmountedRef.current) return;
      if (!refreshed) {
        setRefreshFailedId(historyId);
        return;
      }
      setRefreshFailedId((current) => (current === historyId ? null : current));
      setSelectedItem((current) => (current?.id === historyId ? refreshed : current));
    },
    [fetchHistoryItemById, setSelectedItem],
  );
  const [reanalyzeProgress, setReanalyzeProgress] = useState<number | null>(null);
  const [reanalyzeDetailedProgress, setReanalyzeDetailedProgress] = useState<TaskProgress | null>(
    null,
  );
  const [reanalyzeMessage, setReanalyzeMessage] = useState<string | null>(null);
  const [reanalyzeError, setReanalyzeError] = useState<HistoryTaskError | null>(null);
  const [generateDynamicError, setGenerateDynamicError] = useState<HistoryTaskError | null>(null);

  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUnmountedRef = useRef(false);

  const clearPollTimeout = useCallback(() => {
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
  }, []);

  const resetReanalyzeState = useCallback(() => {
    busy.current = false;
    setActive(null);
    setReanalyzeProgress(null);
    setReanalyzeDetailedProgress(null);
    setReanalyzeMessage(null);
  }, []);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      clearPollTimeout();
    };
  }, [clearPollTimeout]);

  const monitorReanalyzeTask = useCallback(
    (taskId: string, historyId: string, kind: 'analysis' | 'dynamic') => {
      clearPollTimeout();

      const setTaskError = kind === 'dynamic' ? setGenerateDynamicError : setReanalyzeError;
      const failureKey =
        kind === 'dynamic' ? 'history.generateDynamicFailed' : 'history.reanalyzeFailed';
      let consecutiveErrors = 0;
      const pollTaskStatus = async () => {
        if (isUnmountedRef.current) {
          return;
        }

        try {
          const task = await ExtensionAPI.getTaskStatus(taskId);
          if (isUnmountedRef.current) {
            return;
          }
          if (!task) {
            throw new Error(t('history.reanalyzeTaskMissing'));
          }

          if (task.status === 'running' || task.status === 'pending') {
            consecutiveErrors = 0;
            setReanalyzeProgress(typeof task.progress === 'number' ? task.progress : 0);
            setReanalyzeDetailedProgress(task.detailedProgress ?? null);
            setReanalyzeMessage(task.message || task.error || null);
            pollTimeoutRef.current = setTimeout(() => {
              void pollTaskStatus();
            }, TIMING.POLL_TASK_RUNNING_MS);
            return;
          }

          if (task.status === 'completed') {
            setPartialId((current) =>
              task.dynamicReportFailed ? historyId : current === historyId ? null : current,
            );
            await refreshResult(historyId);
            if (isUnmountedRef.current) return;
            resetReanalyzeState();
            clearPollTimeout();
            return;
          }

          setTaskError({ historyId, message: task.error || t(failureKey) });
          resetReanalyzeState();
          clearPollTimeout();
        } catch (error) {
          Logger.error('[History] Failed to monitor reanalyze task', { taskId, error });
          consecutiveErrors += 1;
          if (consecutiveErrors < RETRY.MAX_ATTEMPTS && !isUnmountedRef.current) {
            pollTimeoutRef.current = setTimeout(
              () => void pollTaskStatus(),
              TIMING.POLL_TASK_RUNNING_MS * consecutiveErrors,
            );
            return;
          }
          if (!isUnmountedRef.current) {
            setTaskError({
              historyId,
              message: error instanceof Error ? error.message : t(failureKey),
            });
            resetReanalyzeState();
          }
          clearPollTimeout();
        }
      };

      void pollTaskStatus();
    },
    [clearPollTimeout, refreshResult, resetReanalyzeState, t],
  );

  const start = useCallback(
    async (kind: 'analysis' | 'dynamic') => {
      if (!selectedItem || busy.current || (kind === 'analysis' && !selectedItem.comments.length))
        return;
      const historyId = selectedItem.id;
      const setError = kind === 'analysis' ? setReanalyzeError : setGenerateDynamicError;
      busy.current = true;
      setError(null);
      setPartialId(null);
      setActive({ historyId, kind });
      setReanalyzeProgress(0);
      try {
        let taskId: string | undefined;
        if (kind === 'analysis') {
          const response = await ExtensionAPI.startAnalysis({
            historyId,
            metadata: { url: selectedItem.url },
          });
          taskId = response?.taskId;
          if (!taskId) throw new Error(t('history.reanalyzeStartFailed'));
        } else {
          const response = await ExtensionAPI.generateDynamicReport(historyId);
          taskId = response?.taskId;
          if (!response?.success || !taskId)
            throw new Error(response?.error || t('history.generateDynamicFailed'));
        }
        if (isUnmountedRef.current) return;
        setActive({ historyId, kind, taskId });
        monitorReanalyzeTask(taskId, historyId, kind);
      } catch (error) {
        if (isUnmountedRef.current) return;
        Logger.error('[History] Failed to start report task', { error });
        setError({
          historyId,
          message:
            error instanceof Error
              ? error.message
              : t(
                  kind === 'analysis' ? 'history.reanalyzeFailed' : 'history.generateDynamicFailed',
                ),
        });
        resetReanalyzeState();
      }
    },
    [monitorReanalyzeTask, resetReanalyzeState, selectedItem, t],
  );
  const current = active && active.historyId === selectedItem?.id ? active : null;
  return {
    handleReanalyze: () => start('analysis'),
    isReanalyzing: current?.kind === 'analysis',
    busyElsewhere: Boolean(active && !current),
    refreshFailed: refreshFailedId === selectedItem?.id,
    partialReport: partialId === selectedItem?.id,
    retryRefresh: () => selectedItem && refreshResult(selectedItem.id),
    reanalyzeError:
      reanalyzeError && reanalyzeError.historyId === selectedItem?.id ? reanalyzeError.message : '',
    reanalyzeDetailedProgress: current ? reanalyzeDetailedProgress : null,
    reanalyzeMessage: current ? reanalyzeMessage : null,
    reanalyzeProgress: current ? reanalyzeProgress : null,
    reanalyzeTaskId: current?.taskId ?? null,
    reanalyzingHistoryId: active?.historyId ?? null,
    isGeneratingDynamic: current?.kind === 'dynamic',
    generateDynamicError:
      generateDynamicError && generateDynamicError.historyId === selectedItem?.id
        ? generateDynamicError.message
        : '',
    handleGenerateDynamicReport: () => start('dynamic'),
  };
}

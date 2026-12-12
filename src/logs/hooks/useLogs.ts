import { useState, useCallback, useMemo, useRef } from 'react';
import { STORAGE, LOG_PREFIX, MESSAGES } from '@/config/constants';
import { Logger, LogLevel } from '@/utils/logger';
import { sanitizeAiLogEntry, sanitizeStringIndex } from '@/utils/storage-validation';
import { sendMessage } from '@/utils/chrome-message';
import { fromExtensionErrorPayload } from '@/utils/error-types';

export interface AILog {
  type: 'extraction' | 'analysis';
  timestamp: number;
  prompt: string;
  response: string;
}

export interface SystemLog {
  level: LogLevel;
  timestamp: number;
  message: string;
  context?: string;
  data?: Record<string, unknown>;
  stack?: string;
}

export type LogEntry =
  | (AILog & { key: string; logType: 'ai' })
  | (SystemLog & { key: string; logType: 'system' });

export type AiLogEntry = AILog & { key: string; logType: 'ai' };
export type SystemLogEntry = SystemLog & { key: string; logType: 'system' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeSystemLogLevel(level: unknown): SystemLog['level'] | null {
  if (level === 'DEBUG' || level === 'INFO' || level === 'WARN' || level === 'ERROR') {
    return level as SystemLog['level'];
  }
  return null;
}

function isSystemLog(value: unknown): value is SystemLog {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.timestamp === 'number' &&
    typeof value.message === 'string' &&
    normalizeSystemLogLevel(value.level) !== null
  );
}

export function useLogs() {
  const [aiLogs, setAiLogs] = useState<AiLogEntry[]>([]);
  const [systemLogs, setSystemLogs] = useState<SystemLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [writing, setWriting] = useState(false);
  const readRevision = useRef(0);
  const writesInFlight = useRef(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');

  const loadLogs = useCallback(async () => {
    if (writesInFlight.current) return;
    const revision = ++readRevision.current;
    setLoading(true);
    try {
      const indexResult = await chrome.storage.local.get([
        STORAGE.AI_LOG_INDEX_KEY,
        STORAGE.SYSTEM_LOG_INDEX_KEY,
      ]);
      if (revision !== readRevision.current) return;
      const aiLogKeys = sanitizeStringIndex(indexResult[STORAGE.AI_LOG_INDEX_KEY]);
      const systemLogKeys = sanitizeStringIndex(indexResult[STORAGE.SYSTEM_LOG_INDEX_KEY]);
      const allKeys = [...aiLogKeys, ...systemLogKeys];

      const storage = allKeys.length > 0 ? await chrome.storage.local.get(allKeys) : {};
      if (revision !== readRevision.current) return;

      const loadedAiLogs = Object.entries(storage)
        .filter(([key]) => key.startsWith(LOG_PREFIX.AI))
        .map(([key, value]) => {
          const aiLog = sanitizeAiLogEntry(value);
          if (!aiLog) return null;
          return { key, ...aiLog, logType: 'ai' as const };
        })
        .filter((log): log is AiLogEntry => log !== null)
        .sort((a, b) => b.timestamp - a.timestamp);

      const loadedSystemLogs = Object.entries(storage)
        .filter(([key]) => key.startsWith(LOG_PREFIX.SYSTEM))
        .map(([key, value]) => {
          if (!isSystemLog(value)) return null;
          return { key, ...(value as SystemLog), logType: 'system' as const };
        })
        .filter((log): log is SystemLogEntry => log !== null)
        .sort((a, b) => b.timestamp - a.timestamp);

      setAiLogs(loadedAiLogs);
      setSystemLogs(loadedSystemLogs);
      setHasLoaded(true);
      setLoadFailed(false);
    } catch (error) {
      if (revision !== readRevision.current) return;
      setLoadFailed(true);
      Logger.error('[Logs] Failed to load logs', { error });
    } finally {
      if (revision === readRevision.current) setLoading(false);
    }
  }, []);

  const removeLogs = useCallback(async (entry?: { key: string; kind: 'ai' | 'system' }) => {
    // An earlier read must never restore deleted rows, even if its second storage read finishes last.
    ++readRevision.current;
    ++writesInFlight.current;
    setLoading(false);
    setWriting(true);
    const failure = entry ? 'Failed to delete log' : 'Failed to clear logs';
    try {
      const response = await sendMessage<{ success?: boolean; error?: unknown }>(
        entry
          ? { type: MESSAGES.DELETE_LOG, payload: entry }
          : { type: MESSAGES.CLEAR_LOGS, payload: { kind: 'all' } },
      );
      if (!response?.success) {
        throw fromExtensionErrorPayload(response?.error ?? failure);
      }
      if (!entry) {
        setAiLogs([]);
        setSystemLogs([]);
        setHasLoaded(true);
        setLoadFailed(false);
      } else if (entry.kind === 'ai') {
        setAiLogs((prev) => prev.filter((log) => log.key !== entry.key));
      } else {
        setSystemLogs((prev) => prev.filter((log) => log.key !== entry.key));
      }
    } catch (error) {
      Logger.error(`[Logs] ${failure}`, { error });
      throw error;
    } finally {
      if (--writesInFlight.current === 0) setWriting(false);
    }
  }, []);

  const clearAllLogs = useCallback(() => removeLogs(), [removeLogs]);
  const deleteLog = useCallback(
    (key: string, kind: 'ai' | 'system') => removeLogs({ key, kind }),
    [removeLogs],
  );

  const filteredAiLogs = useMemo(() => {
    if (!searchQuery) return aiLogs;
    const lowerQuery = searchQuery.toLowerCase();
    return aiLogs.filter(
      (log) =>
        log.prompt?.toLowerCase().includes(lowerQuery) ||
        log.response?.toLowerCase().includes(lowerQuery),
    );
  }, [aiLogs, searchQuery]);

  const filteredSystemLogs = useMemo(() => {
    return systemLogs.filter((log) => {
      if (levelFilter !== 'all' && log.level !== levelFilter) return false;
      if (searchQuery) {
        const lowerQuery = searchQuery.toLowerCase();
        return (
          log.message?.toLowerCase().includes(lowerQuery) ||
          JSON.stringify(log.data || {})
            .toLowerCase()
            .includes(lowerQuery)
        );
      }
      return true;
    });
  }, [systemLogs, levelFilter, searchQuery]);

  const systemStats = useMemo(() => {
    let errors = 0,
      debugs = 0,
      infos = 0,
      warns = 0;
    systemLogs.forEach((l) => {
      if (l.level === 'ERROR') errors++;
      else if (l.level === 'DEBUG') debugs++;
      else if (l.level === 'INFO') infos++;
      else if (l.level === 'WARN') warns++;
    });
    return { total: systemLogs.length, errors, debugs, infos, warns };
  }, [systemLogs]);

  return {
    loading,
    hasLoaded,
    loadFailed,
    writing,
    aiLogs: filteredAiLogs,
    systemLogs: filteredSystemLogs,
    systemStats,
    searchQuery,
    setSearchQuery,
    levelFilter,
    setLevelFilter,
    loadLogs,
    clearAllLogs,
    deleteLog,
  };
}

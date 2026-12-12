import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIMITS, MESSAGES, STORAGE } from '@/config/constants';
import { SearchIcon } from '@/components/Icons';
import { Logger } from '@/utils/logger';
import type { SelectorRule } from '@/types';

const SELECTOR_STATE_PERSIST_DEBOUNCE_MS = 300;

interface SelectorTestResult {
  success: boolean;
  total?: number;
  items?: string[];
  error?: string;
}

export const SelectorTester: React.FC = () => {
  const { t } = useTranslation();
  const [selector, setSelector] = useState('');
  const [selectorType, setSelectorType] = useState<SelectorRule['type']>('css');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const mountedRef = useRef(true);
  const skipNextPersistRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    const loadState = async () => {
      try {
        const stored = await chrome.storage.local.get(STORAGE.SELECTOR_TESTER_STATE_KEY);
        if (!mountedRef.current) return;
        const state = stored?.[STORAGE.SELECTOR_TESTER_STATE_KEY] as
          | {
              selector?: string;
              selectorType?: SelectorRule['type'];
              results?: string[];
              total?: number | null;
            }
          | undefined;
        if (state) {
          if (typeof state.selector === 'string') {
            setSelector(state.selector);
          }
          if (state.selectorType === 'css' || state.selectorType === 'xpath') {
            setSelectorType(state.selectorType);
          }
          if (Array.isArray(state.results)) {
            setResults(state.results);
          }
          if (typeof state.total === 'number' || state.total === null) {
            setTotal(state.total ?? null);
          }
        }
      } finally {
        if (mountedRef.current) {
          setHydrated(true);
        }
      }
    };

    void loadState();

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    const payload = {
      selector,
      selectorType,
      results,
      total,
    };
    const timerId = setTimeout(() => {
      void (async () => {
        try {
          await chrome.storage.local.set({ [STORAGE.SELECTOR_TESTER_STATE_KEY]: payload });
        } catch (storageError) {
          Logger.debug('[SelectorTester] Failed to persist selector tester state', {
            error: storageError,
          });
        }
      })();
    }, SELECTOR_STATE_PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(timerId);
  }, [hydrated, selector, selectorType, results, total]);

  const handleTest = async () => {
    if (loading) return;
    const trimmed = selector.trim();
    if (!trimmed) {
      skipNextPersistRef.current = true;
      setSelector('');
      setSelectorType('css');
      setResults([]);
      setTotal(null);
      setError(null);
      await chrome.storage.local.remove(STORAGE.SELECTOR_TESTER_STATE_KEY);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = (await chrome.runtime.sendMessage({
        type: MESSAGES.TEST_SELECTOR,
        payload: { selector: trimmed, selectorType },
      })) as SelectorTestResult | undefined;

      if (!mountedRef.current) return;

      if (response?.success) {
        setResults(response.items || []);
        setTotal(typeof response.total === 'number' ? response.total : response.items?.length || 0);
        return;
      }

      setResults([]);
      setTotal(null);
      setError(response?.error || t('popup.selectorTesterFailed'));
    } catch (err) {
      if (!mountedRef.current) return;
      setResults([]);
      setTotal(null);
      setError(err instanceof Error ? err.message : t('popup.selectorTesterFailed'));
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void handleTest();
    }
  };

  const showEmpty = total === 0 && !loading;
  const showResults = results.length > 0;
  const showTruncated = typeof total === 'number' && total > results.length && results.length > 0;

  return (
    <div
      className="p-4"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderTop: '1px solid var(--border-primary)',
      }}
    >
      <div className="flex items-center justify-between mb-2.5">
        <h3
          className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5"
          style={{ color: 'var(--text-muted)' }}
        >
          <SearchIcon size={13} />
          {t('popup.selectorTesterTitle')}
        </h3>
      </div>
      <div className="space-y-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            aria-label={t('popup.selectorTesterTitle')}
            className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-mono-code theme-input"
            placeholder={t('popup.selectorTesterPlaceholder')}
            value={selector}
            onChange={(e) => setSelector(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={LIMITS.SELECTOR_TEST_MAX_QUERY_LENGTH}
          />
          <select
            aria-label={t('options.crawlingConfigs.selectorType')}
            className="px-2 py-1.5 rounded-lg text-xs font-mono-code theme-input"
            value={selectorType}
            onChange={(e) => setSelectorType(e.target.value as SelectorRule['type'])}
          >
            <option value="css">{t('popup.selectorTypeCss')}</option>
            <option value="xpath">{t('popup.selectorTypeXpath')}</option>
          </select>
          <button
            type="button"
            className="px-3 py-1.5 text-xs rounded-lg font-medium text-white disabled:opacity-50 transition-colors"
            style={{ backgroundColor: 'var(--accent-primary-fill)' }}
            onClick={handleTest}
            disabled={loading}
          >
            {loading ? t('popup.selectorTesterTesting') : t('popup.selectorTesterButton')}
          </button>
        </div>

        {typeof total === 'number' && (
          <div className="text-xs tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
            {t('popup.selectorTesterMatches', { count: total })}
          </div>
        )}

        {showTruncated && (
          <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {t('popup.selectorTesterTruncated', { count: LIMITS.SELECTOR_TEST_MAX_RESULTS })}
          </div>
        )}

        {error && (
          <div className="text-xs" style={{ color: 'var(--accent-danger)' }}>
            {error}
          </div>
        )}

        {showEmpty && !error && (
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t('popup.selectorTesterNoResults')}
          </div>
        )}

        {showResults && (
          <ul
            className="max-h-40 overflow-y-auto rounded-lg text-xs"
            style={{
              backgroundColor: 'var(--bg-tertiary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            {results.map((item, index) => (
              <li
                key={index}
                className="flex items-start gap-2 px-3 py-2"
                style={{ borderBottom: '1px solid var(--border-primary)' }}
              >
                <span
                  className="mt-0.5 flex h-5 w-5 items-center justify-center rounded text-[10px] font-mono-code font-semibold tabular-nums shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-primary-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {index + 1}
                </span>
                <span className="flex-1 break-words">
                  {item || t('popup.selectorTesterEmptyItem')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

import { useState, useCallback, useRef } from 'react';
import { isRestrictedUrl } from '@/utils/url';
import { Logger } from '@/utils/logger';
import { getDomain } from '@/utils/url';
import { ExtensionAPI } from '@/utils/extension-api';
import { TEXT } from '@/config/constants';

export interface PageInfo {
  url: string;
  title: string;
  domain: string;
  tabId?: number;
}

export interface PageStatus {
  extracted: boolean;
  analyzed: boolean;
  extractedAt?: number;
  analyzedAt?: number;
  commentsCount?: number;
  historyId?: string;
  hasConfig?: boolean;
  historyReadFailed?: boolean;
}

export function usePageInfo() {
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [pageStatus, setPageStatus] = useState<PageStatus>({
    extracted: false,
    analyzed: false,
    hasConfig: false,
  });
  const [loading, setLoading] = useState(true);

  const request = useRef(0);

  const loadPageInfo = useCallback(async () => {
    const id = ++request.current;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (id !== request.current) return null;
      if (!tab?.url || isRestrictedUrl(tab.url) || !/^https?:\/\//i.test(tab.url)) {
        setPageInfo(null);
        setPageStatus({ extracted: false, analyzed: false });
        return null;
      }

      const info: PageInfo = {
        url: tab.url,
        title: tab.title || '',
        domain: getDomain(tab.url) || TEXT.UNKNOWN,
        tabId: tab.id,
      };
      const [rule, history] = await Promise.allSettled([
        ExtensionAPI.getCrawlingConfig(new URL(tab.url).hostname),
        ExtensionAPI.getHistorySummaryByUrl(tab.url),
      ]);
      if (id !== request.current) return null;
      if (rule.status === 'rejected')
        Logger.warn('[usePageInfo] Failed to check config status', { error: rule.reason });
      if (history.status === 'rejected')
        Logger.error('[usePageInfo] Failed to check page status', { error: history.reason });
      const item = history.status === 'fulfilled' ? history.value : null;
      setPageInfo(info);
      setPageStatus({
        extracted: Boolean(item),
        analyzed: Boolean(item?.hasAnalysis),
        extractedAt: item?.extractedAt,
        analyzedAt: item?.analyzedAt,
        commentsCount: item?.commentsCount,
        historyId: item?.id,
        historyReadFailed: history.status === 'rejected',
        hasConfig: rule.status === 'fulfilled' ? Boolean(rule.value) : undefined,
      });
      return info;
    } catch (error) {
      Logger.error('[usePageInfo] Failed to load page info', { error });
      if (id === request.current) {
        setPageInfo(null);
        setPageStatus({ extracted: false, analyzed: false, historyReadFailed: true });
      }
      return null;
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);

  const refreshPageStatus = useCallback(async () => {
    await loadPageInfo();
  }, [loadPageInfo]);

  return {
    pageInfo,
    pageStatus,
    loading,
    loadPageInfo,
    refreshPageStatus,
  };
}

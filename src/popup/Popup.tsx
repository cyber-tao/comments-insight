import * as React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { STORAGE } from '@/config/constants';
import type { CrawlingConfigUpdateState } from '@/types';
import { Logger } from '@/utils/logger';
import { changeLanguage } from '@/utils/i18n';
import { ExtensionAPI } from '@/utils/extension-api';
import { sanitizeCrawlingConfigUpdateState } from '@/utils/storage-validation';
import { NavigationService } from './utils/navigation';
import { useTask } from './hooks/useTask';
import { usePageInfo } from './hooks/usePageInfo';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { Header } from './components/Header';
import { ConfigUpdateBanner } from './components/ConfigUpdateBanner';
import { PageStatus } from './components/PageStatus';
import { ActionButtons } from './components/ActionButtons';
import { SelectorTester } from './components/SelectorTester';

const Popup: React.FC = () => {
  const { t } = useTranslation();
  const [version, setVersion] = useState('');
  const [aiModelName, setAIModelName] = useState('');
  const [developerMode, setDeveloperMode] = useState(false);
  const [configUpdateState, setConfigUpdateState] = useState<CrawlingConfigUpdateState | null>(
    null,
  );

  const { pageInfo, pageStatus, loading, loadPageInfo, refreshPageStatus } = usePageInfo();
  // Initialize theme side-effect (applies dark/light class to document)
  useTheme();
  const toast = useToast();

  const {
    currentTask,
    loadCurrentTask,
    startExtraction,
    startConfigGeneration,
    startAnalysis,
    cancelTask,
  } = useTask({
    onStatusRefresh: refreshPageStatus,
  });

  const loadBootstrapSettings = useCallback(async () => {
    try {
      const settings = await ExtensionAPI.getSettings();
      if (settings) {
        if (settings.language) {
          await changeLanguage(settings.language);
        }
        if (settings.aiModel?.apiUrl?.trim() && settings.aiModel.model?.trim()) {
          setAIModelName(settings.aiModel.model);
        }
        setDeveloperMode(!!settings.developerMode);
      }
    } catch (error) {
      Logger.error('[Popup] Failed to load bootstrap settings', { error });
    }
  }, []);

  const loadVersion = useCallback(async () => {
    try {
      const manifest = chrome.runtime.getManifest();
      setVersion(manifest.version);
    } catch (error) {
      Logger.error('[Popup] Failed to load version', { error });
    }
  }, []);

  const loadConfigUpdateState = useCallback(async () => {
    if (typeof ExtensionAPI.getCrawlingConfigUpdateState !== 'function') {
      return;
    }
    try {
      const state = await ExtensionAPI.getCrawlingConfigUpdateState();
      if (state) {
        setConfigUpdateState(state);
      }
    } catch (error) {
      Logger.debug('[Popup] Failed to load config update state', { error });
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      const [info] = await Promise.all([
        loadPageInfo(),
        loadVersion(),
        loadBootstrapSettings(),
        loadConfigUpdateState(),
      ]);
      if (info?.url) {
        let tabId = info.tabId;
        if (tabId === undefined) {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          tabId = tab?.id;
        }
        await loadCurrentTask(info.url, tabId);
      }
    };
    void init();
  }, [loadPageInfo, loadVersion, loadBootstrapSettings, loadConfigUpdateState, loadCurrentTask]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return;
    }
    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !changes[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY]) {
        return;
      }
      setConfigUpdateState(
        sanitizeCrawlingConfigUpdateState(
          changes[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY].newValue,
        ),
      );
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  const handleExtractComments = async () => {
    if (!pageInfo) return;
    try {
      await (pageInfo.tabId !== undefined
        ? startExtraction(pageInfo.url, pageInfo.tabId)
        : startExtraction(pageInfo.url));
    } catch (error) {
      toast.error(
        t('popup.extractionStartFailed', {
          error: String(error instanceof Error ? error.message : error),
        }),
      );
    }
  };

  const handleAnalyzeComments = async () => {
    if (!pageStatus.extracted || !pageStatus.historyId || pageStatus.commentsCount === 0) return;

    try {
      await startAnalysis(pageStatus.historyId, { url: pageInfo?.url });
    } catch (error) {
      Logger.error('[Popup] Failed to start analysis', { error });
      toast.error(
        t('popup.analysisStartFailed', {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await cancelTask(id);
    } catch {
      toast.error(t('popup.cancelFailed'));
      if (pageInfo) await loadCurrentTask(pageInfo.url, pageInfo.tabId);
    }
  };

  const handleGenerateConfig = async () => {
    if (!pageInfo) return;
    try {
      await (pageInfo.tabId !== undefined
        ? startConfigGeneration(pageInfo.url, pageInfo.tabId)
        : startConfigGeneration(pageInfo.url));
    } catch (error) {
      toast.error(
        t('popup.configStartFailed', {
          error: String(error instanceof Error ? error.message : error),
        }),
      );
    }
  };

  const handleOpenHistory = () => {
    NavigationService.openHistoryPage();
  };

  const handleOpenSettings = () => {
    NavigationService.openOptionsPage();
  };

  const handleOpenLogs = () => {
    NavigationService.openLogsPage();
  };

  const handleReviewConfigUpdates = () => {
    void NavigationService.openOptionsPage({ tab: 'crawling', action: 'sync' });
  };

  const handleDismissConfigUpdate = () => {
    if (typeof ExtensionAPI.dismissCrawlingConfigUpdate === 'function') {
      void ExtensionAPI.dismissCrawlingConfigUpdate(
        configUpdateState?.remoteFingerprint
          ? { expectedRemoteFingerprint: configUpdateState.remoteFingerprint }
          : undefined,
      )
        .then(setConfigUpdateState)
        .catch((error) => {
          toast.error(t('errors.storageWriteError'));
          Logger.debug('[Popup] Failed to dismiss config update', { error });
        });
    }
  };

  if (loading) {
    return (
      <div
        className="w-96 p-8 flex flex-col items-center justify-center gap-3"
        style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
      >
        <div
          className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
          style={{ borderColor: 'var(--accent-primary)', borderTopColor: 'transparent' }}
        />
        <div className="text-sm font-medium">{t('common.loading')}</div>
      </div>
    );
  }

  return (
    <div className="w-96" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      <Header
        version={version}
        aiModelName={aiModelName}
        developerMode={developerMode}
        onOpenSettings={handleOpenSettings}
        onOpenLogs={handleOpenLogs}
      />
      {configUpdateState?.hasUpdate && configUpdateState.summary.totalChanges > 0 && (
        <ConfigUpdateBanner
          totalChanges={configUpdateState.summary.totalChanges}
          onReview={handleReviewConfigUpdates}
          onDismiss={handleDismissConfigUpdate}
        />
      )}
      <main>
        <PageStatus pageInfo={pageInfo} pageStatus={pageStatus} />
        <ActionButtons
          pageInfo={pageInfo}
          pageStatus={pageStatus}
          currentTask={currentTask}
          onExtract={handleExtractComments}
          onGenerateConfig={handleGenerateConfig}
          onAnalyze={handleAnalyzeComments}
          onCancel={handleCancel}
          onRetry={refreshPageStatus}
          onConfigureAI={aiModelName ? undefined : handleOpenSettings}
          onOpenHistory={handleOpenHistory}
        />
        {developerMode && <SelectorTester />}
      </main>
      <toast.ToastContainer />
    </div>
  );
};

export default Popup;

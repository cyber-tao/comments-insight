import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CRAWLING_CONFIG_UPDATE, STORAGE } from '@/config/constants';
import type { CrawlingConfigUpdateState } from '@/types';
import { ExtensionAPI } from '@/utils/extension-api';
import { sanitizeCrawlingConfigUpdateState } from '@/utils/storage-validation';
import { useSettings } from './hooks/useSettings';
import { BasicSettings } from './components/BasicSettings';
import { AIModelSettings } from './components/AIModelSettings';
import { AdvancedSettings } from './components/AdvancedSettings';
import { ConfigSettings } from './components/ConfigSettings';
import { useTheme } from '@/hooks/useTheme';
import { useConfirm } from '@/hooks/useConfirm';
import { BrandIcon, DownloadIcon, GlobeIcon, SettingsIcon, UploadIcon } from '@/components/Icons';

type Tab = 'extension' | 'crawling';

function getInitialOptionsRoute(): { tab: Tab; domain: string | null; action: 'sync' | null } {
  if (typeof window === 'undefined') {
    return { tab: 'extension', domain: null, action: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get('tab');
  const rawDomain = params.get('domain')?.trim() || null;
  const rawAction = params.get('action')?.trim() === 'sync' ? 'sync' : null;
  if (rawTab === 'crawling' || ((rawDomain || rawAction === 'sync') && rawTab !== 'extension')) {
    return { tab: 'crawling', domain: rawDomain, action: rawAction };
  }
  return { tab: 'extension', domain: rawDomain, action: rawAction };
}

const Options: React.FC = () => {
  const { t } = useTranslation();
  const {
    settings,
    saving,
    editingLocked,
    saveRules,
    saveError,
    retrySave,
    loading,
    loadError,
    hasExternalConflict,
    retryLoad,
    reloadLatestSettings,
    handleSettingsChange,
    handleExport,
    handleImport,
    toast,
    ToastContainer,
  } = useSettings();
  const initialRoute = useMemo(() => getInitialOptionsRoute(), []);
  const [activeTab, setActiveTab] = useState<Tab>(initialRoute.tab);
  const [visitedRules, setVisitedRules] = useState(initialRoute.tab === 'crawling');
  const [configUpdateState, setConfigUpdateState] = useState<CrawlingConfigUpdateState | null>(
    null,
  );
  const { setTheme } = useTheme();
  const { confirm, ConfirmHost } = useConfirm();

  useEffect(() => {
    let cancelled = false;
    if (typeof ExtensionAPI.getCrawlingConfigUpdateState === 'function') {
      void ExtensionAPI.getCrawlingConfigUpdateState()
        .then((state) => {
          if (!cancelled && state) {
            setConfigUpdateState(state);
          }
        })
        .catch(() => undefined);
    }

    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return () => {
        cancelled = true;
      };
    }

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !changes[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY]) {
        return;
      }
      // The initial read can resolve after a more recent storage event.
      cancelled = true;
      setConfigUpdateState(
        sanitizeCrawlingConfigUpdateState(
          changes[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY].newValue,
        ),
      );
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  if (!settings) {
    return (
      <>
        <ToastContainer />
        <div
          className="container mx-auto p-8 max-w-5xl"
          style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
        >
          {loadError ? (
            <div role="alert" className="theme-card p-6">
              <p className="mb-4 text-sm" style={{ color: 'var(--accent-danger)' }}>
                {loadError}
              </p>
              <button
                type="button"
                className="px-4 py-2 rounded-lg text-sm theme-button-secondary"
                disabled={loading}
                onClick={() => void retryLoad()}
              >
                {t('options.retryLoadSettings')}
              </button>
            </div>
          ) : (
            t('common.loading')
          )}
        </div>
      </>
    );
  }

  const pendingConfigChanges = configUpdateState?.hasUpdate
    ? configUpdateState.summary.totalChanges
    : 0;
  const tabs: { id: Tab; label: string; icon: React.ReactNode; badgeCount?: number }[] = [
    { id: 'extension', label: t('options.extensionSettings'), icon: <SettingsIcon size={15} /> },
    {
      id: 'crawling',
      label: t('options.crawlingConfigs.title'),
      icon: <GlobeIcon size={15} />,
      badgeCount: pendingConfigChanges,
    },
  ];

  return (
    <>
      <ToastContainer />
      <div
        className="container mx-auto px-6 py-8 max-w-5xl min-h-screen"
        style={{ backgroundColor: 'var(--bg-secondary)' }}
      >
        <header
          className="flex flex-wrap justify-between items-center gap-4 pb-5 mb-6 border-b"
          style={{ borderColor: 'var(--border-primary)' }}
        >
          <div className="flex items-center gap-3">
            <BrandIcon size={40} />
            <div>
              <h1
                className="text-2xl font-bold tracking-tight font-serif-editorial"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('options.title')}
              </h1>
            </div>
          </div>

          <div
            role="tablist"
            className="inline-flex p-1 rounded-lg gap-1"
            style={{
              backgroundColor: 'var(--bg-tertiary)',
              border: '1px solid var(--border-primary)',
            }}
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'crawling') setVisitedRules(true);
                  const url = new URL(window.location.href);
                  url.searchParams.set('tab', tab.id);
                  window.history.replaceState(null, '', url.toString());
                }}
                className="py-1.5 px-3.5 rounded-md font-medium text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] transition-all inline-flex items-center gap-2"
                style={{
                  backgroundColor: activeTab === tab.id ? 'var(--bg-card)' : 'transparent',
                  color: activeTab === tab.id ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                  boxShadow: activeTab === tab.id ? 'var(--shadow-sm)' : 'none',
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {typeof tab.badgeCount === 'number' && tab.badgeCount > 0 && (
                  <span
                    className="px-1.5 py-0.5 text-[10px] font-bold leading-none rounded-full text-white tabular-nums"
                    style={{ backgroundColor: CRAWLING_CONFIG_UPDATE.BADGE_COLOR }}
                  >
                    {tab.badgeCount > CRAWLING_CONFIG_UPDATE.MAX_BADGE_COUNT
                      ? `${CRAWLING_CONFIG_UPDATE.MAX_BADGE_COUNT}+`
                      : tab.badgeCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </header>

        {hasExternalConflict && (
          <div
            role="alert"
            className="mb-5 p-4 rounded-xl text-sm font-medium flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--accent-warning-soft)',
              color: 'var(--accent-warning)',
              border: '1px solid rgba(217, 119, 6, 0.3)',
            }}
          >
            <span>{t('options.settingsConflict')}</span>
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => void reloadLatestSettings()}
              className="theme-button-secondary px-3 py-1.5 text-xs shrink-0"
            >
              {t('common.reloadPage')}
            </button>
          </div>
        )}

        {saveError && (
          <div role="alert" className="mb-5 flex items-center justify-between gap-3 theme-card p-4">
            <span style={{ color: 'var(--accent-danger)' }}>{saveError}</span>
            <button
              type="button"
              className="theme-button-secondary"
              disabled={saving}
              onClick={retrySave}
            >
              {t('options.retrySave')}
            </button>
          </div>
        )}
        <main className="animate-fade-in">
          {activeTab === 'extension' && (
            <fieldset disabled={editingLocked} className="space-y-6">
              <section className="theme-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2
                    className="text-lg font-bold font-serif-editorial"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {t('options.extensionSettings')}
                  </h2>
                  <div className="flex gap-2.5">
                    <label className="theme-button-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer focus-within:ring-2 focus-within:ring-[var(--border-focus)]">
                      <DownloadIcon size={14} />
                      <span>{t('common.import')}</span>
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleImport}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleExport}
                      className="theme-button-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                    >
                      <UploadIcon size={14} />
                      <span>{t('common.export')}</span>
                    </button>
                  </div>
                </div>
              </section>
              <BasicSettings
                settings={settings}
                onSettingsChange={handleSettingsChange}
                onThemeChange={setTheme}
              />
              <AIModelSettings
                settings={settings}
                onSettingsChange={handleSettingsChange}
                toast={toast}
              />
              <AdvancedSettings settings={settings} onSettingsChange={handleSettingsChange} />
            </fieldset>
          )}

          {visitedRules && (
            <div hidden={activeTab !== 'crawling'}>
              <ConfigSettings
                settings={settings}
                onSettingsChange={handleSettingsChange}
                onSaveRules={saveRules}
                showToast={toast.showToast}
                confirm={confirm}
                initialDomain={initialRoute.domain}
                initialAction={initialRoute.action}
                updateState={configUpdateState}
                onUpdateStateChange={setConfigUpdateState}
              />
            </div>
          )}
        </main>

        {saving && (
          <div
            className="fixed bottom-5 right-5 px-4 py-2 rounded-full text-xs font-medium shadow-lg z-50 flex items-center gap-2"
            style={{
              backgroundColor: 'var(--accent-ink)',
              color: '#ffffff',
            }}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{t('options.saving')}</span>
          </div>
        )}
      </div>
      <ConfirmHost />
    </>
  );
};

export default Options;

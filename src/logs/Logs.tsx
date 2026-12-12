import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/useTheme';
import { useConfirm } from '@/hooks/useConfirm';
import { Logger, LogLevel } from '@/utils/logger';
import { changeLanguage } from '@/utils/i18n';
import { downloadTextFile } from '@/utils/download';
import { ExtensionAPI } from '@/utils/extension-api';
import { LOG_LEVEL_LABELS, LOG_LEVELS } from '@/config/constants';

import { useLogs } from './hooks/useLogs';
import { LogsHeader } from './components/LogsHeader';
import { AiLogItem } from './components/AiLogItem';
import { SystemLogItem } from './components/SystemLogItem';

import '@/styles/global.css';
import './logs.css';

type Tab = 'ai' | 'system';

export default function Logs() {
  const { t } = useTranslation();
  useTheme(); // Applies theme automatically
  const { confirm, ConfirmHost } = useConfirm();

  const {
    loading,
    hasLoaded,
    loadFailed,
    writing,
    aiLogs,
    systemLogs,
    systemStats,
    searchQuery,
    setSearchQuery,
    levelFilter,
    setLevelFilter,
    loadLogs,
    clearAllLogs,
    deleteLog,
  } = useLogs();

  const [activeTab, setActiveTab] = useState<Tab>('ai');
  const [operationError, setOperationError] = useState<
    'errors.storageWriteError' | 'logs.exportFailed' | null
  >(null);
  const visibleLogs = activeTab === 'ai' ? aiLogs : systemLogs;

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await ExtensionAPI.getSettings();
        if (settings?.language) {
          await changeLanguage(settings.language);
        }
      } catch (error) {
        Logger.error('[Logs] Failed to load settings', { error });
      }
    };

    void loadSettings();
  }, []);

  const handleClearAll = async () => {
    const confirmed = await confirm({
      message: t('logs.confirmClearLogs'),
      destructive: true,
    });
    if (!confirmed) return;
    setOperationError(null);
    try {
      await clearAllLogs();
    } catch {
      // The hook retains the loaded rows and records the sanitized diagnostic.
      setOperationError('errors.storageWriteError');
    }
  };

  const handleExport = () => {
    try {
      const data = JSON.stringify(visibleLogs, null, 2);
      downloadTextFile(data, `${activeTab}-logs-${Date.now()}.json`, 'application/json');
      setOperationError(null);
    } catch (error) {
      Logger.error('[Logs] Failed to export', { error });
      setOperationError('logs.exportFailed');
    }
  };

  const handleRefresh = () => {
    setOperationError(null);
    void loadLogs();
  };

  const handleDeleteLog = async (key: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = await confirm({
      message: t('logs.confirmDeleteLog'),
      destructive: true,
    });
    if (!confirmed) return;
    setOperationError(null);
    try {
      await deleteLog(key, activeTab);
    } catch {
      setOperationError('errors.storageWriteError');
    }
  };

  return (
    <div className="logs-container">
      <header className="logs-header-section">
        <div role="tablist" className="logs-tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ai'}
            className={`tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
            onClick={() => setActiveTab('ai')}
          >
            {t('logs.filterAI')}
            {hasLoaded && ` (${aiLogs.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'system'}
            className={`tab-btn ${activeTab === 'system' ? 'active' : ''}`}
            onClick={() => setActiveTab('system')}
          >
            {t('logs.filterSystem')}
            {hasLoaded && ` (${systemLogs.length})`}
          </button>
        </div>

        <LogsHeader
          onRefresh={handleRefresh}
          writing={writing}
          hasLoaded={hasLoaded}
          canExport={visibleLogs.length > 0}
          onExport={handleExport}
          onClearAll={handleClearAll}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      </header>

      {activeTab === 'system' && (
        <div className="logs-filters">
          <label className="level-filter-label">
            <span>{t('logs.level')}</span>
            <select
              name="levelFilter"
              aria-label={t('logs.level')}
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | LogLevel)}
              className="select-input"
            >
              <option value="all">{t('logs.levelAll')}</option>
              {LOG_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(LOG_LEVEL_LABELS[level])}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {activeTab === 'system' && hasLoaded && (
        <div className="logs-stats-bar">
          <span>{t('logs.totalCount', { count: systemStats.total })}</span>
          <span>{t('logs.errorCount', { count: systemStats.errors })}</span>
          <span>{t('logs.debugCount', { count: systemStats.debugs })}</span>
          <span>{t('logs.infoCount', { count: systemStats.infos })}</span>
          <span>{t('logs.warningCount', { count: systemStats.warns })}</span>
        </div>
      )}

      {loadFailed && !loading && (
        <div role="alert" className="logs-notice">
          <span>{hasLoaded ? t('logs.refreshFailed') : t('logs.loadFailed')}</span>
          <button
            type="button"
            className="theme-button-secondary log-btn"
            disabled={writing}
            onClick={handleRefresh}
          >
            {t('logs.retry')}
          </button>
        </div>
      )}
      {operationError && (
        <div role="alert" className="logs-notice">
          {t(operationError)}
        </div>
      )}

      {loading && (
        <div role="status" className="logs-notice">
          {t('logs.loading')}
        </div>
      )}
      <main className="log-list" aria-busy={loading}>
        {!hasLoaded ? null : visibleLogs.length === 0 ? (
          <div className="empty-state">{t('logs.empty')}</div>
        ) : activeTab === 'ai' ? (
          aiLogs.map((log) => <AiLogItem key={log.key} log={log} onDelete={handleDeleteLog} />)
        ) : (
          systemLogs.map((log) => (
            <SystemLogItem key={log.key} log={log} onDelete={handleDeleteLog} />
          ))
        )}
      </main>

      <ConfirmHost />
    </div>
  );
}

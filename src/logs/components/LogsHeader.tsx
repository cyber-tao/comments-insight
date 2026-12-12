import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshIcon, TrashIcon, UploadIcon } from '@/components/Icons';

interface LogsHeaderProps {
  writing: boolean;
  hasLoaded: boolean;
  canExport: boolean;
  onRefresh: () => void;
  onExport: () => void;
  onClearAll: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
}

export const LogsHeader: React.FC<LogsHeaderProps> = ({
  writing,
  hasLoaded,
  canExport,
  onRefresh,
  onExport,
  onClearAll,
  searchQuery,
  onSearchChange,
}) => {
  const { t } = useTranslation();

  return (
    <div className="logs-header-container">
      <div className="logs-controls">
        <div className="logs-search">
          <input
            type="search"
            className="search-input"
            placeholder={t('logs.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={t('logs.searchAria')}
          />
        </div>
        <button
          type="button"
          className="theme-button-secondary log-btn"
          disabled={writing}
          onClick={onRefresh}
        >
          <RefreshIcon size={14} />
          <span>{t('logs.refresh')}</span>
        </button>
        <button
          type="button"
          className="theme-button-primary log-btn"
          disabled={writing || !canExport}
          onClick={onExport}
        >
          <UploadIcon size={14} />
          <span>{t('logs.export')}</span>
        </button>
        <button
          type="button"
          className="theme-button-danger log-btn"
          disabled={writing || !hasLoaded}
          onClick={onClearAll}
        >
          <TrashIcon size={14} />
          <span>{t('logs.clearAll')}</span>
        </button>
      </div>
    </div>
  );
};

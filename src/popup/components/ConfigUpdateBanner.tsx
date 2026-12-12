import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshIcon, XIcon } from '@/components/Icons';

interface ConfigUpdateBannerProps {
  totalChanges: number;
  onReview: () => void;
  onDismiss: () => void;
}

export const ConfigUpdateBanner: React.FC<ConfigUpdateBannerProps> = ({
  totalChanges,
  onReview,
  onDismiss,
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="status"
      className="mx-3 mt-3 px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs"
      style={{
        backgroundColor: 'var(--accent-warning-soft)',
        borderColor: 'rgba(217, 119, 6, 0.35)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <RefreshIcon size={14} style={{ color: 'var(--accent-warning)' }} className="shrink-0" />
        <span className="font-medium leading-snug">
          {t('popup.configUpdateAvailable', { count: totalChanges })}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onReview}
          className="px-2.5 py-1 rounded-md text-xs font-medium text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--accent-primary-fill)' }}
        >
          {t('popup.reviewConfigUpdates')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-md transition-colors hover:bg-black/5"
          style={{ color: 'var(--text-muted)' }}
          aria-label={t('popup.dismissConfigUpdate')}
          title={t('popup.dismissConfigUpdate')}
        >
          <XIcon size={13} />
        </button>
      </div>
    </div>
  );
};

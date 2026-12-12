import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Settings, SettingsPatch, CrawlingConfig, CrawlingConfigUpdateState } from '../../types';
import { useTranslation } from 'react-i18next';
import { CrawlingConfigEditor } from './CrawlingConfigEditor';
import { CRAWLING_CONFIG_UPDATE } from '@/config/constants';
import {
  crawlingConfigsFingerprint,
  hasCrawlingConfigContentChanged,
  resolveCrawlingConfigLastUpdated,
} from '@/utils/crawling-config';
import { mergeCrawlingConfig } from '@/utils/crawling-config-sync';
import { crawlingConfigSchema } from '@/utils/storage-validation';
import { Logger } from '../../utils/logger';
import { downloadTextFile } from '@/utils/download';
import { ExtensionAPI } from '@/utils/extension-api';
import { findMatchingDomain } from '@/utils/domain-match';
import { DownloadIcon, RefreshIcon, UploadIcon } from '@/components/Icons';
import { ConfigList } from './ConfigList';
import { ConfigImportDialog } from './ConfigImportDialog';
import type { ConflictItem } from '../types/configImport';
import { ConfigSyncDialog } from './ConfigSyncDialog';
import { useConfigImport } from '../hooks/useConfigImport';
import type { ConfirmFunction } from '@/hooks/useConfirm';

interface Props {
  settings: Settings;
  onSettingsChange: (newSettings: SettingsPatch) => void;
  onSaveRules: (configs: CrawlingConfig[], expectedFingerprint: string) => Promise<boolean>;
  showToast: (message: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  confirm: ConfirmFunction;
  initialDomain?: string | null;
  initialAction?: 'sync' | null;
  updateState?: CrawlingConfigUpdateState | null;
  onUpdateStateChange?: (state: CrawlingConfigUpdateState) => void;
}

type ExportableCrawlingConfig = Omit<CrawlingConfig, 'fieldValidation'>;

const DEFAULT_EMPTY_CONFIG: CrawlingConfig = {
  id: '',
  domain: 'new-site.com',
  lastUpdated: Date.now(),
  container: { selector: '', type: 'css' },
  item: { selector: '', type: 'css' },
  fields: [
    { name: 'username', rule: { selector: '', type: 'css' } },
    { name: 'content', rule: { selector: '', type: 'css' } },
    { name: 'timestamp', rule: { selector: '', type: 'css' } },
    { name: 'likes', rule: { selector: '', type: 'css' } },
  ],
};

const toExportableCrawlingConfig = ({
  fieldValidation: _fieldValidation,
  ...config
}: CrawlingConfig): ExportableCrawlingConfig => config;

export const ConfigSettings: React.FC<Props> = ({
  settings,
  onSettingsChange,
  onSaveRules,
  showToast,
  confirm,
  initialDomain,
  initialAction,
  updateState,
  onUpdateStateChange,
}) => {
  const { t, i18n } = useTranslation();
  const [original, setOriginal] = useState<CrawlingConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tempConfig, setTempConfig] = useState<CrawlingConfig | null>(null);
  const appliedInitialDomainRef = useRef<string | null>(null);
  const appliedInitialActionRef = useRef(false);
  const unmountedRef = useRef(false);
  const previewRequestRef = useRef(0);
  const [exportSelection, setExportSelection] = useState<Record<string, boolean>>({});
  const [exportError, setExportError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);

  // Safely access configs (it might be undefined if loaded from old initialized storage)
  const configs = useMemo(() => settings.crawlingConfigs || [], [settings.crawlingConfigs]);

  const {
    importOpen,
    importError,
    importFileName,
    importAdditions,
    importConflicts,
    isRemoteSync,
    handleImportFile,
    closeImport,
    setChoice,
    setAllChoices,
    processConfigs,
    preview,
    refreshPreview,
  } = useConfigImport(configs, settings.disabledDefaultConfigDomains);

  const fingerprint = useMemo(() => crawlingConfigsFingerprint(configs), [configs]);
  const stalePreview = !!preview && preview.fingerprint !== fingerprint;
  const latestRule = original && configs.find((config) => config.id === original.id);
  const staleDraft =
    !!original &&
    (!latestRule ||
      latestRule.domain !== original.domain ||
      hasCrawlingConfigContentChanged(original, latestRule));
  const currentInterval =
    settings.crawlingConfigUpdateCheckIntervalHours ??
    CRAWLING_CONFIG_UPDATE.DEFAULT_INTERVAL_HOURS;
  const intervals = new Set<number>(CRAWLING_CONFIG_UPDATE.INTERVAL_OPTIONS_HOURS);
  intervals.add(currentInterval);
  const saveConfigs = async (next: CrawlingConfig[], expected: string) => {
    setSaving(true);
    setSaveError(null);
    try {
      const success = await onSaveRules(next, expected);
      if (!success) setSaveError(t('options.savedError'));
      return success;
    } catch (error) {
      Logger.error('[ConfigSettings] Failed to persist rules', { error });
      setSaveError(t('options.savedError'));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const closeEditor = () => {
    setTempConfig(null);
    setOriginal(null);
    setSaveError(null);
  };

  useEffect(() => {
    setExportSelection((prev) => {
      const next: Record<string, boolean> = {};
      for (const config of configs) {
        next[config.id] = prev[config.id] ?? true;
      }
      return next;
    });
  }, [configs]);

  const handleAdd = () => {
    previewRequestRef.current++;
    const newConfig = {
      ...DEFAULT_EMPTY_CONFIG,
      id: `manual_${Date.now()}`,
      lastUpdated: Date.now(),
    };
    setTempConfig(newConfig);
    setOriginal(null);
    setSaveError(null);
  };

  const handleEdit = (config: CrawlingConfig) => {
    previewRequestRef.current++;
    setTempConfig({ ...config });
    setOriginal(config);
    setSaveError(null);
  };

  useEffect(() => {
    const normalizedTarget = initialDomain?.trim().toLowerCase();
    if (!normalizedTarget || appliedInitialDomainRef.current === normalizedTarget) {
      return;
    }

    const domainMatch = findMatchingDomain(normalizedTarget, configs);
    if (!domainMatch) {
      return;
    }

    appliedInitialDomainRef.current = normalizedTarget;
    handleEdit(domainMatch);

    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const url = new URL(window.location.href);
      if (url.searchParams.has('domain')) {
        url.searchParams.delete('domain');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  }, [configs, initialDomain]);

  const handleDelete = async (id: string) => {
    const confirmed = await confirm({
      message: t('options.crawlingConfigs.confirmDelete'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (confirmed) {
      if (
        await saveConfigs(
          configs.filter((c) => c.id !== id),
          fingerprint,
        )
      ) {
        showToast(t('options.savedSuccess'), 'success');
      }
    }
  };

  const handleExportSelected = () => {
    const selectedConfigs = configs.filter((config) => exportSelection[config.id]);
    if (selectedConfigs.length === 0) {
      setExportError(t('options.crawlingConfigs.exportSelectAtLeastOne'));
      return;
    }
    setExportError(null);
    const exportConfigs = selectedConfigs.map(toExportableCrawlingConfig);
    const json = JSON.stringify(exportConfigs, null, 2);
    downloadTextFile(
      json,
      `comments-insight-crawling-configs-${Date.now()}.json`,
      'application/json',
    );
  };

  const dismissUpdate = async (expectedRemoteFingerprint?: string, dismissRemaining = false) => {
    try {
      const state = await ExtensionAPI.dismissCrawlingConfigUpdate({
        ...(dismissRemaining ? { dismissRemaining: true } : {}),
        ...(expectedRemoteFingerprint ? { expectedRemoteFingerprint } : {}),
      });
      if (state) onUpdateStateChange?.(state);
    } catch (error) {
      Logger.warn('[ConfigSettings] Failed to dismiss rule update', { error });
      showToast(t('options.crawlingConfigs.syncError'), 'warning');
    }
  };

  const handleApplyImport = async (conflicts: ConflictItem[]) => {
    if (!preview || stalePreview || saving) return;
    const replacements = new Map<string, CrawlingConfig>();
    for (const conflict of conflicts) {
      const merged = mergeCrawlingConfig(conflict);
      if (!merged) {
        setSaveError(t('options.crawlingConfigs.invalidMerge'));
        return;
      }
      if (hasCrawlingConfigContentChanged(conflict.existing, merged)) {
        replacements.set(merged.domain, merged);
      }
    }
    const next = [
      ...configs.map((config) => replacements.get(config.domain) ?? config),
      ...importAdditions,
    ];
    if (!(await saveConfigs(next, preview.fingerprint))) return;
    closeImport();
    if (preview.origin === 'editor') closeEditor();
    if (isRemoteSync) {
      showToast(
        t('options.crawlingConfigs.syncSuccessWithCount', {
          added: importAdditions.length,
          updated: replacements.size,
        }),
        'success',
      );
      if (preview.remoteFingerprint) await dismissUpdate(preview.remoteFingerprint, true);
    } else {
      showToast(t('options.savedSuccess'), 'success');
    }
  };

  const openRemoteConfigsPreview = useCallback(
    async (cached?: CrawlingConfigUpdateState | null) => {
      const request = ++previewRequestRef.current;
      setSyncing(true);
      setSaveError(null);
      try {
        const state = cached?.remoteConfigs?.length
          ? cached
          : await ExtensionAPI.checkCrawlingConfigUpdates(true);
        if (unmountedRef.current || request !== previewRequestRef.current) return;
        if (!state || (!cached?.remoteConfigs?.length && state.lastError) || !state.remoteConfigs) {
          showToast(t('options.crawlingConfigs.syncError'), 'error');
          return;
        }
        onUpdateStateChange?.(state);
        const result = processConfigs(state.remoteConfigs, 'remote', state.remoteFingerprint);
        if (result && !result.additions && !result.conflicts) {
          showToast(t('options.crawlingConfigs.syncNoChanges'), 'info');
        }
      } catch (error) {
        if (unmountedRef.current || request !== previewRequestRef.current) return;
        Logger.error('[ConfigSettings] Failed to check remote rules', { error });
        showToast(t('options.crawlingConfigs.syncError'), 'error');
      } finally {
        if (!unmountedRef.current) setSyncing(false);
      }
    },
    [processConfigs, showToast, t, onUpdateStateChange],
  );

  const handleSyncRemoteConfirm = async () => {
    setSyncDialogOpen(false);
    await openRemoteConfigsPreview();
  };

  const initialPreviewRef = useRef(openRemoteConfigsPreview);
  initialPreviewRef.current = openRemoteConfigsPreview;

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (initialAction !== 'sync' || appliedInitialActionRef.current) return;
    appliedInitialActionRef.current = true;
    const request = ++previewRequestRef.current;
    const url = new URL(window.location.href);
    url.searchParams.delete('action');
    window.history.replaceState(null, '', url.toString());
    void (async () => {
      let cached = updateState;
      if (!cached?.remoteConfigs?.length) {
        try {
          cached = await ExtensionAPI.getCrawlingConfigUpdateState();
        } catch (error) {
          Logger.warn('[ConfigSettings] Failed to load cached rules', { error });
        }
      }
      if (!unmountedRef.current && request === previewRequestRef.current)
        await initialPreviewRef.current(cached);
    })();
  }, [initialAction, updateState]);

  const handleSave = async () => {
    if (tempConfig) {
      const filterConfiguredFields = (fields: CrawlingConfig['fields']) =>
        fields.filter((field) => field.rule.selector.trim().length > 0);
      const cleanedFields = filterConfiguredFields(tempConfig.fields);
      const result = crawlingConfigSchema.safeParse({
        ...tempConfig,
        domain: tempConfig.domain.trim().toLowerCase(),
        fields: cleanedFields,
        loadMoreBtn: tempConfig.loadMoreBtn?.selector.trim() ? tempConfig.loadMoreBtn : undefined,
        videoTime: tempConfig.videoTime?.selector.trim() ? tempConfig.videoTime : undefined,
        postContent: tempConfig.postContent?.selector.trim() ? tempConfig.postContent : undefined,
        postTime: tempConfig.postTime?.selector.trim() ? tempConfig.postTime : undefined,
        ...(tempConfig.replies
          ? {
              replies: {
                ...tempConfig.replies,
                fields: filterConfiguredFields(tempConfig.replies.fields),
                expandBtn: tempConfig.replies.expandBtn?.selector.trim()
                  ? tempConfig.replies.expandBtn
                  : undefined,
              },
            }
          : {}),
      });
      if (!result.success) {
        showToast(t('options.crawlingConfigs.invalidDraft'), 'error');
        return;
      }
      const draft = result.data;
      if (
        configs.some(
          (config) => config.id !== draft.id && config.domain.trim().toLowerCase() === draft.domain,
        )
      ) {
        setSaveError(t('options.crawlingConfigs.duplicateDomain'));
        return;
      }
      if (staleDraft) {
        setSaveError(null);
        processConfigs([draft], 'editor');
        return;
      }
      const exists = latestRule;
      const savedConfig = exists
        ? {
            ...draft,
            lastUpdated: resolveCrawlingConfigLastUpdated({
              previous: exists,
              next: draft,
            }),
          }
        : {
            ...draft,
            lastUpdated: Date.now(),
          };
      let newConfigs;
      if (exists) {
        newConfigs = configs.map((c) => (c.id === tempConfig.id ? savedConfig : c));
      } else {
        newConfigs = [...configs, savedConfig];
      }
      if (await saveConfigs(newConfigs, fingerprint)) {
        closeEditor();
        showToast(t('options.savedSuccess'), 'success');
      }
    }
  };

  const importDialog = (
    <ConfigImportDialog
      isOpen={importOpen}
      isRemoteSync={isRemoteSync}
      importFileName={importFileName}
      importError={importError}
      saveError={stalePreview ? t('options.crawlingConfigs.ruleConflict') : saveError}
      saving={saving}
      onCompareLatest={
        stalePreview
          ? () => {
              setSaveError(null);
              refreshPreview();
            }
          : undefined
      }
      importAdditions={importAdditions}
      importConflicts={importConflicts}
      onClose={() => {
        setSaveError(null);
        closeImport();
      }}
      onApply={handleApplyImport}
      onConflictChange={setChoice}
      onAllConflictsChange={setAllChoices}
    />
  );
  if (tempConfig) {
    return (
      <>
        <fieldset disabled={saving}>
          {(saveError || staleDraft) && (
            <p role="alert" className="mb-4 text-sm" style={{ color: 'var(--accent-danger)' }}>
              {staleDraft ? t('options.crawlingConfigs.ruleConflict') : saveError}
            </p>
          )}
          <CrawlingConfigEditor
            config={tempConfig}
            onChange={(next) => {
              setSaveError(null);
              setTempConfig({ ...next, fieldValidation: undefined });
            }}
            onCancel={closeEditor}
            onSave={handleSave}
            compareLatest={staleDraft}
          />
        </fieldset>
        {importDialog}
      </>
    );
  }

  return (
    <div className="theme-card p-6">
      <fieldset disabled={saving}>
        {!importOpen && saveError && (
          <p role="alert" className="mb-4 text-sm" style={{ color: 'var(--accent-danger)' }}>
            {saveError}
          </p>
        )}
        <div className="flex flex-wrap justify-between items-start gap-4 mb-5">
          <div>
            <h2
              className="text-lg font-bold font-serif-editorial"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('options.crawlingConfigs.title')}
            </h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              {t('options.crawlingConfigs.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSyncDialogOpen(true)}
              disabled={syncing}
              className="theme-button-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshIcon size={14} className={syncing ? 'animate-spin' : ''} />
              <span>
                {syncing
                  ? t('options.crawlingConfigs.syncing')
                  : t('options.crawlingConfigs.syncRemote')}
              </span>
            </button>
            <label className="theme-button-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer focus-within:ring-2 focus-within:ring-[var(--border-focus)]">
              <DownloadIcon size={14} />
              <span>{t('options.crawlingConfigs.importConfig')}</span>
              <input
                type="file"
                accept=".json"
                onChange={(event) => {
                  previewRequestRef.current++;
                  handleImportFile(event);
                }}
                className="sr-only"
              />
            </label>
            <button
              onClick={handleExportSelected}
              className="theme-button-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <UploadIcon size={14} />
              <span>{t('options.crawlingConfigs.exportConfig')}</span>
            </button>
            <button onClick={handleAdd} className="theme-button-primary px-3.5 py-2 text-xs">
              {t('options.crawlingConfigs.newConfig')}
            </button>
          </div>
        </div>
        {exportError && (
          <div className="mb-4 text-sm" style={{ color: 'var(--accent-danger)' }}>
            {exportError}
          </div>
        )}

        <div
          className="mb-5 p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderColor: 'var(--border-primary)',
          }}
        >
          <div className="flex flex-wrap items-center gap-4">
            <label
              className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <input
                type="checkbox"
                checked={
                  settings.autoCheckCrawlingConfigUpdates ?? CRAWLING_CONFIG_UPDATE.DEFAULT_ENABLED
                }
                onChange={(e) =>
                  onSettingsChange({ autoCheckCrawlingConfigUpdates: e.target.checked })
                }
                className="h-4 w-4 rounded"
                style={{ borderColor: 'var(--border-primary)' }}
              />
              <span>{t('options.crawlingConfigs.autoCheckUpdates')}</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>
                {t('options.crawlingConfigs.autoCheckInterval')}
              </span>
              <select
                aria-label={t('options.crawlingConfigs.autoCheckInterval')}
                value={
                  settings.crawlingConfigUpdateCheckIntervalHours ??
                  CRAWLING_CONFIG_UPDATE.DEFAULT_INTERVAL_HOURS
                }
                disabled={!(settings.autoCheckCrawlingConfigUpdates ?? true)}
                onChange={(e) =>
                  onSettingsChange({
                    crawlingConfigUpdateCheckIntervalHours: Number(e.target.value),
                  })
                }
                className="theme-input text-xs py-1 px-2 disabled:opacity-50"
              >
                {[...intervals]
                  .sort((a, b) => a - b)
                  .map((hours) => (
                    <option key={hours} value={hours}>
                      {hours === 12
                        ? t('options.crawlingConfigs.interval12Hours')
                        : hours === 24
                          ? t('options.crawlingConfigs.interval24Hours')
                          : hours === 168
                            ? t('options.crawlingConfigs.interval7Days')
                            : t('options.crawlingConfigs.intervalHours', { hours })}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {updateState?.lastCheckedAt
                ? t('options.crawlingConfigs.lastChecked', {
                    time: new Date(updateState.lastCheckedAt).toLocaleString(
                      i18n?.resolvedLanguage,
                    ),
                  })
                : t('options.crawlingConfigs.neverChecked')}
            </span>
            <button
              type="button"
              onClick={() => void openRemoteConfigsPreview()}
              disabled={syncing}
              className="theme-button-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshIcon size={13} className={syncing ? 'animate-spin' : ''} />
              <span>
                {syncing
                  ? t('options.crawlingConfigs.checking')
                  : t('options.crawlingConfigs.checkNow')}
              </span>
            </button>
          </div>
        </div>

        {updateState?.hasUpdate && updateState.summary.totalChanges > 0 && (
          <div
            role="status"
            className="mb-5 p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--accent-warning-soft)',
              borderColor: 'rgba(217, 119, 6, 0.35)',
            }}
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {t('options.crawlingConfigs.updateAvailableTitle', {
                  count: updateState.summary.totalChanges,
                })}
              </div>
              <div
                className="text-xs mt-1 font-mono-code break-all"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('options.crawlingConfigs.updateAvailableDomains', {
                  domains: [
                    ...updateState.summary.addedDomains,
                    ...updateState.summary.updatedDomains,
                  ].join(', '),
                })}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void dismissUpdate(updateState.remoteFingerprint)}
                className="theme-button-secondary px-3 py-1.5 text-xs"
              >
                {t('options.crawlingConfigs.dismissUpdate')}
              </button>
              <button
                type="button"
                onClick={() => void openRemoteConfigsPreview(updateState)}
                disabled={syncing}
                className="theme-button-primary px-3.5 py-1.5 text-xs disabled:opacity-50"
              >
                {t('options.crawlingConfigs.reviewAndUpdate')}
              </button>
            </div>
          </div>
        )}

        <ConfigList
          configs={configs}
          exportSelection={exportSelection}
          onSelectionChange={(id, selected) =>
            setExportSelection((prev) => ({ ...prev, [id]: selected }))
          }
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      </fieldset>
      {importDialog}

      <ConfigSyncDialog
        isOpen={syncDialogOpen}
        onClose={() => setSyncDialogOpen(false)}
        onConfirm={handleSyncRemoteConfirm}
      />
    </div>
  );
};

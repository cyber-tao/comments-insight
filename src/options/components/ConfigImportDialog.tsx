import React from 'react';
import { useTranslation } from 'react-i18next';
import type { CrawlingConfig, SelectorRule } from '../../types';
import { getCrawlingConfigMergeFieldValue } from '@/utils/crawling-config-sync';
import { ModalDialog } from '@/components/ModalDialog';
import type { ConflictItem, MergeChoice, MergeField } from '../types/configImport';

interface ConfigImportDialogProps {
  isOpen: boolean;
  isRemoteSync: boolean;
  importFileName: string;
  importError: string | null;
  saveError: string | null;
  saving: boolean;
  onCompareLatest?: () => void;
  importAdditions: CrawlingConfig[];
  importConflicts: ConflictItem[];
  onClose: () => void;
  onApply: (conflicts: ConflictItem[]) => void;
  onConflictChange: (index: number, field: MergeField, choice: MergeChoice) => void;
  onAllConflictsChange: (choice: MergeChoice) => void;
}

export const ConfigImportDialog: React.FC<ConfigImportDialogProps> = ({
  isOpen,
  isRemoteSync,
  importFileName,
  importError,
  saveError,
  saving,
  onCompareLatest,
  importAdditions,
  importConflicts,
  onClose,
  onApply,
  onConflictChange,
  onAllConflictsChange,
}) => {
  const { t } = useTranslation();
  const titleId = React.useId();

  if (!isOpen) return null;

  const importHasChanges = importAdditions.length > 0 || importConflicts.length > 0;

  const formatRule = (rule: SelectorRule): string => `${rule.type}:${rule.selector}`;

  const formatFieldValue = (config: CrawlingConfig, field: MergeField): string => {
    const value = getCrawlingConfigMergeFieldValue(config, field);
    if (!value) return '';
    if (typeof value === 'string') return value;
    if ('rule' in value) {
      const attribute = value.attribute ? `@${value.attribute}` : '';
      return `${formatRule(value.rule)}${attribute}`;
    }
    return formatRule(value);
  };

  const getFieldLabel = (field: MergeField) => {
    switch (field) {
      case 'siteName':
        return t('options.crawlingConfigs.fieldSiteName');
      case 'container':
        return t('options.crawlingConfigs.fieldContainer');
      case 'item':
        return t('options.crawlingConfigs.fieldItem');
      case 'loadMoreBtn':
        return t('options.crawlingConfigs.fieldLoadMoreBtn');
      case 'fieldUsername':
        return t('options.crawlingConfigs.fieldUsername');
      case 'fieldContent':
        return t('options.crawlingConfigs.fieldContent');
      case 'fieldTimestamp':
        return t('options.crawlingConfigs.fieldTimestamp');
      case 'fieldLikes':
        return t('options.crawlingConfigs.fieldLikes');
      case 'repliesContainer':
        return t('options.crawlingConfigs.fieldRepliesContainer');
      case 'repliesItem':
        return t('options.crawlingConfigs.fieldRepliesItem');
      case 'repliesFieldUsername':
        return t('options.crawlingConfigs.fieldRepliesUsername');
      case 'repliesFieldContent':
        return t('options.crawlingConfigs.fieldRepliesContent');
      case 'repliesFieldTimestamp':
        return t('options.crawlingConfigs.fieldRepliesTimestamp');
      case 'repliesFieldLikes':
        return t('options.crawlingConfigs.fieldRepliesLikes');
      case 'repliesExpandBtn':
        return t('options.crawlingConfigs.fieldRepliesExpandBtn');
      case 'videoTime':
        return t('options.crawlingConfigs.fieldVideoTime');
      case 'postContent':
        return t('options.crawlingConfigs.fieldPostContent');
      case 'postTime':
        return t('options.crawlingConfigs.fieldPostTime');
      default:
        return field;
    }
  };

  return (
    <ModalDialog
      open={true}
      closedBy={saving ? 'none' : 'any'}
      onClose={() => {
        if (!saving) onClose();
      }}
      ariaLabelledBy={titleId}
      className="w-full max-w-5xl overflow-hidden"
    >
      <div className="p-6 max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-4 shrink-0">
          <div>
            <h3
              id={titleId}
              className="text-lg font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              {isRemoteSync
                ? t('options.crawlingConfigs.syncPreviewTitle')
                : t('options.crawlingConfigs.importTitle')}
            </h3>
            {!isRemoteSync && importFileName && (
              <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {importFileName}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="hover:opacity-80 transition-opacity"
            style={{ color: 'var(--text-muted)' }}
            aria-label={t('common.cancel')}
          >
            ×
          </button>
        </div>
        {importError && (
          <div className="text-sm mb-3 shrink-0" style={{ color: 'var(--accent-danger)' }}>
            {importError}
          </div>
        )}
        {!importError && importConflicts.length === 0 && importAdditions.length === 0 && (
          <div className="text-sm mb-4 shrink-0" style={{ color: 'var(--text-muted)' }}>
            {t('options.crawlingConfigs.importEmpty')}
          </div>
        )}
        {!importError && (importConflicts.length > 0 || importAdditions.length > 0) && (
          <fieldset disabled={saving} className="space-y-4 flex-1 overflow-y-auto pr-1">
            {importAdditions.length > 0 && (
              <div className="border rounded p-4" style={{ borderColor: 'var(--border-primary)' }}>
                <div
                  className="text-sm font-semibold mb-2"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('options.crawlingConfigs.importNewConfigs')}
                </div>
                <div className="grid gap-2">
                  {importAdditions.map((config) => (
                    <div
                      key={config.id}
                      className="text-sm"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {config.domain}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {importConflicts.length > 0 && (
              <div
                className="border rounded-lg"
                style={{
                  borderColor: 'var(--accent-warning)',
                  backgroundColor: 'var(--bg-tertiary)',
                }}
              >
                <div
                  className="flex items-center justify-between p-4 border-b rounded-t-lg"
                  style={{
                    borderColor: 'var(--accent-warning)',
                    backgroundColor: 'rgba(251, 191, 36, 0.1)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm font-semibold"
                      style={{ color: 'var(--accent-warning)' }}
                    >
                      {t('options.crawlingConfigs.importConflicts')}
                    </span>
                    <span
                      className="px-2 py-0.5 text-xs font-medium rounded-full"
                      style={{
                        backgroundColor: 'rgba(251, 191, 36, 0.2)',
                        color: 'var(--accent-warning)',
                      }}
                    >
                      {importConflicts.length}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onAllConflictsChange('current')}
                      className="px-3 py-1.5 text-xs font-medium rounded border transition-colors"
                      style={{
                        borderColor: 'var(--border-primary)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {t('options.crawlingConfigs.mergeKeepAllCurrent')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onAllConflictsChange('incoming')}
                      className="px-3 py-1.5 text-xs font-medium rounded border transition-colors"
                      style={{
                        borderColor: 'var(--accent-secondary)',
                        backgroundColor: 'rgba(52, 211, 153, 0.1)',
                        color: 'var(--accent-secondary)',
                      }}
                    >
                      {t('options.crawlingConfigs.mergeUseAllIncoming')}
                    </button>
                  </div>
                </div>
                <div className="p-4 space-y-4">
                  {importConflicts.map((conflict, conflictIndex) => (
                    <div
                      key={conflict.existing.domain}
                      className="border rounded-lg shadow-sm"
                      style={{
                        borderColor: 'var(--border-primary)',
                        backgroundColor: 'var(--bg-card)',
                      }}
                    >
                      <div
                        className="px-4 py-3 border-b rounded-t-lg"
                        style={{
                          backgroundColor: 'var(--bg-tertiary)',
                          borderColor: 'var(--border-primary)',
                        }}
                      >
                        <span
                          className="text-sm font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {conflict.existing.domain}
                        </span>
                        <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                          (
                          {conflict.diffFields.length === 1
                            ? t('options.crawlingConfigs.conflictFieldCount', { count: 1 })
                            : t('options.crawlingConfigs.conflictFieldsCount', {
                                count: conflict.diffFields.length,
                              })}
                          )
                        </span>
                      </div>
                      {conflict.diffFields.length === 0 && (
                        <div className="p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                          {t('options.crawlingConfigs.importNoDifferences')}
                        </div>
                      )}
                      {conflict.diffFields.length > 0 && (
                        <div
                          className="divide-y"
                          style={{ borderColor: 'var(--border-secondary)' }}
                        >
                          {conflict.diffFields.map((field) => (
                            <div
                              key={field}
                              className="p-3"
                              style={{ borderBottom: '1px solid var(--border-secondary)' }}
                            >
                              <div
                                className="text-xs font-medium mb-2"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {getFieldLabel(field)}
                              </div>
                              <div className="grid grid-cols-2 gap-3">
                                <label
                                  className="flex items-start gap-2 p-2 rounded border cursor-pointer transition-colors"
                                  style={{
                                    borderColor:
                                      conflict.choices[field] === 'current'
                                        ? 'var(--accent-primary)'
                                        : 'var(--border-primary)',
                                    backgroundColor:
                                      conflict.choices[field] === 'current'
                                        ? 'rgba(59, 130, 246, 0.1)'
                                        : 'transparent',
                                  }}
                                >
                                  <input
                                    type="radio"
                                    name={`${conflict.existing.domain}-${field}`}
                                    checked={conflict.choices[field] === 'current'}
                                    onChange={() =>
                                      onConflictChange(conflictIndex, field, 'current')
                                    }
                                    className="mt-0.5"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div
                                      className="text-xs font-medium mb-1"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {t('options.crawlingConfigs.mergeKeepCurrent')}
                                    </div>
                                    <div
                                      className="text-xs break-all font-mono px-1.5 py-0.5 rounded"
                                      style={{
                                        backgroundColor: 'var(--bg-tertiary)',
                                        color: 'var(--text-primary)',
                                      }}
                                    >
                                      {formatFieldValue(conflict.existing, field) ||
                                        t('options.crawlingConfigs.valueEmpty')}
                                    </div>
                                  </div>
                                </label>
                                <label
                                  className="flex items-start gap-2 p-2 rounded border cursor-pointer transition-colors"
                                  style={{
                                    borderColor:
                                      conflict.choices[field] === 'incoming'
                                        ? 'var(--accent-secondary)'
                                        : 'var(--border-primary)',
                                    backgroundColor:
                                      conflict.choices[field] === 'incoming'
                                        ? 'rgba(16, 185, 129, 0.1)'
                                        : 'transparent',
                                  }}
                                >
                                  <input
                                    type="radio"
                                    name={`${conflict.existing.domain}-${field}`}
                                    checked={conflict.choices[field] === 'incoming'}
                                    onChange={() =>
                                      onConflictChange(conflictIndex, field, 'incoming')
                                    }
                                    className="mt-0.5"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div
                                      className="text-xs font-medium mb-1"
                                      style={{ color: 'var(--accent-secondary)' }}
                                    >
                                      {t('options.crawlingConfigs.mergeUseIncoming')}
                                    </div>
                                    <div
                                      className="text-xs break-all font-mono px-1.5 py-0.5 rounded"
                                      style={{
                                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                                        color: 'var(--text-primary)',
                                      }}
                                    >
                                      {formatFieldValue(conflict.incoming, field) ||
                                        t('options.crawlingConfigs.valueEmpty')}
                                    </div>
                                  </div>
                                </label>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </fieldset>
        )}
        {saveError && (
          <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--accent-danger)' }}>
            {saveError}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="theme-button-secondary px-4 py-2 text-sm"
          >
            {t('common.cancel')}
          </button>
          {onCompareLatest ? (
            <button
              type="button"
              className="theme-button-primary px-4 py-2 text-sm"
              onClick={onCompareLatest}
            >
              {t('options.crawlingConfigs.compareLatest')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onApply(importConflicts)}
              className="theme-button-primary px-4 py-2 text-sm disabled:opacity-50"
              disabled={saving || !!importError || !importHasChanges}
            >
              {saving ? t('options.saving') : t('options.crawlingConfigs.importApply')}
            </button>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};

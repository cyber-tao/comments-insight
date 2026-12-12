import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CrawlingConfig } from '../../types';
import { ConflictItem, MERGE_FIELDS, MergeChoice, MergeField } from '../types/configImport';
import { crawlingConfigsFingerprint } from '@/utils/crawling-config';
import { isWithinValidationBudget } from '@/utils/validation-budget';
import {
  diffCrawlingConfigs,
  validateAndDedupeCrawlingConfigs,
} from '@/utils/crawling-config-sync';

type PreviewOrigin = 'file' | 'remote' | 'editor';

export const useConfigImport = (
  currentConfigs: CrawlingConfig[],
  disabledDomains: readonly string[] = [],
) => {
  const { t } = useTranslation();
  const [importOpen, setImportOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importAdditions, setImportAdditions] = useState<CrawlingConfig[]>([]);
  const [importConflicts, setImportConflicts] = useState<ConflictItem[]>([]);
  const [preview, setPreview] = useState<{
    origin: PreviewOrigin;
    source: CrawlingConfig[];
    fingerprint: string;
    remoteFingerprint?: string;
  } | null>(null);

  const processConfigs = (
    configsToProcess: unknown[],
    origin: PreviewOrigin,
    remoteFingerprint?: string,
  ): { additions: number; conflicts: number } | null => {
    const isRemote = origin === 'remote';
    const uniqueConfigs = validateAndDedupeCrawlingConfigs(
      configsToProcess,
      currentConfigs.map((config) => config.id),
    );

    if (uniqueConfigs.length === 0) {
      setImportError(t('options.crawlingConfigs.importNoConfigs'));
      setImportOpen(true);
      return null;
    }

    const { additions, conflicts } = diffCrawlingConfigs(currentConfigs, uniqueConfigs, {
      defaultChoice: isRemote ? 'incoming' : 'current',
      ignoredDomains: isRemote ? disabledDomains : [],
    });

    setPreview({
      origin,
      source: uniqueConfigs,
      fingerprint: crawlingConfigsFingerprint(currentConfigs),
      remoteFingerprint,
    });
    setImportError(null);
    setImportAdditions(additions);
    setImportConflicts(conflicts);
    setImportOpen(!isRemote || additions.length + conflicts.length > 0);
    return { additions: additions.length, conflicts: conflicts.length };
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);

    const reader = new FileReader();
    const failReading = () => {
      setImportError(t('options.crawlingConfigs.importInvalidFile'));
      setImportOpen(true);
      event.target.value = '';
    };
    reader.onerror = failReading;
    reader.onabort = failReading;
    reader.onload = () => {
      try {
        const data = reader.result as string;
        const rawConfigs = JSON.parse(data) as unknown;
        if (!Array.isArray(rawConfigs) || !isWithinValidationBudget(rawConfigs)) {
          setImportError(t('options.crawlingConfigs.importInvalidFile'));
          setImportOpen(true);
          return;
        }
        processConfigs(rawConfigs, 'file');
      } catch {
        setImportError(t('options.crawlingConfigs.importInvalidFile'));
        setImportOpen(true);
      } finally {
        event.target.value = '';
      }
    };
    try {
      reader.readAsText(file);
    } catch {
      failReading();
    }
  };

  const closeImport = () => {
    setPreview(null);
    setImportOpen(false);
    setImportAdditions([]);
    setImportConflicts([]);
    setImportFileName('');
    setImportError(null);
  };

  const setChoice = (index: number, field: MergeField, choice: MergeChoice) => {
    setImportConflicts((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, choices: { ...item.choices, [field]: choice } } : item,
      ),
    );
  };

  const setAllChoices = (choice: MergeChoice) => {
    setImportConflicts((prev) =>
      prev.map((item) => ({
        ...item,
        choices: MERGE_FIELDS.reduce<Record<MergeField, MergeChoice>>(
          (acc, field) => {
            acc[field] = choice;
            return acc;
          },
          {} as Record<MergeField, MergeChoice>,
        ),
      })),
    );
  };

  return {
    importOpen,
    importError,
    importFileName,
    importAdditions,
    importConflicts,
    isRemoteSync: preview?.origin === 'remote',
    handleImportFile,
    closeImport,
    setChoice,
    setAllChoices,
    processConfigs,
    preview,
    refreshPreview: () =>
      preview && processConfigs(preview.source, preview.origin, preview.remoteFingerprint),
  };
};

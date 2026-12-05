import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CrawlingConfig } from '../../types';
import { ConflictItem, MERGE_FIELDS, MergeChoice, MergeField } from '../types/configImport';
import {
  diffCrawlingConfigs,
  validateAndDedupeCrawlingConfigs,
} from '@/utils/crawling-config-sync';

export const useConfigImport = (currentConfigs: CrawlingConfig[]) => {
  const { t } = useTranslation();
  const [importOpen, setImportOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importAdditions, setImportAdditions] = useState<CrawlingConfig[]>([]);
  const [importConflicts, setImportConflicts] = useState<ConflictItem[]>([]);
  const [isRemoteSync, setIsRemoteSync] = useState(false);

  const processConfigs = (
    configsToProcess: unknown[],
    isRemote: boolean,
  ): { additions: number; conflicts: number } | null => {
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
    });

    setImportError(null);
    setImportAdditions(additions);
    setImportConflicts(conflicts);
    setIsRemoteSync(isRemote);
    setImportOpen(true);
    return { additions: additions.length, conflicts: conflicts.length };
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = reader.result as string;
        const rawConfigs = JSON.parse(data) as unknown;
        if (!Array.isArray(rawConfigs)) {
          setImportError(t('options.crawlingConfigs.importInvalidFile'));
          setImportOpen(true);
          return;
        }
        processConfigs(rawConfigs, false);
      } catch {
        setImportError(t('options.crawlingConfigs.importInvalidFile'));
        setImportOpen(true);
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const closeImport = () => {
    setImportOpen(false);
    setImportAdditions([]);
    setImportConflicts([]);
    setImportFileName('');
    setImportError(null);
    setIsRemoteSync(false);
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
    isRemoteSync,
    handleImportFile,
    closeImport,
    setChoice,
    setAllChoices,
    processConfigs,
    setImportError,
    setImportOpen,
    setIsRemoteSync,
    setImportAdditions,
    setImportConflicts,
  };
};

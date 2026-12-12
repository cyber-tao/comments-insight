import { CrawlingConfig } from '../../types';
import { Logger } from '../../utils/logger';
import { ExtensionError, ErrorCode } from '../../utils/errors';
import {
  crawlingConfigsFingerprint,
  resolveCrawlingConfigLastUpdated,
} from '@/utils/crawling-config';
import { findMatchingDomain } from '@/utils/domain-match';
import type { SettingsStore } from './SettingsStore';

export class CrawlingConfigStore {
  constructor(private readonly settingsStore: SettingsStore) {}

  private normalizeCrawlingDomain(domain: string): string {
    return domain.trim().toLowerCase();
  }

  async getCrawlingConfig(domain: string): Promise<CrawlingConfig | null> {
    try {
      const settings = await this.settingsStore.getSettings();
      const configs = settings.crawlingConfigs || [];
      return findMatchingDomain(domain, configs) ?? null;
    } catch (error) {
      Logger.warn('[CrawlingConfigStore] Failed to get crawling config', { error });
      if (error instanceof ExtensionError) {
        throw error;
      }
      throw new ExtensionError(ErrorCode.STORAGE_READ_ERROR, 'Failed to get crawling config', {
        originalError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async saveCrawlingConfig(
    config: CrawlingConfig,
    options: { signal?: AbortSignal; expectedRuleFingerprint?: string; onCommit?: () => void } = {},
  ): Promise<void> {
    try {
      const normalizedDomain = this.normalizeCrawlingDomain(config.domain);
      await this.settingsStore.updateCrawlingConfigs((configs) => {
        const index = configs.findIndex(
          (current) => this.normalizeCrawlingDomain(current.domain) === normalizedDomain,
        );
        const existing = index >= 0 ? configs[index] : undefined;
        if (
          options.expectedRuleFingerprint !== undefined &&
          options.expectedRuleFingerprint !== crawlingConfigsFingerprint(existing ? [existing] : [])
        ) {
          throw new ExtensionError(
            ErrorCode.VALIDATION_ERROR,
            'Crawling rule changed during generation',
            {
              messageKey: 'options.settingsConflict',
            },
          );
        }
        const incomingConfig: CrawlingConfig = {
          ...config,
          domain: normalizedDomain,
        };
        const normalizedConfig: CrawlingConfig = {
          ...incomingConfig,
          lastUpdated: resolveCrawlingConfigLastUpdated({
            previous: existing,
            next: incomingConfig,
          }),
        };
        if (index >= 0) {
          configs[index] = normalizedConfig;
        } else {
          configs.push(normalizedConfig);
        }
        return configs;
      }, options);
      Logger.info('[CrawlingConfigStore] Crawling config saved', { domain: normalizedDomain });
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof ExtensionError) throw error;
      Logger.error('[CrawlingConfigStore] Failed to save crawling config', { error });
      throw new ExtensionError(ErrorCode.STORAGE_WRITE_ERROR, 'Failed to save crawling config');
    }
  }
}

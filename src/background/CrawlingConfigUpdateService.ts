import { ALARMS, API, CRAWLING_CONFIG_UPDATE, STORAGE, TIMEOUT, TIMING } from '@/config/constants';
import type { CrawlingConfig, CrawlingConfigUpdateState, Settings } from '@/types';
import { stableStringify } from '@/utils/crawling-config';
import {
  diffCrawlingConfigs,
  validateAndDedupeCrawlingConfigs,
} from '@/utils/crawling-config-sync';
import { Logger } from '@/utils/logger';
import {
  createEmptyCrawlingConfigUpdateState,
  sanitizeCrawlingConfigUpdateState,
} from '@/utils/storage-validation';
import { isWithinValidationBudget } from '@/utils/validation-budget';
import type { NotificationService } from './NotificationService';
import type { SettingsStore } from './storage/SettingsStore';

const MINUTES_PER_HOUR = 60;

type RemoteFetchResult =
  | { notModified: true; etag?: string }
  | { notModified: false; etag?: string; configs: CrawlingConfig[] };

export class CrawlingConfigUpdateService {
  private inFlightCheck: Promise<CrawlingConfigUpdateState> | null = null;

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly notificationService: NotificationService,
  ) {}

  async initialize(): Promise<void> {
    try {
      const [settings, state] = await Promise.all([
        this.settingsStore.getSettings(),
        this.readState(),
      ]);
      await this.updateBadge(state);
      await this.syncAlarmSchedule(settings, state);
    } catch (error) {
      Logger.warn('[CrawlingConfigUpdateService] Initialization failed', { error });
    }
  }

  async syncAlarmSchedule(
    settings: Settings,
    cachedState?: CrawlingConfigUpdateState,
  ): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.alarms) {
      return;
    }

    try {
      if (!settings.autoCheckCrawlingConfigUpdates) {
        await chrome.alarms.clear(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK);
        return;
      }

      const periodInMinutes = settings.crawlingConfigUpdateCheckIntervalHours * MINUTES_PER_HOUR;
      const existing = await chrome.alarms.get(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK);
      if (existing && existing.periodInMinutes === periodInMinutes) {
        return;
      }

      const state = cachedState ?? (await this.readState());
      const periodMs = periodInMinutes * TIMING.MS_PER_MINUTE;
      const elapsedMs =
        typeof state.lastCheckedAt === 'number'
          ? Math.max(0, Date.now() - state.lastCheckedAt)
          : null;
      const delayInMinutes =
        elapsedMs === null || elapsedMs >= periodMs
          ? CRAWLING_CONFIG_UPDATE.INITIAL_DELAY_MINUTES
          : Math.max(
              CRAWLING_CONFIG_UPDATE.INITIAL_DELAY_MINUTES,
              Math.ceil((periodMs - elapsedMs) / TIMING.MS_PER_MINUTE),
            );

      await chrome.alarms.create(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK, {
        delayInMinutes,
        periodInMinutes,
      });
    } catch (error) {
      Logger.warn('[CrawlingConfigUpdateService] Failed to sync alarm schedule', { error });
    }
  }

  async handleAlarm(alarm: chrome.alarms.Alarm): Promise<void> {
    if (alarm?.name !== ALARMS.CRAWLING_CONFIG_UPDATE_CHECK) {
      return;
    }

    const settings = await this.settingsStore.getSettings();
    if (!settings.autoCheckCrawlingConfigUpdates) {
      await this.syncAlarmSchedule(settings);
      return;
    }

    await this.checkForUpdates({ trigger: 'scheduled' });
  }

  async getUpdateState(): Promise<CrawlingConfigUpdateState> {
    return this.readState();
  }

  async checkForUpdates(
    options: { trigger?: 'scheduled' | 'manual'; force?: boolean } = {},
  ): Promise<CrawlingConfigUpdateState> {
    if (this.inFlightCheck) {
      return this.inFlightCheck;
    }

    const trigger = options.trigger ?? 'manual';
    const force = options.force === true;

    const promise = this.runCheck(trigger, force).finally(() => {
      if (this.inFlightCheck === promise) {
        this.inFlightCheck = null;
      }
    });
    this.inFlightCheck = promise;
    return promise;
  }

  async dismissCurrentUpdate(
    options: { dismissRemaining?: boolean } = {},
  ): Promise<CrawlingConfigUpdateState> {
    let state = await this.readState();

    if (options.dismissRemaining && state.remoteConfigs && state.remoteConfigs.length > 0) {
      state = await this.computeReconciledState(state);
    }

    const dismissedDiffFingerprint = state.pendingDiffFingerprint;
    const dismissedRemoteFingerprint = state.remoteFingerprint;
    const nextState: CrawlingConfigUpdateState = {
      ...state,
      ...(dismissedDiffFingerprint ? { dismissedDiffFingerprint } : {}),
      ...(dismissedRemoteFingerprint ? { dismissedRemoteFingerprint } : {}),
      hasUpdate: false,
    };

    await this.writeState(nextState);
    await this.updateBadge(nextState);
    return nextState;
  }

  async reconcileWithLocalConfigs(): Promise<CrawlingConfigUpdateState> {
    const prevState = await this.readState();
    if (!prevState.remoteConfigs || prevState.remoteConfigs.length === 0) {
      return prevState;
    }

    const nextState = await this.computeReconciledState(prevState);
    await this.writeState(nextState);
    await this.updateBadge(nextState);
    return nextState;
  }

  private async runCheck(
    trigger: 'scheduled' | 'manual',
    force: boolean,
  ): Promise<CrawlingConfigUpdateState> {
    const prevState = await this.readState();
    const now = Date.now();

    try {
      const settings = await this.settingsStore.getSettings();
      const canUseEtag =
        !force &&
        typeof prevState.etag === 'string' &&
        prevState.etag.length > 0 &&
        Array.isArray(prevState.remoteConfigs) &&
        prevState.remoteConfigs.length > 0;

      let fetched = await this.fetchRemoteConfigs(canUseEtag ? prevState.etag : undefined);
      let remoteConfigs: CrawlingConfig[];
      let etag = fetched.etag;

      if (fetched.notModified) {
        if (prevState.remoteConfigs && prevState.remoteConfigs.length > 0) {
          remoteConfigs = prevState.remoteConfigs;
          etag = fetched.etag ?? prevState.etag;
        } else {
          fetched = await this.fetchRemoteConfigs(undefined);
          if (fetched.notModified) {
            throw new Error('Unexpected 304 response without cached configurations');
          }
          remoteConfigs = fetched.configs;
          etag = fetched.etag;
        }
      } else {
        remoteConfigs = fetched.configs;
      }

      const diff = diffCrawlingConfigs(settings.crawlingConfigs, remoteConfigs, {
        ignoredDomains: settings.disabledDefaultConfigDomains,
        defaultChoice: 'incoming',
      });
      const nextRemoteFingerprint = stableStringify(
        remoteConfigs.map(({ id: _id, lastUpdated: _lastUpdated, ...rest }) => rest),
      );
      const pendingDiffFingerprint = diff.diffFingerprint || undefined;
      const clearDismissed =
        diff.summary.totalChanges === 0 || (trigger === 'manual' && diff.summary.totalChanges > 0);
      const dismissedDiffFingerprint = clearDismissed
        ? undefined
        : prevState.dismissedDiffFingerprint;
      const dismissedRemoteFingerprint = clearDismissed
        ? undefined
        : prevState.dismissedRemoteFingerprint;
      const isDismissed = Boolean(
        (pendingDiffFingerprint &&
          dismissedDiffFingerprint &&
          pendingDiffFingerprint === dismissedDiffFingerprint) ||
        (nextRemoteFingerprint &&
          dismissedRemoteFingerprint &&
          nextRemoteFingerprint === dismissedRemoteFingerprint),
      );
      const hasUpdate = diff.summary.totalChanges > 0 && !isDismissed;

      let nextState: CrawlingConfigUpdateState = {
        lastCheckedAt: now,
        lastSucceededAt: now,
        ...(etag ? { etag } : {}),
        remoteFingerprint: nextRemoteFingerprint,
        ...(pendingDiffFingerprint ? { pendingDiffFingerprint } : {}),
        ...(dismissedDiffFingerprint ? { dismissedDiffFingerprint } : {}),
        ...(dismissedRemoteFingerprint ? { dismissedRemoteFingerprint } : {}),
        ...(prevState.notifiedDiffFingerprint
          ? { notifiedDiffFingerprint: prevState.notifiedDiffFingerprint }
          : {}),
        hasUpdate,
        summary: diff.summary,
        remoteConfigs,
      };

      await this.writeState(nextState);
      await this.updateBadge(nextState);

      if (
        trigger === 'scheduled' &&
        hasUpdate &&
        pendingDiffFingerprint &&
        pendingDiffFingerprint !== prevState.notifiedDiffFingerprint
      ) {
        await this.notificationService.showCrawlingConfigUpdateAvailable(diff.summary);
        nextState = {
          ...nextState,
          notifiedDiffFingerprint: pendingDiffFingerprint,
        };
        await this.writeState(nextState);
      }

      return nextState;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      Logger.warn('[CrawlingConfigUpdateService] Update check failed', { error: errorMessage });
      const failedState: CrawlingConfigUpdateState = {
        ...prevState,
        lastCheckedAt: now,
        lastError: errorMessage,
      };
      await this.writeState(failedState);
      return failedState;
    }
  }

  private async computeReconciledState(
    prevState: CrawlingConfigUpdateState,
  ): Promise<CrawlingConfigUpdateState> {
    const settings = await this.settingsStore.getSettings();
    const remoteConfigs = prevState.remoteConfigs ?? [];
    const diff = diffCrawlingConfigs(settings.crawlingConfigs, remoteConfigs, {
      ignoredDomains: settings.disabledDefaultConfigDomains,
      defaultChoice: 'incoming',
    });

    const pendingDiffFingerprint = diff.diffFingerprint || undefined;
    const sameDismissedRemote = Boolean(
      prevState.remoteFingerprint &&
      prevState.dismissedRemoteFingerprint &&
      prevState.remoteFingerprint === prevState.dismissedRemoteFingerprint,
    );
    const dismissedDiffFingerprint = pendingDiffFingerprint
      ? sameDismissedRemote
        ? pendingDiffFingerprint
        : prevState.dismissedDiffFingerprint
      : undefined;
    const dismissedRemoteFingerprint = pendingDiffFingerprint
      ? prevState.dismissedRemoteFingerprint
      : undefined;
    const isDismissed = Boolean(
      pendingDiffFingerprint &&
      ((dismissedDiffFingerprint && pendingDiffFingerprint === dismissedDiffFingerprint) ||
        sameDismissedRemote),
    );

    const nextState: CrawlingConfigUpdateState = {
      ...prevState,
      ...(pendingDiffFingerprint ? { pendingDiffFingerprint } : {}),
      ...(dismissedDiffFingerprint ? { dismissedDiffFingerprint } : {}),
      ...(dismissedRemoteFingerprint ? { dismissedRemoteFingerprint } : {}),
      hasUpdate: diff.summary.totalChanges > 0 && !isDismissed,
      summary: diff.summary,
    };

    if (!pendingDiffFingerprint) {
      delete nextState.pendingDiffFingerprint;
      delete nextState.dismissedDiffFingerprint;
      delete nextState.dismissedRemoteFingerprint;
    }

    return nextState;
  }

  private async fetchRemoteConfigs(etag?: string): Promise<RemoteFetchResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT.CONFIG_UPDATE_CHECK_MS);

    try {
      const response = await fetch(API.CRAWLING_CONFIGS_RAW_URL, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-cache',
        headers: etag ? { 'If-None-Match': etag } : undefined,
        signal: controller.signal,
      });

      const nextEtag = response.headers?.get?.('etag') || undefined;
      if (response.status === 304) {
        return { notModified: true, etag: nextEtag ?? etag };
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
      }

      const raw = (await response.json()) as unknown;
      if (!Array.isArray(raw) || !isWithinValidationBudget(raw)) {
        throw new Error('Invalid remote crawling configurations payload');
      }

      const configs = validateAndDedupeCrawlingConfigs(raw);
      if (configs.length === 0) {
        throw new Error('Remote crawling configurations contained no valid entries');
      }

      return { notModified: false, etag: nextEtag, configs };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async readState(): Promise<CrawlingConfigUpdateState> {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return createEmptyCrawlingConfigUpdateState();
      }
      const stored = await chrome.storage.local.get(STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY);
      return sanitizeCrawlingConfigUpdateState(stored[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY]);
    } catch (error) {
      Logger.warn('[CrawlingConfigUpdateService] Failed to read update state', { error });
      return createEmptyCrawlingConfigUpdateState();
    }
  }

  private async writeState(state: CrawlingConfigUpdateState): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return;
    }
    await chrome.storage.local.set({
      [STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY]: state,
    });
  }

  private async updateBadge(state: CrawlingConfigUpdateState): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.action?.setBadgeText) {
      return;
    }

    try {
      if (state.hasUpdate && state.summary.totalChanges > 0) {
        const text =
          state.summary.totalChanges > CRAWLING_CONFIG_UPDATE.MAX_BADGE_COUNT
            ? `${CRAWLING_CONFIG_UPDATE.MAX_BADGE_COUNT}+`
            : String(state.summary.totalChanges);
        await chrome.action.setBadgeBackgroundColor?.({
          color: CRAWLING_CONFIG_UPDATE.BADGE_COLOR,
        });
        await chrome.action.setBadgeText({ text });
      } else {
        await chrome.action.setBadgeText({ text: '' });
      }
    } catch (error) {
      Logger.debug('[CrawlingConfigUpdateService] Failed to update extension badge', { error });
    }
  }
}

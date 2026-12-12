import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrawlingConfigUpdateService } from '@/background/CrawlingConfigUpdateService';
import type { NotificationService } from '@/background/NotificationService';
import type { SettingsStore } from '@/background/storage/SettingsStore';
import { ALARMS, API, CRAWLING_CONFIG_UPDATE, STORAGE } from '@/config/constants';
import type { CrawlingConfig, CrawlingConfigUpdateState, Settings } from '@/types';

vi.mock('@/utils/logger', () => ({
  Logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

function makeConfig(domain: string, selector = '.comments'): CrawlingConfig {
  return {
    id: `cfg-${domain}`,
    domain,
    siteName: domain,
    container: { selector, type: 'css' },
    item: { selector: '.comment', type: 'css' },
    fields: [
      { name: 'username', rule: { selector: '.author', type: 'css' } },
      { name: 'content', rule: { selector: '.content', type: 'css' } },
    ],
    lastUpdated: 1000,
  };
}

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    maxComments: 100,
    maxReplyDepth: 10,
    aiModel: {
      protocol: 'openai-chat-completions',
      apiUrl: 'https://api.example.com/v1',
      apiKey: 'secret',
      model: 'gpt-4o-mini',
      contextWindowSize: 200000,
      maxOutputTokens: 4096,
    },
    aiTimeout: 120000,
    analyzerPromptTemplate: 'Analyze {comments_data}',
    language: 'en-US',
    theme: 'system',
    normalizeTimestamps: false,
    exportPostContentInMarkdown: false,
    selectorRetryAttempts: 3,
    selectorCache: [],
    crawlingConfigs: [makeConfig('youtube.com')],
    disabledDefaultConfigDomains: [],
    autoCheckCrawlingConfigUpdates: true,
    crawlingConfigUpdateCheckIntervalHours: 24,
    domAnalysisConfig: { initialDepth: 5, expandDepth: 3, maxDepth: 25 },
    developerMode: false,
    ...overrides,
  };
}

describe('CrawlingConfigUpdateService', () => {
  let storageData: Record<string, unknown>;
  let currentSettings: Settings;
  let mockSettingsStore: SettingsStore;
  let mockNotificationService: NotificationService;
  let service: CrawlingConfigUpdateService;

  const mockAlarmsGet = vi.fn();
  const mockAlarmsCreate = vi.fn();
  const mockAlarmsClear = vi.fn();
  const mockSetBadgeText = vi.fn();
  const mockSetBadgeBg = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    storageData = {};
    currentSettings = makeSettings();

    mockSettingsStore = {
      getSettings: vi.fn(async () => structuredClone(currentSettings)),
    } as unknown as SettingsStore;

    mockNotificationService = {
      showCrawlingConfigUpdateAvailable: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationService;

    mockAlarmsGet.mockResolvedValue(undefined);
    mockAlarmsCreate.mockResolvedValue(undefined);
    mockAlarmsClear.mockResolvedValue(true);
    mockSetBadgeText.mockResolvedValue(undefined);
    mockSetBadgeBg.mockResolvedValue(undefined);

    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: structuredClone(storageData[key]) })),
          set: vi.fn(async (values: Record<string, unknown>) => {
            Object.assign(storageData, structuredClone(values));
          }),
        },
      },
      alarms: {
        get: mockAlarmsGet,
        create: mockAlarmsCreate,
        clear: mockAlarmsClear,
      },
      action: {
        setBadgeText: mockSetBadgeText,
        setBadgeBackgroundColor: mockSetBadgeBg,
      },
    });

    vi.stubGlobal('fetch', vi.fn());
    service = new CrawlingConfigUpdateService(mockSettingsStore, mockNotificationService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('schedules alarm on initialize, restores badge, and clears alarm when disabled', async () => {
    storageData[STORAGE.CRAWLING_CONFIG_UPDATE_STATE_KEY] = {
      hasUpdate: true,
      summary: { addedDomains: ['reddit.com'], updatedDomains: [], totalChanges: 1 },
    };

    await service.initialize();

    expect(mockSetBadgeBg).toHaveBeenCalledWith({ color: CRAWLING_CONFIG_UPDATE.BADGE_COLOR });
    expect(mockSetBadgeText).toHaveBeenCalledWith({ text: '1' });
    expect(mockAlarmsCreate).toHaveBeenCalledWith(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK, {
      delayInMinutes: CRAWLING_CONFIG_UPDATE.INITIAL_DELAY_MINUTES,
      periodInMinutes: 24 * 60,
    });

    currentSettings = makeSettings({ autoCheckCrawlingConfigUpdates: false });
    await service.syncAlarmSchedule(currentSettings);
    expect(mockAlarmsClear).toHaveBeenCalledWith(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK);
  });

  it('skips recreating alarm when matching period exists and delays according to lastCheckedAt', async () => {
    mockAlarmsGet.mockResolvedValueOnce({
      name: ALARMS.CRAWLING_CONFIG_UPDATE_CHECK,
      periodInMinutes: 24 * 60,
    });
    await service.syncAlarmSchedule(currentSettings);
    expect(mockAlarmsCreate).not.toHaveBeenCalled();

    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    mockAlarmsGet.mockResolvedValueOnce(undefined);
    await service.syncAlarmSchedule(currentSettings, {
      lastCheckedAt: twoHoursAgo,
      hasUpdate: false,
      summary: { addedDomains: [], updatedDomains: [], totalChanges: 0 },
    });
    expect(mockAlarmsCreate).toHaveBeenCalledWith(ALARMS.CRAWLING_CONFIG_UPDATE_CHECK, {
      delayInMinutes: expect.any(Number),
      periodInMinutes: 24 * 60,
    });
    const delay = mockAlarmsCreate.mock.calls[0]?.[1]?.delayInMinutes as number;
    expect(delay).toBeGreaterThan(20 * 60);
    expect(delay).toBeLessThanOrEqual(22 * 60 + 1);
  });

  it('handles 200 OK updates, deduplicates scheduled desktop notifications, and re-notifies on new changes', async () => {
    const remoteRound1 = [makeConfig('youtube.com', '.new-yt'), makeConfig('bilibili.com')];
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: (h: string) => (h.toLowerCase() === 'etag' ? '"etag-v1"' : null) },
      json: async () => remoteRound1,
    } as unknown as Response);

    await service.handleAlarm({ name: 'unrelated-alarm' } as chrome.alarms.Alarm);
    expect(fetch).not.toHaveBeenCalled();

    await service.handleAlarm({
      name: ALARMS.CRAWLING_CONFIG_UPDATE_CHECK,
    } as chrome.alarms.Alarm);

    expect(fetch).toHaveBeenCalledWith(
      API.CRAWLING_CONFIGS_RAW_URL,
      expect.objectContaining({ credentials: 'omit', cache: 'no-cache' }),
    );
    expect(mockNotificationService.showCrawlingConfigUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(mockNotificationService.showCrawlingConfigUpdateAvailable).toHaveBeenCalledWith({
      addedDomains: ['bilibili.com'],
      updatedDomains: ['youtube.com'],
      totalChanges: 2,
    });
    expect(mockSetBadgeText).toHaveBeenCalledWith({ text: '2' });

    // Second scheduled check with 304 Not Modified should NOT fire duplicate notification
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 304,
      headers: { get: () => '"etag-v1"' },
    } as unknown as Response);

    const stateAfter304 = await service.checkForUpdates({ trigger: 'scheduled' });
    expect(fetch).toHaveBeenLastCalledWith(
      API.CRAWLING_CONFIGS_RAW_URL,
      expect.objectContaining({ headers: { 'If-None-Match': '"etag-v1"' } }),
    );
    expect(stateAfter304.hasUpdate).toBe(true);
    expect(mockNotificationService.showCrawlingConfigUpdateAvailable).toHaveBeenCalledTimes(1);

    // Remote changes again -> notifies once more
    const remoteRound2 = [...remoteRound1, makeConfig('reddit.com')];
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-v2"' },
      json: async () => remoteRound2,
    } as unknown as Response);

    await service.checkForUpdates({ trigger: 'scheduled' });
    expect(mockNotificationService.showCrawlingConfigUpdateAvailable).toHaveBeenCalledTimes(2);
    expect(mockSetBadgeText).toHaveBeenLastCalledWith({ text: '3' });
  });

  it('skips disabledDefaultConfigDomains and handles HTTP errors without wiping prior state', async () => {
    currentSettings = makeSettings({ disabledDefaultConfigDomains: ['x.com'] });
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-1"' },
      json: async () => [makeConfig('youtube.com'), makeConfig('x.com')],
    } as unknown as Response);

    const cleanState = await service.checkForUpdates({ trigger: 'scheduled' });
    expect(cleanState.hasUpdate).toBe(false);
    expect(cleanState.summary.totalChanges).toBe(0);

    // Next check fails -> preserves lastSucceededAt & remoteConfigs while recording lastError
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      headers: { get: () => null },
    } as unknown as Response);

    const failedState = await service.checkForUpdates({ trigger: 'manual', force: true });
    expect(failedState.lastError).toContain('503');
    expect(failedState.remoteConfigs).toHaveLength(2);
    expect(failedState.lastSucceededAt).toBe(cleanState.lastSucceededAt);
  });

  it('uses current local rules after an outstanding remote fetch', async () => {
    const remote = [makeConfig('youtube.com', '.updated')];
    let respond!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    const pending = service.checkForUpdates({ trigger: 'scheduled' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    currentSettings.crawlingConfigs = remote;
    respond(new Response(JSON.stringify(remote)));
    const state = await pending;
    expect(state.hasUpdate).toBe(false);
    expect(state.summary.totalChanges).toBe(0);
    expect(mockNotificationService.showCrawlingConfigUpdateAvailable).not.toHaveBeenCalled();
    expect(mockSetBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('preserves a dismissal made during a check and rejects a stale dismissal for a newer version', async () => {
    const response = (selector: string) =>
      new Response(JSON.stringify([makeConfig('youtube.com', selector)]));
    vi.mocked(fetch).mockResolvedValueOnce(response('.v1'));
    const old = await service.checkForUpdates();
    let respond!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    const pending = service.checkForUpdates();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await service.dismissCurrentUpdate({ expectedRemoteFingerprint: old.remoteFingerprint });
    respond(response('.v1'));
    expect((await pending).hasUpdate).toBe(false);
    vi.mocked(fetch).mockResolvedValueOnce(response('.v2'));
    const next = await service.checkForUpdates({ trigger: 'scheduled' });
    expect(next.hasUpdate).toBe(true);
    expect(
      await service.dismissCurrentUpdate({ expectedRemoteFingerprint: old.remoteFingerprint }),
    ).toEqual(next);
    expect((await service.getUpdateState()).hasUpdate).toBe(true);
  });

  it('reconciles a partial save and surfaces ignored differences on a manual recheck', async () => {
    const remote = [makeConfig('youtube.com', '.new-yt'), makeConfig('bilibili.com')];
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-partial"' },
      json: async () => remote,
    } as unknown as Response);

    const found = await service.checkForUpdates({ trigger: 'manual' });
    expect(found.hasUpdate).toBe(true);

    // The settings save has committed one new rule, but the user kept the existing YouTube rule.
    currentSettings = makeSettings({
      crawlingConfigs: [makeConfig('youtube.com'), makeConfig('bilibili.com')],
    });
    const dismissed = await service.dismissCurrentUpdate({ dismissRemaining: true });
    expect(dismissed.hasUpdate).toBe(false);
    expect(mockSetBadgeText).toHaveBeenLastCalledWith({ text: '' });

    expect(dismissed.summary.updatedDomains).toEqual(['youtube.com']);
    const reconciled = await service.reconcileWithLocalConfigs();
    expect(reconciled.hasUpdate).toBe(false);
    expect(reconciled.summary.updatedDomains).toEqual(['youtube.com']);

    // Manual re-check clears dismissal and surfaces the remaining diff
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 304,
      headers: { get: () => '"etag-partial"' },
    } as unknown as Response);
    const manualRecheck = await service.checkForUpdates({ trigger: 'manual' });
    expect(manualRecheck.hasUpdate).toBe(true);

    // Full local sync clears pending & dismissed fingerprints cleanly
    currentSettings = makeSettings({ crawlingConfigs: remote });
    const fullySynced = await service.reconcileWithLocalConfigs();
    expect(fullySynced.hasUpdate).toBe(false);
    expect(fullySynced.pendingDiffFingerprint).toBeUndefined();
    expect(fullySynced.dismissedDiffFingerprint).toBeUndefined();
  });

  it('deduplicates concurrent in-flight update checks and caps badge at 9+', async () => {
    const remote = [
      makeConfig('youtube.com'),
      ...Array.from({ length: 10 }, (_, idx) => makeConfig(`site-${idx}.com`)),
    ];
    let resolveFetch!: (value: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const p1 = service.checkForUpdates({ trigger: 'manual' });
    const p2 = service.checkForUpdates({ trigger: 'manual' });

    resolveFetch({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => remote,
    } as unknown as Response);

    const [r1, r2]: [CrawlingConfigUpdateState, CrawlingConfigUpdateState] = await Promise.all([
      p1,
      p2,
    ]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(r1).toEqual(r2);
    expect(mockSetBadgeText).toHaveBeenLastCalledWith({ text: '9+' });
  });
});

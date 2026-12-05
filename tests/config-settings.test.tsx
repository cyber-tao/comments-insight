/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigSettings } from '../src/options/components/ConfigSettings';
import type { CrawlingConfig, CrawlingConfigUpdateState, Settings } from '../src/types';

const loggerMock = vi.hoisted(() => ({
  error: vi.fn(),
}));

const extensionApiMock = vi.hoisted(() => ({
  getCrawlingConfigUpdateState: vi.fn(),
  checkCrawlingConfigUpdates: vi.fn(),
  dismissCrawlingConfigUpdate: vi.fn(),
}));

vi.mock('../src/utils/extension-api', () => ({
  ExtensionAPI: extensionApiMock,
}));

vi.mock('../src/utils/logger', () => ({
  Logger: loggerMock,
}));

vi.mock('../src/options/components/CrawlingConfigEditor', () => ({
  CrawlingConfigEditor: ({
    config,
    onChange,
    onSave,
    onCancel,
  }: {
    config: CrawlingConfig;
    onChange: (config: CrawlingConfig) => void;
    onSave: () => void;
    onCancel: () => void;
  }) => (
    <div>
      <div>editor:{config.domain}</div>
      <button onClick={() => onChange({ ...config, siteName: 'Updated Example' })}>
        editor-change-site-name
      </button>
      <button
        onClick={() =>
          onChange({
            ...config,
            container: { selector: '.comments', type: 'css' },
            item: { selector: '.comment', type: 'css' },
            fields: config.fields.map((field) => ({
              ...field,
              rule: { ...field.rule, selector: `.${field.name}` },
            })),
          })
        }
      >
        editor-fill-required
      </button>
      <button
        onClick={() => onChange({ ...config, container: { ...config.container, selector: '' } })}
      >
        editor-invalid
      </button>
      <button
        onClick={() =>
          onChange({
            ...config,
            replies: {
              container: { selector: '.replies', type: 'css' },
              item: { selector: '.reply', type: 'css' },
              fields: config.fields,
              expandBtn: { selector: '  ', type: 'css' },
            },
          })
        }
      >
        editor-replies
      </button>
      <button onClick={onSave}>editor-save</button>
      <button onClick={onCancel}>editor-cancel</button>
    </div>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (key === 'options.crawlingConfigs.syncSuccessWithCount') {
        return `sync:${String(options?.added)}/${String(options?.updated)}`;
      }
      return key;
    },
  }),
}));

function createConfig(overrides: Partial<CrawlingConfig> = {}): CrawlingConfig {
  return {
    id: 'config-1',
    domain: 'example.com',
    siteName: 'Example',
    lastUpdated: 1700000000000,
    container: { selector: '.comments', type: 'css' },
    item: { selector: '.comment', type: 'css' },
    fields: [
      { name: 'username', rule: { selector: '.author', type: 'css' } },
      { name: 'content', rule: { selector: '.content', type: 'css' } },
      { name: 'timestamp', rule: { selector: '.time', type: 'css' } },
      { name: 'likes', rule: { selector: '.likes', type: 'css' } },
    ],
    ...overrides,
  };
}

function createSettings(configs: CrawlingConfig[] = []): Settings {
  return {
    maxComments: 100,
    maxReplyDepth: 10,
    aiModel: {
      apiUrl: 'https://api.example.com/v1',
      apiKey: 'secret-key',
      model: 'gpt-4o-mini',
      contextWindowSize: 200000,
      maxOutputTokens: 4096,
      protocol: 'openai-chat-completions',
    },
    aiTimeout: 120000,
    analyzerPromptTemplate: 'Custom template {comments_data}',
    language: 'en-US',
    theme: 'system',
    normalizeTimestamps: true,
    exportPostContentInMarkdown: false,
    selectorRetryAttempts: 3,
    selectorCache: [],
    crawlingConfigs: configs,
    disabledDefaultConfigDomains: [],
    autoCheckCrawlingConfigUpdates: true,
    crawlingConfigUpdateCheckIntervalHours: 24,
    domAnalysisConfig: {
      initialDepth: 5,
      expandDepth: 3,
      maxDepth: 25,
    },
    developerMode: false,
  };
}

describe('ConfigSettings', () => {
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('fetch', vi.fn());
    extensionApiMock.getCrawlingConfigUpdateState.mockResolvedValue(null);
    extensionApiMock.checkCrawlingConfigUpdates.mockResolvedValue(null);
    extensionApiMock.dismissCrawlingConfigUpdate.mockResolvedValue({
      hasUpdate: false,
      summary: { addedDomains: [], updatedDomains: [], totalChanges: 0 },
    });
  });

  it('renders empty state and validates export selection', () => {
    render(
      <ConfigSettings
        settings={createSettings()}
        onSettingsChange={vi.fn()}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByText('options.crawlingConfigs.noConfigs')).toBeTruthy();
    fireEvent.click(screen.getByText('options.crawlingConfigs.exportConfig'));
    expect(screen.getByText('options.crawlingConfigs.exportSelectAtLeastOne')).toBeTruthy();
  });

  it('supports add, save, edit cancel, and delete flows', () => {
    const onSettingsChange = vi.fn();
    const confirmDelete = vi.fn(async () => true);
    render(
      <ConfigSettings
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={confirmDelete}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.newConfig'));
    expect(screen.getByText('editor:new-site.com')).toBeTruthy();

    fireEvent.click(screen.getByText('editor-save'));
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(screen.getByText('editor:new-site.com')).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith('options.crawlingConfigs.invalidDraft', 'error');
    fireEvent.click(screen.getByText('editor-fill-required'));
    fireEvent.click(screen.getByText('editor-save'));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        crawlingConfigs: expect.arrayContaining([
          expect.objectContaining({ domain: 'example.com' }),
          expect.objectContaining({ domain: 'new-site.com' }),
        ]),
      }),
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    expect(screen.getByText('editor:example.com')).toBeTruthy();
    fireEvent.click(screen.getByText('editor-cancel'));
    expect(screen.getByText('example.com')).toBeTruthy();

    fireEvent.click(screen.getByText('options.crawlingConfigs.delete'));
    expect(confirmDelete).toHaveBeenCalledWith({
      message: 'options.crawlingConfigs.confirmDelete',
      confirmLabel: 'common.delete',
      cancelLabel: 'common.cancel',
      destructive: true,
    });
    return waitFor(() => expect(onSettingsChange).toHaveBeenCalledWith({ crawlingConfigs: [] }));
  });

  it('keeps invalid edited rules local and accepts replies with no expansion button', () => {
    const onSettingsChange = vi.fn();
    render(
      <ConfigSettings
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );
    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    fireEvent.click(screen.getByText('editor-invalid'));
    fireEvent.click(screen.getByText('editor-save'));
    expect(screen.getByText('editor:example.com')).toBeTruthy();
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('options.crawlingConfigs.invalidDraft', 'error');
    fireEvent.click(screen.getByText('editor-fill-required'));
    fireEvent.click(screen.getByText('editor-replies'));
    fireEvent.click(screen.getByText('editor-save'));
    const saved = onSettingsChange.mock.calls[0][0].crawlingConfigs[0] as CrawlingConfig;
    expect(saved.replies).toMatchObject({
      container: { selector: '.replies' },
      item: { selector: '.reply' },
    });
    expect(saved.replies?.expandBtn).toBeUndefined();
    expect(screen.queryByText('editor:example.com')).toBeNull();
  });

  it('updates lastUpdated only when config content changes on manual save', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-09T10:00:00.000Z'));

    try {
      const onSettingsChange = vi.fn();
      render(
        <ConfigSettings
          settings={createSettings([createConfig({ lastUpdated: 1700000000000 })])}
          onSettingsChange={onSettingsChange}
          showToast={showToast}
          confirm={vi.fn(async () => true)}
        />,
      );

      fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
      fireEvent.click(screen.getByText('editor-change-site-name'));
      fireEvent.click(screen.getByText('editor-save'));

      const savedConfigs = onSettingsChange.mock.calls[0]?.[0]?.crawlingConfigs as CrawlingConfig[];
      expect(savedConfigs).toHaveLength(1);
      expect(savedConfigs[0]).toMatchObject({
        domain: 'example.com',
        siteName: 'Updated Example',
      });
      expect(savedConfigs[0]?.lastUpdated).toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });

  it('exports selected configs without field validation and can cancel the sync dialog', async () => {
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName === 'a') {
        vi.spyOn(element as HTMLAnchorElement, 'click').mockImplementation(clickSpy);
      }
      return element;
    }) as typeof document.createElement);

    render(
      <ConfigSettings
        settings={createSettings([
          createConfig({
            fieldValidation: {
              username: 'success',
              content: 'failed',
            },
          }),
        ])}
        onSettingsChange={vi.fn()}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.exportConfig'));
    expect(createObjectURLSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:test');

    const exportedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    expect(exportedBlob).toBeInstanceOf(Blob);
    const exportedConfigs = JSON.parse(await (exportedBlob as Blob).text()) as Array<
      Record<string, unknown>
    >;
    expect(exportedConfigs).toHaveLength(1);
    expect(exportedConfigs[0]).not.toHaveProperty('fieldValidation');

    fireEvent.click(screen.getByText('options.crawlingConfigs.syncRemote'));
    expect(screen.getByText('options.crawlingConfigs.syncDialogTitle')).toBeTruthy();
    fireEvent.click(screen.getByText('common.cancel'));
    expect(screen.queryByText('options.crawlingConfigs.syncDialogTitle')).toBeNull();
  });

  it('applies remote sync additions after confirmation', async () => {
    const onSettingsChange = vi.fn();
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => [createConfig({ id: 'config-2', domain: 'remote.com' })],
    } as Response);

    render(
      <ConfigSettings
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.syncRemote'));
    fireEvent.click(screen.getByText('options.crawlingConfigs.syncDialogConfirm'));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledOnce();
      expect(screen.getByText('remote.com')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));

    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        crawlingConfigs: expect.arrayContaining([
          expect.objectContaining({ domain: 'example.com' }),
          expect.objectContaining({ domain: 'remote.com' }),
        ]),
      }),
    );
  });

  it('auto-opens matching config editor from initialDomain and cleans url domain param', () => {
    window.history.replaceState(null, '', '/?tab=crawling&domain=example.com');
    try {
      render(
        <ConfigSettings
          settings={createSettings([createConfig({ domain: 'example.com', siteName: 'Example' })])}
          onSettingsChange={vi.fn()}
          showToast={showToast}
          confirm={vi.fn(async () => true)}
          initialDomain="example.com"
        />,
      );

      expect(screen.getByText('editor:example.com')).toBeTruthy();
      expect(window.location.search).toBe('?tab=crawling');
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('strips empty optional standard fields before schema validation on save', () => {
    const onSettingsChange = vi.fn();
    const configWithEmptyOptionalFields = createConfig({
      domain: 'partial.example.com',
      siteName: 'Partial',
      fields: [
        { name: 'username', rule: { selector: '.author', type: 'css' } },
        { name: 'content', rule: { selector: '.body', type: 'css' } },
        { name: 'timestamp', rule: { selector: '', type: 'css' } },
        { name: 'likes', rule: { selector: '   ', type: 'css' } },
      ],
    });

    render(
      <ConfigSettings
        settings={createSettings([configWithEmptyOptionalFields])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    fireEvent.click(screen.getByText('editor-save'));

    expect(onSettingsChange).toHaveBeenCalledWith({
      crawlingConfigs: [
        expect.objectContaining({
          domain: 'partial.example.com',
          fields: [
            { name: 'username', rule: { selector: '.author', type: 'css' } },
            { name: 'content', rule: { selector: '.body', type: 'css' } },
          ],
        }),
      ],
    });
  });

  it('supports auto-check preferences, manual check now, update banner, and sync deep link', async () => {
    const onSettingsChange = vi.fn();
    const onUpdateStateChange = vi.fn();
    const remoteConfig = createConfig({ id: 'remote-1', domain: 'remote.example.com' });
    const pendingState: CrawlingConfigUpdateState = {
      lastCheckedAt: 1700000000000,
      hasUpdate: true,
      summary: {
        addedDomains: ['remote.example.com'],
        updatedDomains: [],
        totalChanges: 1,
      },
      remoteConfigs: [remoteConfig],
    };

    const { rerender } = render(
      <ConfigSettings
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
        updateState={pendingState}
        onUpdateStateChange={onUpdateStateChange}
      />,
    );

    fireEvent.click(screen.getByLabelText('options.crawlingConfigs.autoCheckUpdates'));
    expect(onSettingsChange).toHaveBeenCalledWith({ autoCheckCrawlingConfigUpdates: false });

    fireEvent.change(screen.getByLabelText('options.crawlingConfigs.autoCheckInterval'), {
      target: { value: '168' },
    });
    expect(onSettingsChange).toHaveBeenCalledWith({
      crawlingConfigUpdateCheckIntervalHours: 168,
    });

    // Dismiss banner
    expect(screen.getByText('options.crawlingConfigs.updateAvailableTitle')).toBeTruthy();
    fireEvent.click(screen.getByText('options.crawlingConfigs.dismissUpdate'));
    expect(extensionApiMock.dismissCrawlingConfigUpdate).toHaveBeenCalledOnce();
    expect(onUpdateStateChange).toHaveBeenCalledWith(expect.objectContaining({ hasUpdate: false }));

    // Check now finds updates and opens preview directly
    extensionApiMock.checkCrawlingConfigUpdates.mockResolvedValueOnce(pendingState);
    fireEvent.click(screen.getByText('options.crawlingConfigs.checkNow'));
    await waitFor(() => {
      expect(extensionApiMock.checkCrawlingConfigUpdates).toHaveBeenCalledWith(true);
      expect(screen.getByText('remote.example.com')).toBeTruthy();
    });

    // Applying remote sync calls dismissCrawlingConfigUpdate({ dismissRemaining: true })
    fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    expect(extensionApiMock.dismissCrawlingConfigUpdate).toHaveBeenCalledWith({
      dismissRemaining: true,
    });

    // initialAction="sync" strips URL action param and opens preview without extra confirmation
    window.history.replaceState(null, '', '/?tab=crawling&action=sync');
    try {
      rerender(
        <ConfigSettings
          settings={createSettings([createConfig()])}
          onSettingsChange={onSettingsChange}
          showToast={showToast}
          confirm={vi.fn(async () => true)}
          initialAction="sync"
          updateState={pendingState}
          onUpdateStateChange={onUpdateStateChange}
        />,
      );
      await waitFor(() => {
        expect(screen.getByText('options.crawlingConfigs.syncPreviewTitle')).toBeTruthy();
        expect(window.location.search).toBe('?tab=crawling');
      });
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
});

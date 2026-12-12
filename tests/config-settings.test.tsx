/**
 * @vitest-environment jsdom
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigSettings } from '../src/options/components/ConfigSettings';
import type { CrawlingConfig, CrawlingConfigUpdateState, Settings } from '../src/types';

const loggerMock = vi.hoisted(() => ({
  error: vi.fn(),
  warn: vi.fn(),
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
      <button onClick={() => onChange({ ...config, domain: ' ExAmPle.Com ' })}>
        editor-duplicate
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
  const saveRules = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    saveRules.mockResolvedValue(true);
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
        onSaveRules={saveRules}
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

  it('supports add, save, edit cancel, and delete flows', async () => {
    const onSettingsChange = vi.fn();
    const confirmDelete = vi.fn(async () => true);
    render(
      <ConfigSettings
        onSaveRules={saveRules}
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={confirmDelete}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.newConfig'));
    expect(screen.getByText('editor:new-site.com')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByText('editor-save'));
    });
    expect(saveRules).not.toHaveBeenCalled();
    expect(screen.getByText('editor:new-site.com')).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith('options.crawlingConfigs.invalidDraft', 'error');
    fireEvent.click(screen.getByText('editor-fill-required'));
    await act(async () => {
      fireEvent.click(screen.getByText('editor-save'));
    });
    expect(saveRules).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ domain: 'example.com' }),
        expect.objectContaining({ domain: 'new-site.com' }),
      ]),
      expect.any(String),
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
    return waitFor(() => expect(saveRules).toHaveBeenCalledWith([], expect.any(String)));
  });

  it('keeps invalid edited rules local and accepts replies with no expansion button', async () => {
    const onSettingsChange = vi.fn();
    render(
      <ConfigSettings
        onSaveRules={saveRules}
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );
    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    fireEvent.click(screen.getByText('editor-invalid'));
    await act(async () => {
      fireEvent.click(screen.getByText('editor-save'));
    });
    expect(screen.getByText('editor:example.com')).toBeTruthy();
    expect(saveRules).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('options.crawlingConfigs.invalidDraft', 'error');
    fireEvent.click(screen.getByText('editor-fill-required'));
    fireEvent.click(screen.getByText('editor-replies'));
    await act(async () => {
      fireEvent.click(screen.getByText('editor-save'));
    });
    const saved = saveRules.mock.calls[0][0][0] as CrawlingConfig;
    expect(saved.replies).toMatchObject({
      container: { selector: '.replies' },
      item: { selector: '.reply' },
    });
    expect(saved.replies?.expandBtn).toBeUndefined();
    expect(screen.queryByText('editor:example.com')).toBeNull();
  });

  it('updates lastUpdated only when config content changes on manual save', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-09T10:00:00.000Z'));

    try {
      const onSettingsChange = vi.fn();
      render(
        <ConfigSettings
          onSaveRules={saveRules}
          settings={createSettings([createConfig({ lastUpdated: 1700000000000 })])}
          onSettingsChange={onSettingsChange}
          showToast={showToast}
          confirm={vi.fn(async () => true)}
        />,
      );

      fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
      fireEvent.click(screen.getByText('editor-change-site-name'));
      await act(async () => {
        fireEvent.click(screen.getByText('editor-save'));
      });

      const savedConfigs = saveRules.mock.calls[0]?.[0] as CrawlingConfig[];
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
        onSaveRules={saveRules}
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

  it('rejects a renamed domain that conflicts after normalization', () => {
    const settings = createSettings([
      createConfig(),
      createConfig({ domain: 'other.example', id: 'other' }),
    ]);
    render(
      <ConfigSettings
        settings={settings}
        onSaveRules={saveRules}
        onSettingsChange={vi.fn()}
        initialDomain="other.example"
        confirm={vi.fn()}
        showToast={showToast}
      />,
    );
    fireEvent.click(screen.getByText('editor-duplicate'));
    fireEvent.click(screen.getByText('editor-save'));
    expect(screen.getByRole('alert').textContent).toContain(
      'options.crawlingConfigs.duplicateDomain',
    );
    expect(saveRules).not.toHaveBeenCalled();
  });

  it('preserves the draft when the same rule changes and allows a review before applying', async () => {
    const props = {
      onSaveRules: saveRules,
      onSettingsChange: vi.fn(),
      showToast,
      confirm: vi.fn(),
    };
    const { rerender } = render(
      <ConfigSettings {...props} settings={createSettings([createConfig()])} />,
    );
    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    fireEvent.click(screen.getByText('editor-change-site-name'));
    const latest = createConfig({ siteName: 'Edit in second page' });
    rerender(<ConfigSettings {...props} settings={createSettings([latest])} />);
    expect(screen.getByRole('alert').textContent).toContain('options.crawlingConfigs.ruleConflict');
    fireEvent.click(screen.getByText('editor-save'));
    expect(saveRules).not.toHaveBeenCalled();
    expect(screen.getByText('Edit in second page')).toBeTruthy();
    expect(screen.getByText('Updated Example')).toBeTruthy();
    fireEvent.click(screen.getByText('options.crawlingConfigs.mergeUseAllIncoming'));
    await act(async () => {
      fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    });
    expect(saveRules).toHaveBeenCalledWith(
      [expect.objectContaining({ siteName: 'Updated Example' })],
      expect.stringContaining('Edit in second page'),
    );
  });

  it('retains a custom check interval and exposes keyboard-accessible import', () => {
    const settings = { ...createSettings(), crawlingConfigUpdateCheckIntervalHours: 48 };
    render(
      <ConfigSettings
        settings={settings}
        onSaveRules={saveRules}
        onSettingsChange={vi.fn()}
        confirm={vi.fn()}
        showToast={showToast}
      />,
    );
    const select = screen.getByLabelText(
      'options.crawlingConfigs.autoCheckInterval',
    ) as HTMLSelectElement;
    expect(select.value).toBe('48');
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['12', '24', '48', '168']);
    const input = screen.getByLabelText('options.crawlingConfigs.importConfig');
    expect(input.tabIndex).toBe(0);
    expect(input.classList.contains('hidden')).toBe(false);
  });

  it('waits for a save acknowledgement and keeps the filtered preview on failure', async () => {
    const settings = {
      ...createSettings([createConfig()]),
      disabledDefaultConfigDomains: ['disabled.test'],
    };
    const state = {
      hasUpdate: true,
      remoteFingerprint: 'version-1',
      summary: { addedDomains: [], updatedDomains: ['example.com'], totalChanges: 1 },
      remoteConfigs: [
        createConfig({ id: 'disabled', domain: 'disabled.test' }),
        createConfig({ siteName: 'Incoming' }),
      ],
    };
    let finish!: (ok: boolean) => void;
    saveRules.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(
      <ConfigSettings
        settings={settings}
        onSaveRules={saveRules}
        onSettingsChange={vi.fn()}
        confirm={vi.fn()}
        showToast={showToast}
        updateState={state}
        initialAction="sync"
      />,
    );
    expect(await screen.findByText('Incoming')).toBeTruthy();
    expect(screen.queryByText('disabled.test')).toBeNull();
    fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    expect(saveRules.mock.calls[0][0]).toHaveLength(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(extensionApiMock.dismissCrawlingConfigUpdate).not.toHaveBeenCalled();
    await act(async () => {
      finish(false);
    });
    expect(screen.getByRole('alert').textContent).toBe('options.savedError');
    expect(extensionApiMock.dismissCrawlingConfigUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('options.crawlingConfigs.mergeKeepAllCurrent'));
    await act(async () => {
      fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    });
    expect(showToast).toHaveBeenCalledWith('sync:0/0', 'success');
    expect(extensionApiMock.dismissCrawlingConfigUpdate).toHaveBeenCalledWith({
      expectedRemoteFingerprint: 'version-1',
      dismissRemaining: true,
    });
  });

  it.each(['check', 'deep-link'])(
    'ignores a delayed %s preview after starting a rule draft',
    async (origin) => {
      let finish!: (value: CrawlingConfigUpdateState) => void;
      const delayed = new Promise<CrawlingConfigUpdateState>((resolve) => {
        finish = resolve;
      });
      if (origin === 'check')
        extensionApiMock.checkCrawlingConfigUpdates.mockReturnValueOnce(delayed);
      else extensionApiMock.getCrawlingConfigUpdateState.mockReturnValueOnce(delayed);
      render(
        <ConfigSettings
          settings={createSettings([createConfig()])}
          onSaveRules={saveRules}
          initialAction={origin === 'check' ? null : 'sync'}
          onSettingsChange={vi.fn()}
          showToast={showToast}
          confirm={vi.fn()}
        />,
      );
      if (origin === 'check') fireEvent.click(screen.getByText('options.crawlingConfigs.checkNow'));
      fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
      fireEvent.click(screen.getByText('editor-change-site-name'));
      await act(async () => {
        finish({
          hasUpdate: true,
          summary: { addedDomains: ['other.test'], updatedDomains: [], totalChanges: 1 },
          remoteConfigs: [createConfig({ id: 'other', domain: 'other.test' })],
        });
      });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText('other.test')).toBeNull();
      expect(saveRules).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(screen.getByText('editor-save'));
      });
      expect(saveRules).toHaveBeenCalledExactlyOnceWith(
        [expect.objectContaining({ siteName: 'Updated Example' })],
        expect.any(String),
      );
    },
  );

  it('recomputes a stale sync preview before allowing a save', async () => {
    const props = {
      onSaveRules: saveRules,
      onSettingsChange: vi.fn(),
      confirm: vi.fn(),
      showToast,
      initialAction: 'sync' as const,
      updateState: {
        hasUpdate: true,
        summary: { addedDomains: [], updatedDomains: ['example.com'], totalChanges: 1 },
        remoteConfigs: [createConfig({ siteName: 'Incoming' })],
      },
    };
    const { rerender } = render(
      <ConfigSettings {...props} settings={createSettings([createConfig()])} />,
    );
    expect(await screen.findByText('Incoming')).toBeTruthy();
    rerender(
      <ConfigSettings
        {...props}
        settings={createSettings([createConfig({ siteName: 'New local' })])}
      />,
    );
    expect(screen.queryByText('options.crawlingConfigs.importApply')).toBeNull();
    fireEvent.click(screen.getByText('options.crawlingConfigs.compareLatest'));
    expect(screen.getByText('New local')).toBeTruthy();
    expect(screen.getByText('options.crawlingConfigs.importApply')).toBeTruthy();
    expect(saveRules).not.toHaveBeenCalled();
  });

  it('applies remote sync additions after confirmation', async () => {
    const onSettingsChange = vi.fn();
    extensionApiMock.checkCrawlingConfigUpdates.mockResolvedValueOnce({
      hasUpdate: true,
      remoteFingerprint: 'remote-round-1',
      remoteConfigs: [createConfig({ id: 'config-2', domain: 'remote.com' })],
    });

    render(
      <ConfigSettings
        onSaveRules={saveRules}
        settings={createSettings([createConfig()])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.syncRemote'));
    fireEvent.click(screen.getByText('options.crawlingConfigs.syncDialogConfirm'));

    await waitFor(() => {
      expect(extensionApiMock.checkCrawlingConfigUpdates).toHaveBeenCalledWith(true);
      expect(fetch).not.toHaveBeenCalled();
      expect(screen.getByText('remote.com')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    });

    expect(saveRules).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ domain: 'example.com' }),
        expect.objectContaining({ domain: 'remote.com' }),
      ]),
      expect.any(String),
    );
  });

  it('auto-opens matching config editor from initialDomain and cleans url domain param', () => {
    window.history.replaceState(null, '', '/?tab=crawling&domain=example.com');
    try {
      render(
        <ConfigSettings
          onSaveRules={saveRules}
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

  it('strips empty optional standard fields before schema validation on save', async () => {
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
        onSaveRules={saveRules}
        settings={createSettings([configWithEmptyOptionalFields])}
        onSettingsChange={onSettingsChange}
        showToast={showToast}
        confirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByText('options.crawlingConfigs.edit'));
    await act(async () => {
      fireEvent.click(screen.getByText('editor-save'));
    });

    expect(saveRules).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          domain: 'partial.example.com',
          fields: [
            { name: 'username', rule: { selector: '.author', type: 'css' } },
            { name: 'content', rule: { selector: '.body', type: 'css' } },
          ],
        }),
      ],
      expect.any(String),
    );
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
      remoteFingerprint: 'remote-round-2',
    };

    const { rerender } = render(
      <ConfigSettings
        onSaveRules={saveRules}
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
    await waitFor(() =>
      expect(onUpdateStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ hasUpdate: false }),
      ),
    );

    // Check now finds updates and opens preview directly
    extensionApiMock.checkCrawlingConfigUpdates.mockResolvedValueOnce(pendingState);
    fireEvent.click(screen.getByText('options.crawlingConfigs.checkNow'));
    await waitFor(() => {
      expect(extensionApiMock.checkCrawlingConfigUpdates).toHaveBeenCalledWith(true);
      expect(screen.getByText('remote.example.com')).toBeTruthy();
    });

    // Applying remote sync calls dismissCrawlingConfigUpdate({ dismissRemaining: true })
    await act(async () => {
      fireEvent.click(screen.getByText('options.crawlingConfigs.importApply'));
    });
    expect(extensionApiMock.dismissCrawlingConfigUpdate).toHaveBeenCalledWith({
      dismissRemaining: true,
      expectedRemoteFingerprint: 'remote-round-2',
    });

    // initialAction="sync" strips URL action param and opens preview without extra confirmation
    window.history.replaceState(null, '', '/?tab=crawling&action=sync');
    try {
      rerender(
        <ConfigSettings
          onSaveRules={saveRules}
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

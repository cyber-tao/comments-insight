/**
 * @vitest-environment jsdom
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { CrawlingConfigEditor } from '../src/options/components/CrawlingConfigEditor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE } from '../src/config/constants';
import { BasicSettings } from '../src/options/components/BasicSettings';
import { AdvancedSettings } from '../src/options/components/AdvancedSettings';
import type { CrawlingConfig, Settings } from '../src/types';

const i18nMock = vi.hoisted(() => ({
  changeLanguage: vi.fn(),
  t: vi.fn((key: string) => key),
}));

vi.mock('../src/utils/i18n', () => ({
  default: i18nMock,
  changeLanguage: i18nMock.changeLanguage,
  t: i18nMock.t ?? ((key: string) => key),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

function createSettings(overrides: Partial<Settings> = {}): Settings {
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
    crawlingConfigs: [],
    disabledDefaultConfigDomains: [],
    autoCheckCrawlingConfigUpdates: true,
    crawlingConfigUpdateCheckIntervalHours: 24,
    domAnalysisConfig: {
      initialDepth: 3,
      expandDepth: 2,
      maxDepth: 10,
    },
    developerMode: false,
    ...overrides,
  };
}

describe('BasicSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates max comments, language, theme, and checkbox settings', () => {
    const settings = createSettings();
    const onSettingsChange = vi.fn();
    const onThemeChange = vi.fn();

    render(
      <BasicSettings
        settings={settings}
        onSettingsChange={onSettingsChange}
        onThemeChange={onThemeChange}
      />,
    );

    const numberInput = screen.getByDisplayValue('100') as HTMLInputElement;
    // Allows clearing the numeric input without committing invalid value, then restores on blur
    fireEvent.change(numberInput, { target: { value: '' } });
    expect(numberInput.value).toBe('');
    expect(onSettingsChange).not.toHaveBeenCalled();
    fireEvent.blur(numberInput);
    expect(numberInput.value).toBe('');
    expect(numberInput.getAttribute('aria-invalid')).toBe('true');
    fireEvent.keyDown(numberInput, { key: 'Escape' });
    expect(numberInput.value).toBe('100');

    fireEvent.change(numberInput, { target: { value: '250' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        maxComments: 250,
      }),
    );

    const depthInput = screen.getByDisplayValue('10');
    fireEvent.change(depthInput, { target: { value: '0' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        maxReplyDepth: 0,
      }),
    );

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ja-JP' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        language: 'ja-JP',
      }),
    );
    expect(i18nMock.changeLanguage).toHaveBeenCalledWith('ja-JP');

    fireEvent.click(screen.getByRole('button', { name: /options.themeDark/i }));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: 'dark',
      }),
    );
    expect(onThemeChange).toHaveBeenCalledWith('dark');

    fireEvent.click(screen.getByLabelText('options.normalizeTimestamps'));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizeTimestamps: false,
      }),
    );

    fireEvent.click(screen.getByLabelText('options.exportPostContentInMarkdown'));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        exportPostContentInMarkdown: true,
      }),
    );
  });

  it('renders system as the first language option and selects it when configured', () => {
    const settings = createSettings({ language: 'system' });
    render(<BasicSettings settings={settings} onSettingsChange={vi.fn()} />);

    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('system');
    expect((select.options[0] as HTMLOptionElement).value).toBe('system');
    expect((select.options[0] as HTMLOptionElement).textContent).toBe('options.themeSystem');
  });

  it('keeps out-of-range drafts local while allowing other controls to save', () => {
    const onSettingsChange = vi.fn();
    render(<BasicSettings settings={createSettings()} onSettingsChange={onSettingsChange} />);
    const input = screen.getByLabelText('options.maxComments');
    for (const value of ['0', '10001', '']) {
      fireEvent.change(input, { target: { value } });
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByRole('alert')).toBeTruthy();
    }
    expect(onSettingsChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('options.normalizeTimestamps'));
    expect(onSettingsChange).toHaveBeenLastCalledWith({ normalizeTimestamps: false });
    for (const value of ['1', '10000']) {
      fireEvent.change(input, { target: { value } });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(onSettingsChange).toHaveBeenLastCalledWith({ maxComments: Number(value) });
    }
  });

  it('ignores invalid max comments input', () => {
    const settings = createSettings();
    const onSettingsChange = vi.fn();

    render(<BasicSettings settings={settings} onSettingsChange={onSettingsChange} />);

    fireEvent.change(screen.getByDisplayValue('100'), { target: { value: '' } });

    expect(onSettingsChange).not.toHaveBeenCalled();
  });
});

describe('CrawlingConfigEditor optional reply selector', () => {
  it('leaves expansion absent when replies are enabled and normalizes a cleared expansion selector', () => {
    const onChange = vi.fn();
    const initial: CrawlingConfig = {
      id: 'rule',
      domain: 'example.com',
      lastUpdated: 1,
      container: { selector: '.comments', type: 'css' },
      item: { selector: '.comment', type: 'css' },
      fields: [],
    };
    function Harness() {
      const [config, setConfig] = useState(initial);
      return (
        <CrawlingConfigEditor
          config={config}
          onChange={(next) => {
            onChange(next);
            setConfig(next);
          }}
          onSave={vi.fn()}
          onCancel={vi.fn()}
        />
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange.mock.calls[0][0].replies.expandBtn).toBeUndefined();
    const expansionInput = screen
      .getByText('options.crawlingConfigs.replyToggle')
      .closest('div')
      ?.querySelector('input');
    expect(expansionInput).toBeTruthy();
    fireEvent.change(expansionInput!, { target: { value: '.expand' } });
    expect(onChange.mock.lastCall?.[0].replies.expandBtn).toEqual({
      selector: '.expand',
      type: 'css',
    });
    fireEvent.change(expansionInput!, { target: { value: '   ' } });
    expect(onChange.mock.lastCall?.[0].replies.expandBtn).toBeUndefined();
  });
});

describe('AdvancedSettings', () => {
  const storageGetMock = vi.fn();
  const storageSetMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    storageGetMock.mockResolvedValue({ [STORAGE.LOG_LEVEL_KEY]: 'DEBUG' });
    storageSetMock.mockResolvedValue(undefined);
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: storageGetMock,
          set: storageSetMock,
        },
      },
      runtime: {
        sendMessage: vi.fn().mockResolvedValue({ success: true }),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('updates timeout, dom analysis config, developer mode, and log output level', async () => {
    const settings = createSettings({ developerMode: true });
    const onSettingsChange = vi.fn();

    render(<AdvancedSettings settings={settings} onSettingsChange={onSettingsChange} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(storageGetMock).toHaveBeenCalledWith(STORAGE.LOG_LEVEL_KEY);
    const logSelect = screen.getByRole('combobox') as HTMLSelectElement;
    expect(logSelect.value).toBe('DEBUG');

    await act(async () => {
      fireEvent.change(logSelect, { target: { value: 'WARN' } });
      await Promise.resolve();
    });
    expect(storageSetMock).toHaveBeenCalledWith({ [STORAGE.LOG_LEVEL_KEY]: 'WARN' });

    const numericInputs = screen.getAllByRole('spinbutton');
    fireEvent.change(numericInputs[0], { target: { value: '180' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        aiTimeout: 180000,
      }),
    );

    expect(numericInputs).toHaveLength(2);
    expect(screen.queryByText('options.initialDepth')).toBeNull();
    expect(screen.queryByText('options.expandDepth')).toBeNull();
    fireEvent.change(numericInputs[1], { target: { value: '12' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        domAnalysisConfig: expect.objectContaining({
          maxDepth: 12,
        }),
      }),
    );

    fireEvent.click(screen.getByLabelText('options.developerMode'));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        developerMode: false,
      }),
    );
  });

  it('falls back to default dom analysis values when config is missing', async () => {
    const settings = createSettings({
      domAnalysisConfig: undefined as unknown as Settings['domAnalysisConfig'],
    });
    const onSettingsChange = vi.fn();

    render(<AdvancedSettings settings={settings} onSettingsChange={onSettingsChange} />);
    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.change(screen.getByDisplayValue('25'), { target: { value: '6' } });
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        domAnalysisConfig: {
          maxDepth: 6,
        },
      }),
    );
  });

  it('ignores invalid advanced numeric input', async () => {
    const settings = createSettings();
    const onSettingsChange = vi.fn();

    render(<AdvancedSettings settings={settings} onSettingsChange={onSettingsChange} />);
    await act(async () => {
      await Promise.resolve();
    });

    for (const input of screen.getAllByRole('spinbutton')) {
      fireEvent.change(input, { target: { value: '' } });
    }

    expect(onSettingsChange).not.toHaveBeenCalled();
  });
});

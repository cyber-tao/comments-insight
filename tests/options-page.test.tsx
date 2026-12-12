/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Options from '../src/options/Options';

const useSettingsMock = vi.hoisted(() => vi.fn());
const useThemeMock = vi.hoisted(() => vi.fn());
const extensionApiMock = vi.hoisted(() => ({
  getCrawlingConfigUpdateState: vi.fn(),
}));

vi.mock('../src/utils/extension-api', () => ({
  ExtensionAPI: extensionApiMock,
}));

vi.mock('../src/options/hooks/useSettings', () => ({
  useSettings: useSettingsMock,
}));

vi.mock('../src/hooks/useTheme', () => ({
  useTheme: useThemeMock,
}));

vi.mock('../src/options/components/BasicSettings', () => ({
  BasicSettings: ({
    onThemeChange,
  }: {
    onThemeChange: (theme: 'light' | 'dark' | 'system') => void;
  }) => <button onClick={() => onThemeChange('dark')}>basic-settings</button>,
}));

vi.mock('../src/options/components/AIModelSettings', () => ({
  AIModelSettings: () => <div>ai-model-settings</div>,
}));

vi.mock('../src/options/components/AdvancedSettings', () => ({
  AdvancedSettings: () => <div>advanced-settings</div>,
}));

vi.mock('../src/options/components/ConfigSettings', () => ({
  ConfigSettings: ({
    initialDomain,
    initialAction,
  }: {
    initialDomain?: string | null;
    initialAction?: 'sync' | null;
  }) => (
    <div>
      {initialDomain
        ? `config-settings:${initialDomain}`
        : initialAction
          ? `config-settings:${initialAction}`
          : 'config-settings'}
    </div>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

function createSettingsState(overrides: Partial<ReturnType<typeof useSettingsMock>> = {}) {
  return {
    settings: {
      theme: 'system',
      aiModel: { model: 'gpt-4o-mini' },
    },
    saving: false,
    loading: false,
    loadError: null,
    hasExternalConflict: false,
    retryLoad: vi.fn(),
    reloadLatestSettings: vi.fn(),
    handleSettingsChange: vi.fn(),
    handleExport: vi.fn(),
    handleImport: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
    ToastContainer: () => <div>toast-container</div>,
    ...overrides,
  };
}

describe('Options', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/');
    useSettingsMock.mockReturnValue(createSettingsState());
    useThemeMock.mockReturnValue({ setTheme: vi.fn() });
    extensionApiMock.getCrawlingConfigUpdateState.mockResolvedValue(null);
  });

  it('shows loading state until settings are available', () => {
    useSettingsMock.mockReturnValue(createSettingsState({ settings: null }));

    render(<Options />);

    expect(screen.getByText('common.loading')).toBeTruthy();
    expect(screen.getByText('toast-container')).toBeTruthy();
  });

  it('shows an initial load error with a visible toast host and working retry action', () => {
    const retryLoad = vi.fn();
    useSettingsMock.mockReturnValue(
      createSettingsState({ settings: null, loadError: 'Storage unavailable', retryLoad }),
    );
    const { rerender } = render(<Options />);
    expect(screen.getByRole('alert').textContent).toContain('Storage unavailable');
    expect(screen.getByText('toast-container')).toBeTruthy();
    expect(screen.queryByText('common.loading')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'options.retryLoadSettings' }));
    expect(retryLoad).toHaveBeenCalledOnce();
    useSettingsMock.mockReturnValue(createSettingsState());
    rerender(<Options />);
    expect(screen.getByText('ai-model-settings')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an external conflict warning with reload action without replacing settings controls', () => {
    const reloadLatestSettings = vi.fn();
    useSettingsMock.mockReturnValue(
      createSettingsState({ hasExternalConflict: true, reloadLatestSettings }),
    );
    render(<Options />);
    expect(screen.getByRole('alert').textContent).toContain('options.settingsConflict');
    expect(screen.getByText('basic-settings')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.reloadPage' }));
    expect(reloadLatestSettings).toHaveBeenCalledOnce();
  });

  it('renders extension tab actions and delegates import/export/theme changes', () => {
    render(<Options />);

    const settingsState = useSettingsMock.mock.results[0]?.value;
    const themeState = useThemeMock.mock.results[0]?.value;

    expect(screen.getByText('toast-container')).toBeTruthy();
    expect(screen.getByText('basic-settings')).toBeTruthy();
    expect(screen.getByText('ai-model-settings')).toBeTruthy();
    expect(screen.getByText('advanced-settings')).toBeTruthy();

    const importInput = screen.getByLabelText('common.import');
    expect(importInput.classList.contains('hidden')).toBe(false);
    expect(importInput.tabIndex).toBe(0);
    fireEvent.change(importInput, {
      target: { files: [new File(['{}'], 'settings.json', { type: 'application/json' })] },
    });
    expect(settingsState.handleImport).toHaveBeenCalled();

    fireEvent.click(screen.getByText('common.export'));
    expect(settingsState.handleExport).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByText('basic-settings'));
    expect(themeState.setTheme).toHaveBeenCalledWith('dark');
  });

  it('exposes a persistent save error with an actionable retry', () => {
    const retrySave = vi.fn();
    useSettingsMock.mockReturnValue(createSettingsState({ saveError: 'Cannot save', retrySave }));
    render(<Options />);
    expect(screen.getByRole('alert').textContent).toContain('Cannot save');
    fireEvent.click(screen.getByRole('button', { name: 'options.retrySave' }));
    expect(retrySave).toHaveBeenCalledOnce();
  });

  it('prevents edits while a new settings source is being loaded', () => {
    useSettingsMock.mockReturnValue(createSettingsState({ editingLocked: true }));
    render(<Options />);
    expect(screen.getByText('basic-settings').matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('common.import').matches(':disabled')).toBe(true);
  });

  it('switches to crawling tab and shows saving indicator when active', () => {
    useSettingsMock.mockReturnValue(createSettingsState({ saving: true }));

    render(<Options />);

    fireEvent.click(screen.getByText('options.crawlingConfigs.title'));

    expect(screen.getByText('config-settings')).toBeTruthy();
    expect(screen.getByText('options.saving')).toBeTruthy();
  });

  it('opens crawling tab and forwards domain query param on deep link', () => {
    window.history.replaceState(null, '', '/?tab=crawling&domain=example.com');

    render(<Options />);

    expect(screen.getByText('config-settings:example.com')).toBeTruthy();
  });

  it('opens crawling tab on action=sync deep link and renders pending update badge count', async () => {
    window.history.replaceState(null, '', '/?tab=crawling&action=sync');
    extensionApiMock.getCrawlingConfigUpdateState.mockResolvedValueOnce({
      hasUpdate: true,
      summary: { addedDomains: ['bilibili.com'], updatedDomains: ['youtube.com'], totalChanges: 2 },
    });

    render(<Options />);

    expect(screen.getByText('config-settings:sync')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('2')).toBeTruthy();
    });
  });
});

/**
 * @vitest-environment jsdom
 */

import { render, fireEvent, screen, waitFor, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Popup from '../src/popup/Popup';
import { PATHS } from '../src/config/constants';

const extensionApiMock = vi.hoisted(() => ({
  getHistoryItem: vi.fn(),
  getSettings: vi.fn(),
  getCrawlingConfigUpdateState: vi.fn(),
  dismissCrawlingConfigUpdate: vi.fn(),
}));

const i18nMock = vi.hoisted(() => ({
  changeLanguage: vi.fn(),
  t: vi.fn((key: string) => key),
}));

const loggerMock = vi.hoisted(() => ({
  error: vi.fn(),
}));

const usePageInfoMock = vi.hoisted(() => vi.fn());
const useTaskMock = vi.hoisted(() => vi.fn());

vi.mock('../src/utils/extension-api', () => ({
  ExtensionAPI: extensionApiMock,
}));

vi.mock('../src/utils/i18n', () => ({
  default: i18nMock,
  changeLanguage: i18nMock.changeLanguage,
  t: i18nMock.t ?? ((key: string) => key),
}));

vi.mock('../src/utils/logger', () => ({
  Logger: loggerMock,
}));

vi.mock('../src/hooks/useTheme', () => ({
  useTheme: vi.fn(),
}));

vi.mock('../src/popup/hooks/usePageInfo', () => ({
  usePageInfo: usePageInfoMock,
}));

vi.mock('../src/popup/hooks/useTask', () => ({
  useTask: useTaskMock,
}));

vi.mock('../src/popup/components/Header', () => ({
  Header: ({
    version,
    aiModelName,
    developerMode,
    onOpenSettings,
    onOpenLogs,
  }: {
    version: string;
    aiModelName: string;
    developerMode: boolean;
    onOpenSettings: () => void;
    onOpenLogs: () => void;
  }) => (
    <div>
      <div>
        header:{version}:{aiModelName}:{developerMode ? 'dev' : 'nodev'}
      </div>
      <button onClick={onOpenSettings}>open-settings</button>
      <button onClick={onOpenLogs}>open-logs</button>
    </div>
  ),
}));

vi.mock('../src/popup/components/PageStatus', () => ({
  PageStatus: ({
    pageInfo,
    pageStatus,
  }: {
    pageInfo: { url: string } | null;
    pageStatus: { extracted: boolean };
  }) => (
    <div>
      status:{pageInfo?.url ?? 'none'}:{pageStatus.extracted ? 'extracted' : 'idle'}
    </div>
  ),
}));

vi.mock('../src/popup/components/ActionButtons', () => ({
  ActionButtons: ({
    onExtract,
    onGenerateConfig,
    onAnalyze,
    onCancel,
    onOpenHistory,
  }: {
    onExtract: () => void;
    onGenerateConfig: () => void;
    onAnalyze: () => void;
    onCancel: (taskId: string) => void;
    onOpenHistory: () => void;
  }) => (
    <div>
      <button onClick={onExtract}>extract</button>
      <button onClick={onGenerateConfig}>config</button>
      <button onClick={onAnalyze}>analyze</button>
      <button onClick={() => onCancel('task-1')}>cancel</button>
      <button onClick={onOpenHistory}>open-history</button>
    </div>
  ),
}));

vi.mock('../src/popup/components/SelectorTester', () => ({
  SelectorTester: () => <div>selector-tester</div>,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.stubGlobal('chrome', {
  runtime: {
    getManifest: vi.fn(),
    getURL: vi.fn(),
  },
  tabs: {
    create: vi.fn(),
    query: vi.fn(),
  },
});

const windowCloseMock = vi.fn();
Object.defineProperty(window, 'close', {
  configurable: true,
  value: windowCloseMock,
});

describe('Popup', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(chrome.runtime.getManifest).mockReturnValue({
      version: '1.2.3',
    } as chrome.runtime.Manifest);
    vi.mocked(chrome.runtime.getURL).mockImplementation(
      (path: string) => `chrome-extension://${path}`,
    );
    (chrome.tabs.query as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 7, url: 'https://example.com/video' } as chrome.tabs.Tab,
    ]);
    usePageInfoMock.mockReturnValue({
      loading: false,
      pageInfo: {
        url: 'https://example.com/video',
        title: 'Video Title',
        domain: 'example.com',
      },
      pageStatus: {
        extracted: true,
        analyzed: false,
        historyId: 'history-1',
      },
      loadPageInfo: vi.fn().mockResolvedValue({
        url: 'https://example.com/video',
        title: 'Video Title',
        domain: 'example.com',
      }),
      refreshPageStatus: vi.fn().mockResolvedValue(undefined),
    });
    useTaskMock.mockReturnValue({
      currentTask: null,
      cancelTask: vi.fn().mockResolvedValue(undefined),
      loadCurrentTask: vi.fn().mockResolvedValue(undefined),
      startAnalysis: vi.fn().mockResolvedValue('task-analysis'),
      startConfigGeneration: vi.fn().mockResolvedValue('task-config'),
      startExtraction: vi.fn().mockResolvedValue('task-extract'),
    });
    extensionApiMock.getSettings.mockResolvedValue({
      language: 'en-US',
      developerMode: true,
      aiModel: { apiUrl: 'https://example.test/v1', model: 'gpt-4o-mini' },
    });
    extensionApiMock.getCrawlingConfigUpdateState.mockResolvedValue({
      hasUpdate: false,
      summary: { addedDomains: [], updatedDomains: [], totalChanges: 0 },
    });
    extensionApiMock.dismissCrawlingConfigUpdate.mockResolvedValue({
      hasUpdate: false,
      summary: { addedDomains: [], updatedDomains: [], totalChanges: 0 },
    });
  });

  it('shows loading state when page info is still loading', async () => {
    usePageInfoMock.mockReturnValue({
      loading: true,
      pageInfo: null,
      pageStatus: { extracted: false, analyzed: false },
      loadPageInfo: vi.fn(),
      refreshPageStatus: vi.fn(),
    });

    await act(async () => {
      render(<Popup />);
      await Promise.resolve();
    });

    expect(screen.getByText('common.loading')).toBeTruthy();
  });

  it('initializes popup state and renders developer tools when enabled', async () => {
    render(<Popup />);

    await waitFor(() => {
      expect(extensionApiMock.getSettings).toHaveBeenCalledOnce();
      expect(i18nMock.changeLanguage).toHaveBeenCalledWith('en-US');
      expect(screen.getByText('header:1.2.3:gpt-4o-mini:dev')).toBeTruthy();
      expect(screen.getByText('selector-tester')).toBeTruthy();
    });

    const pageInfoHook = usePageInfoMock.mock.results[0]?.value;
    const taskHook = useTaskMock.mock.results[0]?.value;
    expect(pageInfoHook.loadPageInfo).toHaveBeenCalledOnce();
    expect(taskHook.loadCurrentTask).toHaveBeenCalledWith('https://example.com/video', 7);
    expect(screen.getByText('status:https://example.com/video:extracted')).toBeTruthy();
  });

  it('dispatches extract, config, analyze, cancel and open actions', async () => {
    render(<Popup />);

    const taskHook = useTaskMock.mock.results[0]?.value;

    await waitFor(() => {
      expect(extensionApiMock.getSettings).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByText('extract'));
    expect(taskHook.startExtraction).toHaveBeenCalledWith('https://example.com/video');

    fireEvent.click(screen.getByText('config'));
    expect(taskHook.startConfigGeneration).toHaveBeenCalledWith('https://example.com/video');

    fireEvent.click(screen.getByText('analyze'));
    await waitFor(() => {
      expect(extensionApiMock.getHistoryItem).not.toHaveBeenCalled();
      expect(taskHook.startAnalysis).toHaveBeenCalledWith('history-1', {
        url: 'https://example.com/video',
      });
    });

    fireEvent.click(screen.getByText('cancel'));
    expect(taskHook.cancelTask).toHaveBeenCalledWith('task-1');

    fireEvent.click(screen.getByText('open-history'));
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: `chrome-extension://${PATHS.HISTORY_PAGE}`,
    });

    fireEvent.click(screen.getByText('open-settings'));
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: `chrome-extension://${PATHS.OPTIONS_PAGE}`,
    });

    fireEvent.click(screen.getByText('open-logs'));
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: `chrome-extension://${PATHS.LOGS_PAGE}`,
    });

    await waitFor(() => {
      expect(windowCloseMock).toHaveBeenCalledTimes(3);
    });
  });

  it('surfaces analysis start failures as a toast instead of failing silently', async () => {
    render(<Popup />);
    useTaskMock.mock.results[0].value.startAnalysis.mockRejectedValue(new Error('history failed'));

    fireEvent.click(screen.getByText('analyze'));

    await waitFor(() => {
      expect(loggerMock.error).toHaveBeenCalledWith('[Popup] Failed to start analysis', {
        error: expect.any(Error),
      });
    });

    // The mocked translator echoes the key; the toast proves the failure
    // surfaced to the UI instead of being swallowed.
    await waitFor(() => {
      expect(screen.queryByText(/popup.analysisStartFailed|history failed/)).not.toBeNull();
    });

    const taskHook = useTaskMock.mock.results[0]?.value;
    expect(taskHook.startAnalysis).toHaveBeenCalledOnce();
  });

  it.each([
    ['extract', 'startExtraction', 'popup.extractionStartFailed'],
    ['config', 'startConfigGeneration', 'popup.configStartFailed'],
  ])('surfaces %s startup failures in a toast', async (button, method, key) => {
    render(<Popup />);
    const taskHook = useTaskMock.mock.results[0]?.value;
    taskHook[method].mockRejectedValueOnce(new Error('Startup failed'));
    fireEvent.click(screen.getByText(button));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(key));
  });

  it('reports cancellation failures and refreshes the task status', async () => {
    render(<Popup />);
    const taskHook = useTaskMock.mock.results[0].value;
    await waitFor(() => expect(taskHook.loadCurrentTask).toHaveBeenCalledOnce());
    taskHook.cancelTask.mockRejectedValueOnce(new Error('Already saving'));
    fireEvent.click(screen.getByText('cancel'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('popup.cancelFailed'),
    );
    expect(taskHook.loadCurrentTask).toHaveBeenCalledTimes(2);
  });

  it('displays crawling config update banner, navigates to sync preview, and dismisses', async () => {
    extensionApiMock.getCrawlingConfigUpdateState.mockResolvedValueOnce({
      hasUpdate: true,
      summary: { addedDomains: ['bilibili.com'], updatedDomains: ['youtube.com'], totalChanges: 2 },
    });

    render(<Popup />);

    await waitFor(() => {
      expect(screen.getByText('popup.configUpdateAvailable')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('popup.reviewConfigUpdates'));
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: `chrome-extension://${PATHS.OPTIONS_PAGE}?tab=crawling&action=sync`,
    });

    fireEvent.click(screen.getByLabelText('popup.dismissConfigUpdate'));
    expect(extensionApiMock.dismissCrawlingConfigUpdate).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByText('popup.configUpdateAvailable')).toBeNull();
    });
  });
});

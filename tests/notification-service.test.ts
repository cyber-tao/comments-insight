import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationService } from '../src/background/NotificationService';
import { LANGUAGES } from '../src/config/constants/ui';
import i18n, { changeLanguage } from '../src/utils/i18n';

const mockNotificationCreate = vi.fn().mockResolvedValue(undefined);
const mockNotificationClear = vi.fn().mockResolvedValue(undefined);
const mockOnClicked = { addListener: vi.fn() };
const mockOnButtonClicked = { addListener: vi.fn() };
const mockTabsCreate = vi.fn().mockResolvedValue({});
const mockRuntimeGetURL = vi.fn((path: string) => `chrome-extension://id/${path}`);

vi.stubGlobal('chrome', {
  notifications: {
    create: mockNotificationCreate,
    clear: mockNotificationClear,
    onClicked: mockOnClicked,
    onButtonClicked: mockOnButtonClicked,
  },
  tabs: {
    create: mockTabsCreate,
  },
  runtime: {
    getURL: mockRuntimeGetURL,
  },
});

vi.mock('../src/utils/logger', () => ({
  Logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('NotificationService', () => {
  let notificationService: NotificationService;

  beforeEach(() => {
    vi.clearAllMocks();
    notificationService = new NotificationService();
  });

  describe('showTaskCompleted', () => {
    it.each(LANGUAGES.SUPPORTED.map(({ code }) => code))(
      'renders an extraction notification in %s',
      async (locale) => {
        const previousLanguage = i18n.language;
        await changeLanguage(locale);
        try {
          const title = 'Synthetic discussion';
          const catalog = i18n.getResourceBundle(locale, 'translation');
          const comments = catalog.notification.commentsCount.replace('{{count}}', '3');
          const expected = catalog.notification.extractionCompleted
            .replace('{{title}}', title)
            .replace('{{comments}}', comments);

          await notificationService.showTaskCompleted('extract', title, 3);

          expect(mockNotificationCreate).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
              iconUrl: 'chrome-extension://id/icons/icon-48.png',
              title: catalog.common.appName,
              message: expected,
              buttons: [
                { title: catalog.notification.viewResults },
                { title: catalog.notification.dismiss },
              ],
            }),
          );
        } finally {
          await changeLanguage(previousLanguage);
        }
      },
    );

    it('should create notification for extraction completion', async () => {
      await notificationService.showTaskCompleted('extract', 'Test Post', 10);

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.stringContaining('task_completed_'),
        expect.objectContaining({
          type: 'basic',
          iconUrl: 'chrome-extension://id/icons/icon-48.png',
          title: expect.any(String),
          requireInteraction: false,
        }),
      );
    });

    it('should create notification for analysis completion', async () => {
      await notificationService.showTaskCompleted('analyze', 'Test Post', 5);

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.stringContaining('task_completed_'),
        expect.objectContaining({
          type: 'basic',
          iconUrl: 'chrome-extension://id/icons/icon-48.png',
          requireInteraction: false,
        }),
      );
    });

    it('should create notification for config generation completion', async () => {
      await notificationService.showTaskCompleted('config', 'Test Post');

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.stringContaining('task_completed_'),
        expect.objectContaining({
          iconUrl: 'chrome-extension://id/icons/icon-48.png',
          message: expect.any(String),
          requireInteraction: false,
        }),
      );
    });

    it('should truncate long titles', async () => {
      const longTitle = 'A'.repeat(100);
      await notificationService.showTaskCompleted('extract', longTitle);

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          message: expect.stringContaining('...'),
        }),
      );
    });
  });

  describe('showTaskFailed', () => {
    it('should create error notification for extraction failure', async () => {
      await notificationService.showTaskFailed('extract', 'Network error');

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.stringContaining('task_failed_'),
        expect.objectContaining({
          iconUrl: 'chrome-extension://id/icons/icon-48.png',
          requireInteraction: false,
        }),
      );
    });

    it('should create error notification for analysis failure', async () => {
      await notificationService.showTaskFailed('analyze', 'API error');

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          requireInteraction: false,
        }),
      );
    });

    it('should create error notification for config generation failure', async () => {
      await notificationService.showTaskFailed('config', 'Invalid selectors');

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          message: expect.any(String),
          requireInteraction: false,
        }),
      );
    });
  });

  describe('setupNotificationHandlers', () => {
    it('should register click handlers', () => {
      notificationService.setupNotificationHandlers();

      expect(mockOnClicked.addListener).toHaveBeenCalledWith(expect.any(Function));
      expect(mockOnButtonClicked.addListener).toHaveBeenCalledWith(expect.any(Function));
    });

    it('should open history page on notification click', () => {
      notificationService.setupNotificationHandlers();

      const clickHandler = mockOnClicked.addListener.mock.calls[0][0];
      clickHandler('task_completed_123');

      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: expect.stringContaining('history'),
      });
      expect(mockNotificationClear).toHaveBeenCalledWith('task_completed_123');
    });

    it('should open history page on View Results button click', () => {
      notificationService.setupNotificationHandlers();

      const buttonHandler = mockOnButtonClicked.addListener.mock.calls[0][0];
      buttonHandler('task_completed_123', 0);

      expect(mockTabsCreate).toHaveBeenCalled();
      expect(mockNotificationClear).toHaveBeenCalledWith('task_completed_123');
    });

    it('should only clear notification on Dismiss button click', () => {
      notificationService.setupNotificationHandlers();

      const buttonHandler = mockOnButtonClicked.addListener.mock.calls[0][0];
      buttonHandler('task_completed_123', 1);

      expect(mockTabsCreate).not.toHaveBeenCalled();
      expect(mockNotificationClear).toHaveBeenCalledWith('task_completed_123');
    });

    it.each([
      {
        name: 'config notification opens crawling options for the generated domain',
        taskType: 'config' as const,
        target: { configDomain: 'example.com' },
        expectedSuffix: 'src/options/index.html?tab=crawling&domain=example.com',
      },
      {
        name: 'extract notification opens the extracted item on comments tab',
        taskType: 'extract' as const,
        target: { historyId: 'history_1', historyTab: 'comments' as const },
        expectedSuffix: 'src/history/index.html?id=history_1&tab=comments',
      },
      {
        name: 'analyze notification opens the analyzed item on analysis tab',
        taskType: 'analyze' as const,
        target: { historyId: 'history_2', historyTab: 'analysis' as const },
        expectedSuffix: 'src/history/index.html?id=history_2&tab=analysis',
      },
      {
        name: 'dynamic report notification opens the item on dynamic tab',
        taskType: 'analyze' as const,
        target: { historyId: 'history_3', historyTab: 'dynamic' as const },
        expectedSuffix: 'src/history/index.html?id=history_3&tab=dynamic',
      },
    ])('$name', async ({ taskType, target, expectedSuffix }) => {
      await notificationService.showTaskCompleted(taskType, 'Test Post', 5, target);
      const createdId = mockNotificationCreate.mock.calls[0][0] as string;

      notificationService.setupNotificationHandlers();
      const clickHandler = mockOnClicked.addListener.mock.calls[0][0];
      const buttonHandler = mockOnButtonClicked.addListener.mock.calls[0][0];

      clickHandler(createdId);
      buttonHandler(createdId, 0);

      expect(mockTabsCreate).toHaveBeenNthCalledWith(1, {
        url: `chrome-extension://id/${expectedSuffix}`,
      });
      expect(mockTabsCreate).toHaveBeenNthCalledWith(2, {
        url: `chrome-extension://id/${expectedSuffix}`,
      });
    });

    it('catches tab creation and notification clear rejections cleanly', async () => {
      mockTabsCreate.mockRejectedValueOnce(new Error('No window'));
      mockNotificationClear.mockRejectedValueOnce(new Error('Already closed'));

      notificationService.setupNotificationHandlers();
      const clickHandler = mockOnClicked.addListener.mock.calls[0][0];

      clickHandler('task_completed_err::src/history/index.html');
      await Promise.resolve();
      await Promise.resolve();

      expect(mockTabsCreate).toHaveBeenCalledOnce();
      expect(mockNotificationClear).toHaveBeenCalledWith(
        'task_completed_err::src/history/index.html',
      );
    });
  });

  describe('showCrawlingConfigUpdateAvailable', () => {
    it('creates a deep-linked update notification and navigates to crawling sync preview on click', async () => {
      await notificationService.showCrawlingConfigUpdateAvailable({
        addedDomains: ['bilibili.com'],
        updatedDomains: ['youtube.com'],
        totalChanges: 2,
      });

      expect(mockNotificationCreate).toHaveBeenCalledWith(
        'config_update_available::src/options/index.html?tab=crawling&action=sync',
        expect.objectContaining({
          type: 'basic',
          iconUrl: 'chrome-extension://id/icons/icon-48.png',
          buttons: expect.any(Array),
        }),
      );

      const createdId = mockNotificationCreate.mock.calls[0][0] as string;
      notificationService.setupNotificationHandlers();
      const clickHandler = mockOnClicked.addListener.mock.calls[0][0];
      const buttonHandler = mockOnButtonClicked.addListener.mock.calls[0][0];

      clickHandler(createdId);
      buttonHandler(createdId, 0);
      buttonHandler(createdId, 1);

      expect(mockTabsCreate).toHaveBeenCalledTimes(2);
      expect(mockTabsCreate).toHaveBeenNthCalledWith(1, {
        url: 'chrome-extension://id/src/options/index.html?tab=crawling&action=sync',
      });
      expect(mockNotificationClear).toHaveBeenCalledTimes(3);
    });
  });
});

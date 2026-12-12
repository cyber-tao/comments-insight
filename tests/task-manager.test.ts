import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskManager } from '../src/background/TaskManager';
import { AI, STORAGE, TASK, TIMING } from '../src/config/constants';
import { ErrorCode, ExtensionError } from '../src/utils/error-types';

const mockSendMessage = vi.fn().mockResolvedValue(undefined);
const mockGetPlatformInfo = vi.fn().mockResolvedValue({});
const mockStorageGet = vi.fn().mockResolvedValue({});
const mockStorageSet = vi.fn().mockResolvedValue(undefined);

vi.stubGlobal('chrome', {
  runtime: {
    sendMessage: mockSendMessage,
    getPlatformInfo: mockGetPlatformInfo,
  },
  storage: {
    local: {
      get: mockStorageGet,
      set: mockStorageSet,
    },
  },
});

const loggerMock = vi.hoisted(() => ({
  info: vi.fn(),
  debug: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../src/utils/logger', () => ({
  Logger: loggerMock,
}));

const mockNotificationService = {
  showTaskCompleted: vi.fn(),
  showTaskFailed: vi.fn(),
  setupNotificationHandlers: vi.fn(),
};

vi.mock('../src/background/NotificationService', () => ({
  NotificationService: vi.fn().mockImplementation(() => mockNotificationService),
}));

describe('TaskManager', () => {
  let taskManager: TaskManager;

  beforeEach(() => {
    vi.clearAllMocks();
    mockStorageGet.mockResolvedValue({});
    mockStorageSet.mockResolvedValue(undefined);
    taskManager = new TaskManager(mockNotificationService as any);
  });

  describe('initialize', () => {
    it('should propagate task-state storage failures', async () => {
      mockStorageGet.mockRejectedValueOnce(new Error('storage unavailable'));
      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });

      await expect(persistentTaskManager.initialize()).rejects.toThrow('storage unavailable');
    });

    it('should mark persisted running and pending tasks as interrupted', async () => {
      const now = Date.now();
      let finishSave!: () => void;
      const save = new Promise<void>((resolve) => {
        finishSave = resolve;
      });
      mockStorageSet.mockReturnValueOnce(save);
      mockStorageGet.mockResolvedValue({
        [STORAGE.TASK_STATE_KEY]: {
          tasks: [
            {
              id: 'task_running',
              type: 'analyze',
              status: 'running',
              url: 'https://example.com/a',
              platform: 'Generic',
              progress: 42,
              startTime: now - 1000,
              tokensUsed: 0,
              detailedProgress: {
                stage: 'extracting',
                current: 42,
                total: 100,
                estimatedTimeRemaining: 5,
              },
            },
            {
              id: 'task_pending',
              type: 'extract',
              status: 'pending',
              url: 'https://example.com/b',
              platform: 'Generic',
              progress: 0,
              startTime: now - 500,
              tokensUsed: 0,
            },
          ],
          queue: ['task_running', 'task_pending'],
          currentTaskId: 'task_running',
          savedAt: now - 100,
        },
      });

      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });
      const initialized = persistentTaskManager.initialize();
      await vi.waitFor(() => expect(mockStorageSet).toHaveBeenCalledOnce());
      expect(mockNotificationService.showTaskFailed).not.toHaveBeenCalled();
      finishSave();
      await initialized;

      const runningTask = persistentTaskManager.getTask('task_running');
      const pendingTask = persistentTaskManager.getTask('task_pending');

      expect(runningTask?.status).toBe('failed');
      expect(runningTask?.error).toBeTruthy();
      expect(runningTask?.message).toBe(runningTask?.error);
      expect(runningTask?.detailedProgress).toBeUndefined();
      expect(runningTask?.endTime).toBeTypeOf('number');

      expect(pendingTask?.status).toBe('failed');
      expect(pendingTask?.error).toBeTruthy();
      expect(mockNotificationService.showTaskFailed).toHaveBeenCalledExactlyOnceWith(
        'analyze',
        runningTask?.error,
      );
      expect(mockSendMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ payload: runningTask }),
      );

      expect(mockStorageSet).toHaveBeenCalledWith({
        [STORAGE.TASK_STATE_KEY]: expect.objectContaining({
          queue: [],
          currentTaskId: null,
        }),
      });

      mockStorageGet.mockResolvedValue(mockStorageSet.mock.lastCall?.[0]);
      await persistentTaskManager.initialize();
      expect(mockNotificationService.showTaskFailed).toHaveBeenCalledOnce();
    });

    it('should allow interrupted task to be recovered for late completion', async () => {
      const now = Date.now();
      mockStorageGet.mockResolvedValue({
        [STORAGE.TASK_STATE_KEY]: {
          tasks: [
            {
              id: 'task_running',
              type: 'extract',
              status: 'running',
              url: 'https://example.com/a',
              platform: 'Generic',
              progress: 42,
              startTime: now - 1000,
              tokensUsed: 0,
            },
          ],
          queue: ['task_running'],
          currentTaskId: 'task_running',
          savedAt: now - 100,
        },
      });

      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });
      await persistentTaskManager.initialize();

      const recovered = persistentTaskManager.recoverInterruptedTask('task_running');

      expect(recovered?.status).toBe('running');
      expect(recovered?.error).toBeUndefined();
      expect(recovered?.endTime).toBeUndefined();
    });

    it('recovers interrupted tasks via the flag even after the UI language changed', async () => {
      const now = Date.now();
      mockStorageGet.mockResolvedValue({
        [STORAGE.TASK_STATE_KEY]: {
          tasks: [
            {
              id: 'task_interrupted',
              type: 'extract',
              status: 'failed',
              url: 'https://example.com/a',
              platform: 'Generic',
              progress: 42,
              startTime: now - 1000,
              endTime: now - 500,
              tokensUsed: 0,
              interruptedByRestart: true,
              // Error text written in another locale; must not matter anymore.
              error: 'タスクはサービスワーカーの再起動によって中断されました',
            },
          ],
          queue: [],
          currentTaskId: null,
          savedAt: now - 100,
        },
      });

      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });
      await persistentTaskManager.initialize();

      const recovered = persistentTaskManager.recoverInterruptedTask('task_interrupted');

      expect(recovered?.status).toBe('running');
      expect(recovered?.error).toBeUndefined();
      expect(recovered?.interruptedByRestart).toBeUndefined();
    });

    it.each(['complete', 'fail', 'cancel'] as const)(
      'keeps the newer running slot when a recovered task will %s',
      async (ending) => {
        const now = Date.now();
        mockStorageGet.mockResolvedValueOnce({
          [STORAGE.TASK_STATE_KEY]: {
            tasks: [
              {
                id: 'task_restored',
                type: 'extract',
                status: 'running',
                url: 'https://example.com/restored',
                platform: 'Generic',
                progress: 50,
                startTime: now - 1000,
                tokensUsed: 0,
              },
            ],
            queue: [],
            currentTaskId: 'task_restored',
            savedAt: now - 100,
          },
        });
        const manager = new TaskManager(mockNotificationService as any, {
          enablePersistence: true,
        });
        await manager.initialize();
        const activeId = manager.createTask('extract', 'https://example.com/new', 'Generic');
        await manager.startTask(activeId);
        manager.recoverInterruptedTask('task_restored');
        const signal = manager.getAbortSignal('task_restored');
        expect(signal).toBeInstanceOf(AbortSignal);
        await vi.waitFor(() => {
          const calls = mockStorageSet.mock.calls;
          expect(calls[calls.length - 1][0][STORAGE.TASK_STATE_KEY].currentTaskId).toBe(activeId);
        });

        if (ending === 'complete') manager.completeTask('task_restored', {});
        if (ending === 'fail') manager.failTask('task_restored', 'Restored failure');
        if (ending === 'cancel') manager.cancelTask('task_restored');
        expect(signal?.aborted).toBe(ending === 'cancel');
        const queuedId = manager.createTask('analyze', 'https://example.com/queued', 'Generic');
        const executor = vi.fn().mockResolvedValue({});
        manager.setExecutor(queuedId, executor);
        await vi.waitFor(() => {
          const calls = mockStorageSet.mock.calls;
          expect(calls[calls.length - 1][0][STORAGE.TASK_STATE_KEY].currentTaskId).toBe(activeId);
        });
        expect(executor).not.toHaveBeenCalled();
        expect(manager.getTask(queuedId)?.status).toBe('pending');

        manager.completeTask(activeId, {});
        await vi.waitFor(() => expect(manager.getTask(queuedId)?.status).toBe('completed'));
      },
    );

    it('should normalize malformed persisted state instead of crashing', async () => {
      mockStorageGet.mockResolvedValue({
        [STORAGE.TASK_STATE_KEY]: {
          tasks: [{ id: 'broken-task' }, null, 'invalid'],
          queue: ['task_a', 123, null],
          currentTaskId: 456,
          savedAt: 'invalid',
        },
      });

      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });

      await expect(persistentTaskManager.initialize()).resolves.toBeUndefined();
      expect(persistentTaskManager.getAllTasks()).toHaveLength(0);
      expect(mockStorageSet).toHaveBeenCalledWith({
        [STORAGE.TASK_STATE_KEY]: expect.objectContaining({
          tasks: [],
          queue: [],
          currentTaskId: null,
        }),
      });
    });

    it('should drop tasks with invalid nested progress payloads', async () => {
      const now = Date.now();
      mockStorageGet.mockResolvedValue({
        [STORAGE.TASK_STATE_KEY]: {
          tasks: [
            {
              id: 'task_valid',
              type: 'extract',
              status: 'completed',
              url: 'https://example.com/ok',
              platform: 'Generic',
              progress: 100,
              startTime: now - 1000,
              endTime: now,
              tokensUsed: 3,
            },
            {
              id: 'task_invalid',
              type: 'extract',
              status: 'running',
              url: 'https://example.com/bad',
              platform: 'Generic',
              progress: 50,
              startTime: now - 500,
              tokensUsed: 1,
              detailedProgress: {
                stage: 'extracting',
                current: 'bad',
                total: 10,
                estimatedTimeRemaining: 5,
              },
            },
          ],
          queue: ['task_valid', 'task_invalid'],
          currentTaskId: 'task_invalid',
          savedAt: now,
        },
      });

      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });
      await persistentTaskManager.initialize();

      expect(persistentTaskManager.getTask('task_valid')).toBeDefined();
      expect(persistentTaskManager.getTask('task_invalid')).toBeUndefined();
    });
  });

  describe('createTask', () => {
    it('should create a task with correct initial state', () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');

      expect(taskId).toMatch(/^task_/);

      const task = taskManager.getTask(taskId);
      expect(task).toBeDefined();
      expect(task?.type).toBe('extract');
      expect(task?.url).toBe('https://example.com');
      expect(task?.platform).toBe('Generic');
      expect(task?.status).toBe('pending');
      expect(task?.progress).toBe(0);
    });

    it('should create unique crypto-backed task ids', () => {
      const taskId1 = taskManager.createTask('extract', 'https://a.com', 'Generic');
      const taskId2 = taskManager.createTask('extract', 'https://b.com', 'Generic');

      expect(taskId1).toMatch(/^task_/);
      expect(taskId2).toMatch(/^task_/);
      expect(taskId1).not.toBe(taskId2);
    });

    it('should create multiple tasks', () => {
      const taskId1 = taskManager.createTask('extract', 'https://a.com', 'YouTube');
      const taskId2 = taskManager.createTask('analyze', 'https://b.com', 'Twitter');

      expect(taskId1).not.toBe(taskId2);
      expect(taskManager.getAllTasks()).toHaveLength(2);
    });

    it('should warn when task update notifications fail unexpectedly', async () => {
      mockSendMessage.mockRejectedValueOnce(new Error('unexpected failure'));

      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      await vi.waitFor(() => {
        expect(loggerMock.warn).toHaveBeenCalledWith('[TaskManager] Failed to notify task update', {
          taskId: expect.stringMatching(/^task_/),
          error: 'unexpected failure',
        });
      });
    });
  });

  describe('startTask', () => {
    it('should start a pending task', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');

      await taskManager.startTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('running');
    });

    it('should throw error for non-existent task', async () => {
      await expect(taskManager.startTask('non-existent')).rejects.toThrow('Task not found');
    });

    it('should not restart completed task', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);
      taskManager.completeTask(taskId, { commentsCount: 10 });

      await taskManager.startTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('completed');
    });

    it('should be idempotent for running tasks', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      await taskManager.startTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('running');
    });
  });

  describe('updateTaskProgress', () => {
    it('should update progress within bounds', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.updateTaskProgress(taskId, 50, 'Halfway done');

      const task = taskManager.getTask(taskId);
      expect(task?.progress).toBe(50);
      expect(task?.message).toBe('Halfway done');
    });

    it('should clamp progress to 0-100', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.updateTaskProgress(taskId, 150);
      expect(taskManager.getTask(taskId)?.progress).toBe(100);

      taskManager.updateTaskProgress(taskId, -50);
      expect(taskManager.getTask(taskId)?.progress).toBe(0);
    });

    it('should ignore updates for non-existent tasks', () => {
      expect(() => taskManager.updateTaskProgress('non-existent', 50)).not.toThrow();
    });

    it('should ignore late progress updates for completed tasks', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);
      taskManager.completeTask(taskId, { commentsCount: 5 });

      taskManager.updateTaskProgress(taskId, 25, 'late update');

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('completed');
      expect(task?.progress).toBe(100);
      expect(task?.message).not.toBe('late update');
    });

    it('should ignore late detailed progress updates for failed tasks', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);
      taskManager.failTask(taskId, 'Network error');

      taskManager.updateDetailedProgress(taskId, {
        stage: 'extracting',
        current: 5,
        total: 10,
      });

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('failed');
      expect(task?.detailedProgress).toBeUndefined();
    });

    it('should keep estimated time finite when elapsed time is not positive', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task).toBeDefined();
      task!.startTime = Date.now() + 1000;

      taskManager.updateDetailedProgress(taskId, {
        stage: 'extracting',
        current: 5,
        total: 10,
      });

      const estimatedTimeRemaining =
        taskManager.getTask(taskId)?.detailedProgress?.estimatedTimeRemaining;
      expect(estimatedTimeRemaining).toBe(-1);
    });

    it('keeps progress monotonic across the full handleStartAnalysis call sequence', async () => {
      const taskId = taskManager.createTask('analyze', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      // Mirror the real handleStartAnalysis sequence: stream progress up to
      // completion, then the dynamic-report phase in the generating range.
      const sequence: Array<{
        stage: 'analyzing' | 'generating' | 'complete';
        current: number;
        total: number;
      }> = [
        { stage: 'analyzing', current: 0, total: 100 },
        { stage: 'analyzing', current: 30, total: 100 },
        { stage: 'analyzing', current: 100, total: 100 },
        { stage: 'generating', current: 0, total: 100 },
        { stage: 'generating', current: 50, total: 100 },
        { stage: 'generating', current: 100, total: 100 },
        { stage: 'complete', current: 100, total: 100 },
      ];

      const observed: number[] = [];
      for (const update of sequence) {
        taskManager.updateDetailedProgress(taskId, update);
        observed.push(taskManager.getTask(taskId)!.progress);
      }

      for (let i = 1; i < observed.length; i++) {
        expect(observed[i]).toBeGreaterThanOrEqual(observed[i - 1]);
      }
      expect(observed[observed.length - 1]).toBe(100);
    });

    it('maps extract scrolling and expanding into the extracting range to avoid percent jitter', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.updateDetailedProgress(taskId, {
        stage: 'extracting',
        current: 10,
        total: 100,
      });
      const extractingPercent = taskManager.getTask(taskId)!.progress;

      taskManager.updateDetailedProgress(taskId, {
        stage: 'scrolling',
        current: 10,
        total: 100,
      });
      const scrollingPercent = taskManager.getTask(taskId)!.progress;

      taskManager.updateDetailedProgress(taskId, {
        stage: 'expanding',
        current: 10,
        total: 100,
      });
      const expandingPercent = taskManager.getTask(taskId)!.progress;

      expect(scrollingPercent).toBe(extractingPercent);
      expect(expandingPercent).toBe(extractingPercent);
    });

    it('drops stale detailedProgress when a raw percent update arrives', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.updateDetailedProgress(taskId, {
        stage: 'extracting',
        current: 10,
        total: 100,
      });
      expect(taskManager.getTask(taskId)?.detailedProgress).toBeDefined();

      taskManager.updateTaskProgress(taskId, 90, 'normalizing');
      expect(taskManager.getTask(taskId)?.detailedProgress).toBeUndefined();
      expect(taskManager.getTask(taskId)?.progress).toBe(90);
    });

    it('should map analyze task stream progress into the analysis progress range', async () => {
      const taskId = taskManager.createTask('analyze', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.updateDetailedProgress(taskId, {
        stage: 'analyzing',
        current: AI.ANALYSIS_STREAM_BATCH_UNITS / 2,
        total: AI.ANALYSIS_STREAM_BATCH_UNITS,
        stageMessageKey: AI.ANALYSIS_PROGRESS_MESSAGE_KEYS.RECEIVING,
        stageMessageParams: { characters: 1024 },
      });

      const task = taskManager.getTask(taskId);
      expect(task?.progress).toBe(
        AI.ANALYSIS_TASK_PROGRESS_START + AI.ANALYSIS_TASK_PROGRESS_RANGE / 2,
      );
      expect(task?.detailedProgress?.stageMessageKey).toBe(
        AI.ANALYSIS_PROGRESS_MESSAGE_KEYS.RECEIVING,
      );
      expect(task?.detailedProgress?.stageMessageParams).toEqual({ characters: 1024 });
    });
  });

  describe('completeTask', () => {
    it('keeps a saved Markdown result visible even when automatic HTML failed', async () => {
      const id = taskManager.createTask('analyze', 'https://example.com', 'example.com');
      await taskManager.startTask(id);
      taskManager.completeTask(id, { dynamicReportFailed: true });
      expect(taskManager.getTask(id)).toMatchObject({
        status: 'completed',
        dynamicReportFailed: true,
      });
      expect(mockSendMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ id, dynamicReportFailed: true }),
        }),
      );
    });

    it('should complete task with result', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.completeTask(taskId, { tokensUsed: 100, commentsCount: 5 });

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('completed');
      expect(task?.progress).toBe(100);
      expect(task?.tokensUsed).toBe(100);
      expect(task?.endTime).toBeDefined();
    });

    it('should notify task update', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);
      vi.clearAllMocks();

      taskManager.completeTask(taskId, {});

      expect(mockSendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TASK_UPDATE',
          payload: expect.objectContaining({ status: 'completed' }),
        }),
      );
    });
  });

  describe('setExecutor', () => {
    it.each([
      ['analyze', 'complete', 1],
      ['analyze', 'fail', 1],
      ['analyze', 'cancel', 1],
      ['extract', 'complete', 1],
      ['config', 'complete', 1],
    ] as const)(
      'keeps the worker alive while running %s tasks and stops on %s',
      async (type, outcome, calls) => {
        vi.useFakeTimers();
        let finishWork!: () => void;
        const work = new Promise<void>((resolve) => {
          finishWork = resolve;
        });
        try {
          const taskId = taskManager.createTask(type, 'https://example.com', 'Generic');
          taskManager.setExecutor(taskId, async () => {
            await work;
            if (outcome === 'fail') {
              throw new Error('Analysis failed');
            }
            return {};
          });

          await vi.advanceTimersByTimeAsync(TIMING.ANALYSIS_WORKER_KEEPALIVE_MS);
          expect(taskManager.getTask(taskId)?.status).toBe('running');
          expect(mockGetPlatformInfo).toHaveBeenCalledTimes(calls);

          if (outcome === 'cancel') {
            taskManager.cancelTask(taskId);
          } else {
            finishWork();
          }

          await vi.advanceTimersByTimeAsync(TIMING.ANALYSIS_WORKER_KEEPALIVE_MS);
          expect(mockGetPlatformInfo).toHaveBeenCalledTimes(calls);
          expect(taskManager.getTask(taskId)?.status).toBe(
            outcome === 'complete' ? 'completed' : 'failed',
          );
        } finally {
          finishWork();
          await vi.advanceTimersByTimeAsync(0);
          vi.useRealTimers();
        }
      },
    );

    it('logs the extraction timeout in the task failure line', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      const message = 'Extraction timed out waiting for completion signal';
      taskManager.setExecutor(
        taskId,
        vi.fn().mockRejectedValue(new ExtensionError(ErrorCode.TIMEOUT_ERROR, message)),
      );

      await vi.waitFor(() => expect(taskManager.getTask(taskId)?.status).toBe('failed'));
      expect(loggerMock.error).toHaveBeenCalledExactlyOnceWith(
        `[TaskManager] Task failed: ${taskId}: ${message}`,
      );
    });

    it('does not run an executor cancelled while its running state is being saved', async () => {
      let releaseSave!: () => void;
      const saved = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      const start = taskManager.startTask.bind(taskManager);
      vi.spyOn(taskManager, 'startTask').mockImplementationOnce(async (id) => {
        await start(id);
        await saved;
      });
      const first = taskManager.createTask('analyze', 'https://a.com', 'Generic');
      const second = taskManager.createTask('analyze', 'https://b.com', 'Generic');
      const executor = vi.fn().mockResolvedValue({});
      const next = vi.fn().mockResolvedValue({});
      taskManager.setExecutor(first, executor);
      taskManager.setExecutor(second, next);
      taskManager.cancelTask(first);
      releaseSave();
      await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
      expect(executor).not.toHaveBeenCalled();
      expect(taskManager.getTask(first)?.status).toBe('failed');
      expect(taskManager.getAbortSignal(first)).toBeUndefined();
    });

    it('should continue queued executors after the current task completes', async () => {
      const firstTaskId = taskManager.createTask('extract', 'https://a.com', 'Generic');
      const secondTaskId = taskManager.createTask('analyze', 'https://b.com', 'Generic');
      const executionOrder: string[] = [];

      taskManager.setExecutor(firstTaskId, async () => {
        executionOrder.push('first');
        return {};
      });
      taskManager.setExecutor(secondTaskId, async () => {
        executionOrder.push('second');
        return {};
      });

      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (taskManager.getTask(secondTaskId)?.status === 'completed') {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      expect(taskManager.getTask(firstTaskId)?.status).toBe('completed');
      expect(taskManager.getTask(secondTaskId)?.status).toBe('completed');
      expect(executionOrder).toEqual(['first', 'second']);
    });

    it('should wait for a cancelled executor to finish before starting the next task', async () => {
      let resolveFirstTask: () => void = () => undefined;
      const firstTaskFinished = new Promise<void>((resolve) => {
        resolveFirstTask = resolve;
      });
      const firstTaskId = taskManager.createTask('extract', 'https://a.com', 'Generic');
      const secondTaskId = taskManager.createTask('analyze', 'https://b.com', 'Generic');
      const executionOrder: string[] = [];

      taskManager.setExecutor(firstTaskId, async (_task, signal) => {
        executionOrder.push('first-start');
        await firstTaskFinished;
        signal.throwIfAborted?.();
        return {};
      });
      taskManager.setExecutor(secondTaskId, async () => {
        executionOrder.push('second-start');
        return {};
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      taskManager.cancelTask(firstTaskId);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(executionOrder).toEqual(['first-start']);
      expect(taskManager.getTask(secondTaskId)?.status).toBe('pending');

      resolveFirstTask();
      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (taskManager.getTask(secondTaskId)?.status === 'completed') {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      expect(taskManager.getTask(firstTaskId)?.status).toBe('failed');
      expect(taskManager.getTask(secondTaskId)?.status).toBe('completed');
      expect(executionOrder).toEqual(['first-start', 'second-start']);
    });
  });

  describe('failTask', () => {
    it('should fail task with error message', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);

      taskManager.failTask(taskId, 'Network error');

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('failed');
      expect(task?.error).toBe('Network error');
      expect(task?.endTime).toBeDefined();
    });
  });

  describe('cancelTask', () => {
    it('should cancel pending task', () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');

      taskManager.cancelTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('failed');
      expect(task?.error).toBeDefined();
      expect(task?.cancelledByUser).toBe(true);
    });

    it('should persist cancellation of a running task', async () => {
      const persistentTaskManager = new TaskManager(mockNotificationService as any, {
        enablePersistence: true,
      });
      const taskId = persistentTaskManager.createTask('analyze', 'https://example.com', 'Generic');
      await persistentTaskManager.startTask(taskId);

      persistentTaskManager.cancelTask(taskId);

      const cancelledTask = expect.objectContaining({
        id: taskId,
        status: 'failed',
        cancelledByUser: true,
      });
      await vi.waitFor(() =>
        expect(mockStorageSet).toHaveBeenLastCalledWith({
          [STORAGE.TASK_STATE_KEY]: expect.objectContaining({ tasks: [cancelledTask] }),
        }),
      );
      mockStorageGet.mockResolvedValue(mockStorageSet.mock.lastCall?.[0]);
      await persistentTaskManager.initialize();
      expect(persistentTaskManager.getTask(taskId)).toEqual(cancelledTask);
      expect(mockNotificationService.showTaskFailed).not.toHaveBeenCalled();
    });

    it('should retain only the configured number of cancelled tasks', () => {
      for (let index = 0; index < TASK.MAX_FINISHED_TASKS + 2; index += 1) {
        const taskId = taskManager.createTask('extract', `https://example.com/${index}`, 'Generic');
        taskManager.cancelTask(taskId);
      }

      expect(taskManager.getTasksByStatus('failed')).toHaveLength(TASK.MAX_FINISHED_TASKS);
    });

    it('should not cancel completed task', async () => {
      const taskId = taskManager.createTask('extract', 'https://example.com', 'Generic');
      await taskManager.startTask(taskId);
      taskManager.completeTask(taskId, {});

      taskManager.cancelTask(taskId);

      const task = taskManager.getTask(taskId);
      expect(task?.status).toBe('completed');
    });
  });

  describe('getTasksByStatus', () => {
    it('should filter tasks by status', async () => {
      const taskId1 = taskManager.createTask('extract', 'https://a.com', 'Generic');
      const taskId2 = taskManager.createTask('extract', 'https://b.com', 'Generic');
      taskManager.createTask('extract', 'https://c.com', 'Generic');

      await taskManager.startTask(taskId1);
      taskManager.completeTask(taskId1, {});

      await taskManager.startTask(taskId2);

      expect(taskManager.getTasksByStatus('completed')).toHaveLength(1);
      expect(taskManager.getTasksByStatus('running')).toHaveLength(1);
      expect(taskManager.getTasksByStatus('pending')).toHaveLength(1);
    });
  });

  describe('clearFinishedTasks', () => {
    it('should clear completed and failed tasks', async () => {
      const taskId1 = taskManager.createTask('extract', 'https://a.com', 'Generic');
      const taskId2 = taskManager.createTask('extract', 'https://b.com', 'Generic');
      const taskId3 = taskManager.createTask('extract', 'https://c.com', 'Generic');

      await taskManager.startTask(taskId1);
      taskManager.completeTask(taskId1, {});

      await taskManager.startTask(taskId2);
      taskManager.failTask(taskId2, 'Error');

      expect(taskManager.getAllTasks()).toHaveLength(3);

      taskManager.clearFinishedTasks();

      expect(taskManager.getAllTasks()).toHaveLength(1);
      expect(taskManager.getTask(taskId3)).toBeDefined();
    });
  });
});

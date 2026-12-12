import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleGetTaskStatus, handleCancelTask } from '../../src/background/handlers/task';
import { ExtensionError } from '../../src/utils/errors';
import type { Message, Task } from '../../src/types';
import type { HandlerContext } from '../../src/background/handlers/types';

describe('Task Handlers', () => {
  const mockTaskManager = {
    getTask: vi.fn(),
    getAllTasks: vi.fn(),
    cancelTask: vi.fn().mockResolvedValue(true),
  } as unknown as Record<string, ReturnType<typeof vi.fn>>;

  const context = {
    taskManager: mockTaskManager,
  } as unknown as HandlerContext;
  const sendMessageMock = vi.fn();

  const mockTask: Task = {
    id: 'task-123',
    type: 'extract',
    status: 'running',
    url: 'https://youtube.com/watch?v=123',
    platform: 'youtube',
    tabId: 1,
    progress: 50,
    startTime: Date.now(),
    tokensUsed: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('chrome', {
      tabs: {
        sendMessage: sendMessageMock,
      },
    });
  });

  describe('handleGetTaskStatus', () => {
    it('should return all tasks when no taskId provided', () => {
      const mockTasks: Task[] = [mockTask];
      mockTaskManager.getAllTasks.mockReturnValue(mockTasks);

      const message: Extract<Message, { type: 'GET_TASK_STATUS' }> = {
        type: 'GET_TASK_STATUS',
        payload: {},
      };

      const result = handleGetTaskStatus(message, context);

      expect(result).toEqual({ tasks: mockTasks });
      expect(mockTaskManager.getAllTasks).toHaveBeenCalledOnce();
      expect(mockTaskManager.getTask).not.toHaveBeenCalled();
    });

    it('should return single task when taskId is provided', () => {
      mockTaskManager.getTask.mockReturnValue(mockTask);

      const message: Extract<Message, { type: 'GET_TASK_STATUS' }> = {
        type: 'GET_TASK_STATUS',
        payload: { taskId: 'task-123' },
      };

      const result = handleGetTaskStatus(message, context);

      expect(result).toEqual({ task: mockTask });
      expect(mockTaskManager.getTask).toHaveBeenCalledWith('task-123');
      expect(mockTaskManager.getAllTasks).not.toHaveBeenCalled();
    });

    it('should return null when task not found', () => {
      mockTaskManager.getTask.mockReturnValue(null);

      const message: Extract<Message, { type: 'GET_TASK_STATUS' }> = {
        type: 'GET_TASK_STATUS',
        payload: { taskId: 'non-existent' },
      };

      const result = handleGetTaskStatus(message, context);

      expect(result).toEqual({ task: null });
    });

    it('should handle empty payload', () => {
      const mockTasks: Task[] = [];
      mockTaskManager.getAllTasks.mockReturnValue(mockTasks);

      const message: Extract<Message, { type: 'GET_TASK_STATUS' }> = {
        type: 'GET_TASK_STATUS',
        payload: undefined,
      };

      const result = handleGetTaskStatus(message, context);

      expect(result).toEqual({ tasks: [] });
      expect(mockTaskManager.getAllTasks).toHaveBeenCalledOnce();
    });
  });

  describe('handleCancelTask', () => {
    it('should cancel extract task and send message to content script', async () => {
      const extractTask: Task = {
        ...mockTask,
        type: 'extract',
        status: 'failed',
        interruptedByRestart: true,
        sourceDocumentId: 'source',
        tabId: 1,
      };

      mockTaskManager.getTask.mockReturnValue(extractTask);
      sendMessageMock.mockResolvedValue(undefined);

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'task-123' },
      };

      const result = await handleCancelTask(message, context);

      expect(result).toEqual({ success: true });
      expect(mockTaskManager.getTask).toHaveBeenCalledWith('task-123');
      expect(sendMessageMock).toHaveBeenCalledWith(
        1,
        {
          type: 'CANCEL_EXTRACTION',
          payload: { taskId: 'task-123' },
        },
        { documentId: 'source' },
      );
      expect(mockTaskManager.cancelTask).toHaveBeenCalledWith('task-123');
    });

    it('should cancel analyze task without sending message to content script', async () => {
      const analyzeTask: Task = {
        ...mockTask,
        type: 'analyze',
      };

      mockTaskManager.getTask.mockReturnValue(analyzeTask);

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'task-456' },
      };

      const result = await handleCancelTask(message, context);

      expect(result).toEqual({ success: true });
      expect(mockTaskManager.getTask).toHaveBeenCalledWith('task-456');
      expect(sendMessageMock).not.toHaveBeenCalled();
      expect(mockTaskManager.cancelTask).toHaveBeenCalledWith('task-456');
    });

    it('should cancel config task and send message to content script', async () => {
      const configTask: Task = {
        ...mockTask,
        type: 'config',
        status: 'failed',
        interruptedByRestart: true,
        sourceDocumentId: 'source',
        tabId: 2,
      };

      mockTaskManager.getTask.mockReturnValue(configTask);
      sendMessageMock.mockResolvedValue(undefined);

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'task-789' },
      };

      const result = await handleCancelTask(message, context);

      expect(result).toEqual({ success: true });
      expect(mockTaskManager.getTask).toHaveBeenCalledWith('task-789');
      expect(sendMessageMock).toHaveBeenCalledWith(
        2,
        {
          type: 'CANCEL_EXTRACTION',
          payload: { taskId: 'task-789' },
        },
        { documentId: 'source' },
      );
      expect(mockTaskManager.cancelTask).toHaveBeenCalledWith('task-789');
    });

    it('should throw error when taskId is missing', async () => {
      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: '' },
      };

      await expect(handleCancelTask(message, context)).rejects.toThrow(ExtensionError);
      await expect(handleCancelTask(message, context)).rejects.toThrow('Task ID is required');
    });

    it('should throw error when payload is missing', async () => {
      const message = {
        type: 'CANCEL_TASK' as const,
        payload: undefined,
      } as unknown as Extract<Message, { type: 'CANCEL_TASK' }>;

      await expect(handleCancelTask(message, context)).rejects.toThrow(ExtensionError);
      await expect(handleCancelTask(message, context)).rejects.toThrow('Task ID is required');
    });

    it('should handle content script message error gracefully', async () => {
      const extractTask: Task = {
        ...mockTask,
        type: 'extract',
        status: 'failed',
        interruptedByRestart: true,
        sourceDocumentId: 'source',
        tabId: 1,
      };

      mockTaskManager.getTask.mockReturnValue(extractTask);
      sendMessageMock.mockRejectedValue(new Error('Content script not found'));

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'task-123' },
      };

      const result = await handleCancelTask(message, context);

      expect(result).toEqual({ success: true });
      expect(mockTaskManager.cancelTask).toHaveBeenCalledWith('task-123');
    });

    it('rejects missing tasks instead of acknowledging cancellation', async () => {
      mockTaskManager.getTask.mockReturnValue(null);

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'non-existent' },
      };

      await expect(handleCancelTask(message, context)).rejects.toMatchObject({
        code: 'TASK_NOT_FOUND',
      });
      expect(mockTaskManager.cancelTask).not.toHaveBeenCalled();
    });

    it('rejects terminal tasks without sending cancellation to the page', async () => {
      mockTaskManager.getTask.mockReturnValue({ ...mockTask, status: 'completed' });
      mockTaskManager.cancelTask.mockResolvedValueOnce(false);
      await expect(
        handleCancelTask({ type: 'CANCEL_TASK', payload: { taskId: 'task-123' } }, context),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(sendMessageMock).not.toHaveBeenCalled();
    });

    it('should not send message when extract task has no tabId', async () => {
      const extractTask: Task = {
        ...mockTask,
        type: 'extract',
        tabId: undefined,
      };

      mockTaskManager.getTask.mockReturnValue(extractTask);

      const message: Extract<Message, { type: 'CANCEL_TASK' }> = {
        type: 'CANCEL_TASK',
        payload: { taskId: 'task-123' },
      };

      const result = await handleCancelTask(message, context);

      expect(result).toEqual({ success: true });
      expect(sendMessageMock).not.toHaveBeenCalled();
      expect(mockTaskManager.cancelTask).toHaveBeenCalledWith('task-123');
    });
  });
});

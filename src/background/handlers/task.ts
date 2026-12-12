import { Message } from '@/types';
import { HandlerContext, TaskStatusResponse, SuccessResponse } from './types';
import { ExtensionError, ErrorCode } from '@/utils/errors';
import { Logger } from '@/utils/logger';
import { MESSAGES } from '@/config/constants';

export function handleGetTaskStatus(
  message: Extract<Message, { type: 'GET_TASK_STATUS' }>,
  context: HandlerContext,
): TaskStatusResponse {
  const { taskId } = message.payload || {};

  if (taskId) {
    const task = context.taskManager.getTask(taskId);
    return { task };
  }

  const tasks = context.taskManager.getAllTasks();
  return { tasks };
}

export async function handleCancelTask(
  message: Extract<Message, { type: 'CANCEL_TASK' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { taskId } = message.payload || {};

  if (!taskId) {
    throw new ExtensionError(ErrorCode.TASK_NOT_FOUND, 'Task ID is required');
  }

  const task = context.taskManager.getTask(taskId);

  if (!task) {
    throw new ExtensionError(ErrorCode.TASK_NOT_FOUND, 'Task not found', {
      messageKey: 'errors.taskNotFound',
    });
  }
  const interrupted = task.status === 'failed';
  if (!(await context.taskManager.cancelTask(taskId))) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Task is already finished or committing');
  }
  // Live executors already notify their bound document on abort. A restored
  // task has no executor to deliver that cancellation.
  if (
    interrupted &&
    task.tabId !== undefined &&
    (task.type === 'config' || task.type === 'extract')
  ) {
    void chrome.tabs
      .sendMessage(
        task.tabId,
        {
          type: MESSAGES.CANCEL_EXTRACTION,
          payload: { taskId },
        },
        task.sourceDocumentId ? { documentId: task.sourceDocumentId } : {},
      )
      .catch((err) => {
        Logger.warn('[TaskHandler] Failed to send cancel to content script', { err });
      });
  }
  return { success: true };
}

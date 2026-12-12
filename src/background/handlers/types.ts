import type { ServiceInstances } from '@/background/ServiceContainer';
import type { Task, Settings } from '@/types';

export type HandlerContext = ServiceInstances & {
  sender?: chrome.runtime.MessageSender;
  requestSignal?: AbortSignal;
};

export interface TaskStatusResponse {
  task?: Task;
  tasks?: Task[];
}

export interface SettingsResponse {
  settings: Settings;
}

export interface SuccessResponse {
  success: boolean;
  error?: string;
}

export interface PingResponse {
  status: string;
  timestamp: number;
}

export type SelectorTestResponse = import('@/types/messages').SelectorTestResponse;

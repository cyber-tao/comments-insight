import {
  Comment,
  Task,
  SettingsPatch,
  AIConfig,
  AIProtocol,
  CrawlingConfig,
  FieldValidationStatus,
  ProgressStage,
} from './index';
import type { LogEntry } from '@/utils/logger';
import type { ExtensionErrorPayload } from '@/utils/error-types';

export type LogMessage =
  | { type: 'APPEND_SYSTEM_LOG'; payload: { entry: LogEntry } }
  | { type: 'DELETE_LOG'; payload: { key: string; kind: 'ai' | 'system' } }
  | { type: 'CLEAR_LOGS'; payload: { kind: 'ai' | 'system' | 'all' } };

export type SystemMessage = { type: 'PING'; payload?: never };

export type InjectionMessage = {
  type: 'ENSURE_CONTENT_SCRIPT';
  payload?: { tabId?: number };
};

export type SettingsMessage =
  | { type: 'GET_SETTINGS'; payload?: never }
  | {
      type: 'SAVE_SETTINGS';
      payload: {
        settings: SettingsPatch;
        expectedCrawlingConfigsFingerprint?: string;
        expectedAiEndpoint?: string;
        expectedAiProtocol?: AIProtocol;
      };
    }
  | { type: 'IMPORT_SETTINGS'; payload: { data: string } }
  | { type: 'CACHE_SELECTOR'; payload: { hostname: string; selector: string } }
  | { type: 'GET_CRAWLING_CONFIG'; payload: { domain: string } }
  | {
      type: 'UPDATE_FIELD_VALIDATION';
      payload: {
        domain: string;
        fieldValidation: Record<string, FieldValidationStatus>;
        expectedRuleFingerprint: string;
      };
    }
  | { type: 'GET_CRAWLING_CONFIG_UPDATE_STATE'; payload?: never }
  | { type: 'CHECK_CRAWLING_CONFIG_UPDATES'; payload?: { force?: boolean } }
  | {
      type: 'DISMISS_CRAWLING_CONFIG_UPDATE';
      payload?: { dismissRemaining?: boolean; expectedRemoteFingerprint?: string };
    };

export type ExtractionMessage =
  | {
      type: 'START_EXTRACTION';
      payload: {
        taskId?: string;
        url: string;
        maxComments?: number;
        maxReplyDepth?: number;
        tabId?: number;
      };
    }
  | {
      type: 'START_CONFIG_GENERATION';
      payload: { url: string; tabId?: number };
    }
  | {
      type: 'EXTRACTION_PROGRESS';
      payload: { taskId: string; data?: unknown } & (
        | {
            progress: number;
            message?: string;
            stage?: ProgressStage;
            current?: number;
            total?: number;
          }
        | {
            progress?: number;
            message?: string;
            stage: ProgressStage;
            current: number;
            total: number;
          }
      );
    }
  | {
      type: 'EXTRACTION_COMPLETED';
      payload: {
        taskId: string;
        success: boolean;
        comments?: Comment[];
        postInfo?: { url?: string; title?: string; videoTime?: string; postContent?: string };
        error?: string;
        errorKey?: string;
      };
    }
  | {
      type: 'CONFIG_GENERATION_COMPLETED';
      payload: {
        config?: CrawlingConfig;
        taskId: string;
        success: boolean;
        error?: string;
        errorKey?: string;
      };
    }
  | {
      type: 'TEST_SELECTOR';
      payload: { selector: string; selectorType: 'css' | 'xpath'; tabId?: number };
    };

export type AnalysisMessage =
  | {
      type: 'START_ANALYSIS';
      payload: {
        comments?: Comment[];
        historyId?: string;
        promptTemplate?: string;
        language?: string;
        metadata?: {
          platform?: string;
          url?: string;
          title?: string;
          datetime?: string;
          videoTime?: string;
          postContent?: string;
        };
      };
    }
  | {
      type: 'GENERATE_DYNAMIC_REPORT';
      payload: {
        historyId: string;
      };
    }
  | { type: 'AI_ANALYZE_STRUCTURE'; payload: { prompt: string; taskId: string } };

export type TaskMessage =
  | { type: 'TASK_UPDATE'; payload: Task }
  | { type: 'GET_TASK_STATUS'; payload?: { taskId?: string } }
  | { type: 'CANCEL_TASK'; payload: { taskId: string } };

export interface HistorySummary {
  id: string;
  commentsCount: number;
  extractedAt: number;
  analyzedAt?: number;
  hasAnalysis: boolean;
}

export type HistoryMessage =
  | {
      type: 'GET_HISTORY';
      payload?: {
        page?: number;
        pageSize?: number;
        query?: string;
        id?: string;
        metadataOnly?: boolean;
      };
    }
  | { type: 'GET_HISTORY_BY_URL'; payload: { url: string; metadataOnly?: boolean } }
  | { type: 'DELETE_HISTORY'; payload: { id: string } }
  | { type: 'CLEAR_ALL_HISTORY'; payload?: never };

export type AIModelMessage =
  | {
      type: 'GET_AVAILABLE_MODELS';
      payload: { apiUrl: string; apiKey: string; protocol?: AIProtocol };
    }
  | { type: 'TEST_MODEL'; payload: { config: AIConfig } };

export type ExportMessage = {
  type: 'EXPORT_DATA';
  payload: { type: 'settings' };
};

export interface GenerateCrawlingConfigMessage {
  type: 'GENERATE_CRAWLING_CONFIG';
  payload: { prompt: string; taskId: string };
}

export type Message =
  | LogMessage
  | SystemMessage
  | InjectionMessage
  | SettingsMessage
  | ExtractionMessage
  | AnalysisMessage
  | TaskMessage
  | HistoryMessage
  | AIModelMessage
  | ExportMessage
  | GenerateCrawlingConfigMessage;

export type MessageType = Message['type'];

export type ContentMessage =
  | { type: 'PING'; payload?: never }
  | { type: 'GET_PLATFORM_INFO'; payload?: never }
  | {
      type: 'RUN_EXTRACTION';
      payload: {
        taskId: string;
        maxComments: number;
        maxReplyDepth?: number;
        expectedUrl?: string;
      };
    }
  | { type: 'RUN_CONFIG_GENERATION'; payload: { taskId: string; expectedUrl?: string } }
  | { type: 'CANCEL_EXTRACTION'; payload: { taskId: string } }
  | { type: 'GET_DOM_STRUCTURE'; payload?: never }
  | {
      type: 'TEST_SELECTOR';
      payload: { selector: string; selectorType: 'css' | 'xpath' };
    };

export interface ExtractionResponse {
  success: boolean;
  error?: string | ExtensionErrorPayload;
  comments?: Comment[];
  postInfo?: {
    url?: string;
    title?: string;
    videoTime?: string;
    postContent?: string;
  };
}

export interface ConfigGenerationResponse {
  success: boolean;
  error?: string | ExtensionErrorPayload;
}

export interface DomStructureResponse {
  success: boolean;
  domStructure?: string;
  textSamples?: string[];
  error?: string;
}

export interface SelectorTestResponse {
  success: boolean;
  total?: number;
  items?: string[];
  error?: string;
}

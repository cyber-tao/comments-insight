// Core type definitions for Comments Insight Extension

export type Platform = string;

// Progress stage for extraction task
export type ProgressStage =
  | 'initializing'
  | 'analyzing'
  | 'detecting'
  | 'extracting'
  | 'expanding'
  | 'scrolling'
  | 'validating'
  | 'normalizing'
  | 'generating'
  | 'complete';

export type TaskProgressMessageParams = Record<string, string | number>;

/**
 * Detailed task progress information for enhanced UI feedback
 */
export interface TaskProgress {
  /** Current stage of the task */
  stage: ProgressStage;
  /** Current item being processed (e.g., comment count) */
  current: number;
  /** Total items to process (e.g., max comments) */
  total: number;
  /** Estimated time remaining in seconds, -1 if unknown */
  estimatedTimeRemaining: number;
  /** Stage-specific message */
  stageMessage?: string;
  /** Translation key for stage-specific message */
  stageMessageKey?: string;
  /** Translation params for stage-specific message */
  stageMessageParams?: TaskProgressMessageParams;
}

export interface Comment {
  id: string;
  username: string;
  userId?: string;
  platform?: string;
  timestamp: string;
  likes: number;
  content: string;
  replies: Comment[];
}

// Simplified DOM node for progressive extraction
export interface SimplifiedNode {
  tag: string;
  id?: string;
  classes?: string[];
  attributes?: Record<string, string>;
  text?: string;
  childCount: number;
  expanded: boolean;
  children?: SimplifiedNode[];
  selector: string;
  depth: number;
  truncated?: boolean;
}

export interface Task {
  id: string;
  type: 'extract' | 'analyze' | 'config';
  status: 'pending' | 'running' | 'completed' | 'failed';
  url: string;
  platform?: string;
  tabId?: number;
  sourceDocumentId?: string;
  progress: number;
  startTime: number;
  endTime?: number;
  tokensUsed: number;
  maxComments?: number;
  error?: string;
  message?: string;
  /** Marks a task that was mid-flight when the service worker restarted */
  interruptedByRestart?: boolean;
  cancelledByUser?: boolean;
  dynamicReportFailed?: boolean;
  /** Detailed progress information for enhanced UI feedback */
  detailedProgress?: TaskProgress;
}

export type AIProtocol = 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages';

export interface AIConfig {
  protocol: AIProtocol;
  apiUrl: string;
  apiKey: string;
  model: string;
  contextWindowSize: number;
  maxOutputTokens?: number;
}

export interface AIRequest {
  prompt: string;
  systemPrompt?: string;
  config: AIConfig;
  timeout?: number;
  signal?: AbortSignal;
  onStreamProgress?: (progress: AIStreamProgress) => void;
}

export interface AIStreamProgress {
  chunksReceived: number;
  charactersReceived: number;
  finishReason?: string;
}

export interface AIResponse {
  content: string;
  tokensUsed: number;
  finishReason: string;
}

export interface SelectorMap {
  commentContainer: string;
  commentItem?: string;
  replyToggle?: string;
  replyContainer?: string;
  replyItem?: string;
  username?: string;
  timestamp?: string;
  likes?: string;
  content?: string;
}

export interface SelectorCache {
  domain: string;
  platform?: string; // Optional: for backward compatibility
  selectors: SelectorMap;
  lastUsed: number;
  successCount: number;
}

export interface SelectorRule {
  selector: string;
  type: 'css' | 'xpath';
}

export interface FieldSelector {
  name: string;
  rule: SelectorRule;
  attribute?: string;
}

export interface ReplyConfig {
  container: SelectorRule;
  item: SelectorRule;
  fields: FieldSelector[];
  expandBtn?: SelectorRule;
}

export type FieldValidationStatus = 'success' | 'failed';

export interface CrawlingConfig {
  id: string;
  domain: string;
  siteName?: string;
  container: SelectorRule;
  item: SelectorRule;
  fields: FieldSelector[];
  loadMoreBtn?: SelectorRule;
  replies?: ReplyConfig;
  videoTime?: SelectorRule;
  postContent?: SelectorRule;
  postTime?: SelectorRule;
  lastUpdated: number;
  fieldValidation?: Record<string, FieldValidationStatus>;
}

export interface DOMAnalysisConfig {
  initialDepth: number; // Retained for settings round trips (default: 5)
  expandDepth: number; // Retained for settings round trips (default: 3)
  maxDepth: number; // Maximum depth for DOM structure analysis (default: 25)
}

export interface Settings {
  maxComments: number;
  maxReplyDepth: number;
  aiModel: AIConfig;
  aiTimeout: number; // Timeout in milliseconds
  analyzerPromptTemplate: string;
  generateDynamicReport?: boolean;
  dynamicReportPromptTemplate?: string;
  language: string; // Language code (e.g., 'zh-CN', 'en-US')
  theme: 'light' | 'dark' | 'system'; // Theme setting
  normalizeTimestamps: boolean;
  exportPostContentInMarkdown: boolean;
  selectorRetryAttempts: number;
  selectorCache: SelectorCache[];
  crawlingConfigs: CrawlingConfig[];
  crawlingConfigValidationByDomain?: Record<string, Record<string, FieldValidationStatus>>;
  crawlingConfigValidationFingerprints?: Record<string, string>;
  disabledDefaultConfigDomains: string[];
  autoCheckCrawlingConfigUpdates: boolean;
  crawlingConfigUpdateCheckIntervalHours: number;
  domAnalysisConfig: DOMAnalysisConfig; // DOM analysis configuration for structure analysis
  developerMode: boolean;
}

export interface CrawlingConfigUpdateSummary {
  addedDomains: string[];
  updatedDomains: string[];
  totalChanges: number;
}

export interface CrawlingConfigUpdateState {
  lastCheckedAt?: number;
  lastSucceededAt?: number;
  lastError?: string;
  etag?: string;
  remoteFingerprint?: string;
  pendingDiffFingerprint?: string;
  dismissedDiffFingerprint?: string;
  dismissedRemoteFingerprint?: string;
  notifiedDiffFingerprint?: string;
  hasUpdate: boolean;
  summary: CrawlingConfigUpdateSummary;
  remoteConfigs?: CrawlingConfig[];
}

export type SettingsPatch = Partial<Omit<Settings, 'aiModel' | 'domAnalysisConfig'>> & {
  aiModel?: Partial<AIConfig>;
  domAnalysisConfig?: Partial<DOMAnalysisConfig>;
};

export interface AnalysisResultSummary {
  totalComments: number;
  sentimentDistribution: {
    positive: number;
    negative: number;
    neutral: number;
  };
  hotComments: Comment[];
  keyInsights: string[];
}

export interface AnalysisResult {
  markdown: string;
  dynamicHtml?: string;
  /** Legacy field: no longer written, kept so old history rows stay typed */
  summary?: AnalysisResultSummary;
  tokensUsed: number;
  generatedAt: number;
}

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  platform: string; // Domain or platform identifier
  videoTime?: string; // Video/post publication time (extracted from page)
  postContent?: string; // Post content or video description (extracted from page)
  extractedAt: number; // When comments were extracted
  commentsCount: number;
  comments: Comment[];
  analysis?: AnalysisResult; // Optional - may not be analyzed yet
  analyzedAt?: number; // When analysis was performed
}

export interface AnalysisMetadata {
  platform?: string;
  url?: string;
  title?: string;
  datetime?: string;
  videoTime?: string;
  postContent?: string;
}

export {
  type Message,
  type MessageType,
  type ContentMessage,
  type SystemMessage,
  type SettingsMessage,
  type ExtractionMessage,
  type AnalysisMessage,
  type TaskMessage,
  type HistoryMessage,
  type AIModelMessage,
  type ExportMessage,
} from './messages';

export { PORT_CANCEL_MESSAGE_TYPE } from './handlers';
export type {
  AIBridgeMessage,
  PortMessage,
  PortCancelMessage,
  PortMessageResponse,
  PortMessageErrorResponse,
  MessageHandler,
  PortMessageHandler,
} from './handlers';

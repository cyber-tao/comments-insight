export const RETRY = {
  INITIAL_DELAY_MS: 1000,
  MAX_DELAY_MS: 10000,
  MAX_ATTEMPTS: 3,
  SELECTOR_ATTEMPTS: 3,
  SELECTOR_MAX_ATTEMPTS: 10,
};

/**
 * Supported languages configuration
 * To add a new language:
 * 1. Add entry to SUPPORTED with code and display name
 * 2. Create the locale file in src/locales/
 * 3. Import and register it in src/utils/i18n.ts
 */

export const SECURITY = {
  SALT_LENGTH: 16,
  IV_LENGTH: 12,
  SECRET_LENGTH: 32,
  AES_KEY_LENGTH: 256,
  ENCRYPTION_PREFIX: 'enc:',
  PBKDF2_ITERATIONS: 100_000,
  PBKDF2_HASH: 'SHA-256' as const,
  API_KEY_MEMORY_TTL_MS: 300_000,
};

export const LIMITS = {
  ID_RANDOM_BYTE_LENGTH: 16,
  HEX_BYTE_PAD_LENGTH: 2,
  MODEL_RESPONSE_PREVIEW_LENGTH: 100,
  LOG_PROMPT_PREVIEW_LENGTH: 500,
  AI_LOG_MAX_FIELD_LENGTH: 12000,
  AI_LOG_TOTAL_CHAR_BUDGET: 200000,
  NOTIFICATION_TITLE_MAX_LENGTH: 50,
  EXPORT_ISO_TIMESTAMP_LENGTH: 19,
  SELECTOR_TEST_MAX_RESULTS: 50,
  SELECTOR_TEST_MAX_TEXT_LENGTH: 200,
  SELECTOR_TEST_MAX_QUERY_LENGTH: 1000,
  SELECTOR_QUERY_MAX_LENGTH: 1000,
  DOM_QUERY_MAX_RESULTS: 1000,
  DOM_QUERY_MAX_VISITED: 5000,
  MAX_TOASTS: 5,
};

/**
 * UI input field limits for Options page
 */

export const STORAGE = {
  SETTINGS_KEY: 'settings',
  LAST_VERIFIED_AI_MODEL_KEY: 'last_verified_ai_model',
  ENCRYPTION_SALT_KEY: 'encryption_salt',
  ENCRYPTION_SECRET_KEY: 'encryption_secret',
  TOKEN_STATS_KEY: 'token_stats',
  LOG_LEVEL_KEY: 'log_min_level',
  SYSTEM_LOG_INDEX_KEY: 'system_log_index',
  AI_LOG_INDEX_KEY: 'ai_log_index',
  TASK_STATE_KEY: 'task_state',
  SELECTOR_TESTER_STATE_KEY: 'selector_tester_state',
  APP_DATA_VERSION_KEY: 'app_data_version',
  CRAWLING_CONFIG_UPDATE_STATE_KEY: 'crawling_config_update_state',
};

export const ALARMS = {
  CRAWLING_CONFIG_UPDATE_CHECK: 'crawling_config_update_check',
} as const;

export const CRAWLING_CONFIG_UPDATE = {
  DEFAULT_ENABLED: true,
  DEFAULT_INTERVAL_HOURS: 24,
  INTERVAL_OPTIONS_HOURS: [12, 24, 168] as const,
  MIN_INTERVAL_HOURS: 1,
  MAX_INTERVAL_HOURS: 720,
  INITIAL_DELAY_MINUTES: 1,
  BADGE_COLOR: '#d97706',
  MAX_BADGE_COUNT: 9,
} as const;

/**
 * Application data schema version.
 * Increment CURRENT when introducing breaking changes to persisted data shapes
 * (chrome.storage.local payloads or Dexie tables) and add a matching migration
 * step in DataMigrator.
 *
 * Semantics:
 *   1 = pre-refactor baseline (extension version <= 0.6.0)
 *   2 = refactored layout (no persisted-shape change; version bump only)
 *   3 = Settings persists bundled-config tombstones and sparse overrides
 *   4 = Separate field validation state from crawling configs
 *   5 = Drop sampling parameters and backfill AI protocol
 *   6 = Backfill history and historyMetadata commentsCount to include nested replies
 *
 * Versions 0.7.x-0.8.x also added the sandbox page and dynamic reports without
 * further persisted-shape changes; optional fields remain tolerated by the
 * existing sanitizers.
 */
export const APP_DATA_VERSION = {
  CURRENT: 6,
  INITIAL: 1,
} as const;

export const MESSAGES = {
  APPEND_SYSTEM_LOG: 'APPEND_SYSTEM_LOG',
  DELETE_LOG: 'DELETE_LOG',
  CLEAR_LOGS: 'CLEAR_LOGS',
  PING: 'PING',
  ENSURE_CONTENT_SCRIPT: 'ENSURE_CONTENT_SCRIPT',
  GET_PLATFORM_INFO: 'GET_PLATFORM_INFO',
  EXTRACTION_PROGRESS: 'EXTRACTION_PROGRESS',
  GET_SETTINGS: 'GET_SETTINGS',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  IMPORT_SETTINGS: 'IMPORT_SETTINGS',
  AI_ANALYZE_STRUCTURE: 'AI_ANALYZE_STRUCTURE',
  AI_EXTRACT_CONTENT: 'AI_EXTRACT_CONTENT',
  EXTRACTION_COMPLETED: 'EXTRACTION_COMPLETED',
  TASK_UPDATE: 'TASK_UPDATE',
  START_EXTRACTION: 'START_EXTRACTION',
  RUN_EXTRACTION: 'RUN_EXTRACTION',
  START_CONFIG_GENERATION: 'START_CONFIG_GENERATION',
  RUN_CONFIG_GENERATION: 'RUN_CONFIG_GENERATION',
  CONFIG_GENERATION_COMPLETED: 'CONFIG_GENERATION_COMPLETED',
  CANCEL_EXTRACTION: 'CANCEL_EXTRACTION',
  GET_DOM_STRUCTURE: 'GET_DOM_STRUCTURE',
  GET_TASK_STATUS: 'GET_TASK_STATUS',
  GET_HISTORY_BY_URL: 'GET_HISTORY_BY_URL',
  GET_HISTORY: 'GET_HISTORY',
  START_ANALYSIS: 'START_ANALYSIS',
  GENERATE_DYNAMIC_REPORT: 'GENERATE_DYNAMIC_REPORT',
  EXPORT_DATA: 'EXPORT_DATA',
  GET_AVAILABLE_MODELS: 'GET_AVAILABLE_MODELS',
  TEST_MODEL: 'TEST_MODEL',
  TEST_SELECTOR: 'TEST_SELECTOR',
  DELETE_HISTORY: 'DELETE_HISTORY',
  CLEAR_ALL_HISTORY: 'CLEAR_ALL_HISTORY',
  CANCEL_TASK: 'CANCEL_TASK',
  CACHE_SELECTOR: 'CACHE_SELECTOR',
  GET_CRAWLING_CONFIG: 'GET_CRAWLING_CONFIG',
  SAVE_CRAWLING_CONFIG: 'SAVE_CRAWLING_CONFIG',
  GENERATE_CRAWLING_CONFIG: 'GENERATE_CRAWLING_CONFIG',
  UPDATE_FIELD_VALIDATION: 'UPDATE_FIELD_VALIDATION',
  GET_CRAWLING_CONFIG_UPDATE_STATE: 'GET_CRAWLING_CONFIG_UPDATE_STATE',
  CHECK_CRAWLING_CONFIG_UPDATES: 'CHECK_CRAWLING_CONFIG_UPDATES',
  DISMISS_CRAWLING_CONFIG_UPDATE: 'DISMISS_CRAWLING_CONFIG_UPDATE',
} as const;

export const SCRIPTS = {
  CONTENT_MAIN: 'src/content/index.ts',
  CONTENT_BUNDLE: 'content-script.js',
};

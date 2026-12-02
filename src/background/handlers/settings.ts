import { Message, CrawlingConfig } from '@/types';
import { HandlerContext, SettingsResponse, SuccessResponse } from './types';
import { Logger } from '@/utils/logger';
import { ExtensionError, ErrorCode } from '@/utils/errors';
import { isContentScriptSender } from '../MessageRouter';

export async function handleGetSettings(
  _message: Extract<Message, { type: 'GET_SETTINGS' }>,
  context: HandlerContext,
): Promise<SettingsResponse> {
  Logger.debug('[SettingsHandler] Getting settings');
  const settings = await context.settingsStore.getSettings();
  const isContentSender = isContentScriptSender(context.sender);
  Logger.debug('[SettingsHandler] Settings retrieved', {
    language: settings.language,
    maxComments: settings.maxComments,
    protocol: settings.aiModel?.protocol,
    hasApiKey: Boolean(settings.aiModel?.apiKey),
    redactedForContentScript: isContentSender,
  });
  if (isContentSender) {
    return {
      settings: {
        ...settings,
        aiModel: {
          ...settings.aiModel,
          apiKey: '',
          apiUrl: '',
        },
      },
    };
  }
  return { settings };
}

export async function handleSaveSettings(
  message: Extract<Message, { type: 'SAVE_SETTINGS' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { settings } = message.payload || {};

  if (!settings) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Settings data is required');
  }

  const { crawlingConfigValidationByDomain: _runtimeValidation, ...userSettings } = settings;
  await context.settingsStore.saveSettings(
    userSettings,
    message.payload.expectedCrawlingConfigsFingerprint,
    message.payload.expectedAiEndpoint,
    message.payload.expectedAiProtocol,
  );
  context.aiService.clearVerifiedConfig();
  return { success: true };
}

export async function handleImportSettings(
  message: Extract<Message, { type: 'IMPORT_SETTINGS' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { data } = message.payload || {};

  if (!data) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Settings import data is required');
  }

  await context.settingsStore.importSettings(data);
  context.aiService.clearVerifiedConfig();
  return { success: true };
}

export async function handleCacheSelector(
  message: Extract<Message, { type: 'CACHE_SELECTOR' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { hostname, selector } = message.payload || {};

  if (!hostname || !selector) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Hostname and selector required');
  }

  await context.settingsStore.updateSelectorCache(hostname, selector);
  return { success: true };
}

export async function handleGetCrawlingConfig(
  message: Extract<Message, { type: 'GET_CRAWLING_CONFIG' }>,
  context: HandlerContext,
): Promise<{ config: CrawlingConfig | null }> {
  const { domain } = message.payload || {};
  if (!domain) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Domain is required');
  }
  const config = await context.crawlingConfigStore.getCrawlingConfig(domain);
  return { config };
}

export async function handleSaveCrawlingConfig(
  message: Extract<Message, { type: 'SAVE_CRAWLING_CONFIG' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { config } = message.payload || {};
  if (!config || !config.domain) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Valid config with domain is required');
  }
  await context.crawlingConfigStore.saveCrawlingConfig(config);
  return { success: true };
}

export async function handleUpdateFieldValidation(
  message: Extract<Message, { type: 'UPDATE_FIELD_VALIDATION' }>,
  context: HandlerContext,
): Promise<SuccessResponse> {
  const { domain, fieldValidation } = message.payload || {};

  if (!domain || !fieldValidation) {
    throw new ExtensionError(ErrorCode.VALIDATION_ERROR, 'Domain and fieldValidation are required');
  }

  await context.settingsStore.updateFieldValidation(domain, fieldValidation);

  return { success: true };
}

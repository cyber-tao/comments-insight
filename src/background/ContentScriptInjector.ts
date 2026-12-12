import { INJECTION, MESSAGES, SCRIPTS, TEXT } from '@/config/constants';
import { ExtensionError, ErrorCode } from '@/utils/errors';
import { Logger } from '@/utils/logger';
import { isRestrictedUrl } from '@/utils/url';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ping(tabId: number, documentId?: string): Promise<void> {
  const message = { type: MESSAGES.PING };
  if (documentId) {
    await chrome.tabs.sendMessage(tabId, message, { documentId });
  } else {
    await chrome.tabs.sendMessage(tabId, message);
  }
}

async function isTabRestricted(tabId: number): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId);
    return isRestrictedUrl(tab.url) || isRestrictedUrl(tab.pendingUrl);
  } catch (error) {
    // Tab no longer exists / permission missing → treat as restricted to avoid
    // burning the retry budget; the caller surfaces the underlying error.
    Logger.warn('[ContentScriptInjector] Failed to inspect tab', {
      tabId,
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

export async function ensureContentScriptInjected(
  tabId: number,
  documentId?: string,
): Promise<void> {
  try {
    await ping(tabId, documentId);
    return;
  } catch {
    // Not injected yet
  }

  if (await isTabRestricted(tabId)) {
    throw new ExtensionError(ErrorCode.EXTRACTION_FAILED, TEXT.CONTENT_SCRIPT_INJECT_FAILED, {
      tabId,
      reason: 'restricted-url',
    });
  }

  const manifest = chrome.runtime.getManifest();
  const files = manifest.content_scripts?.flatMap((entry) => entry.js || [])?.filter(Boolean) || [];

  const contentScript =
    files.find((filePath) => filePath === SCRIPTS.CONTENT_MAIN) ||
    files.find((f) => f.includes('content')) ||
    files[0] ||
    SCRIPTS.CONTENT_BUNDLE;

  try {
    await chrome.scripting.executeScript({
      target: documentId ? { tabId, documentIds: [documentId] } : { tabId },
      files: [contentScript],
    });
  } catch (error) {
    Logger.warn('[ContentScriptInjector] Script injection failed, will retry ping', { error });
  }

  for (let i = 0; i < INJECTION.PING_RETRY_ATTEMPTS; i++) {
    try {
      await ping(tabId, documentId);
      return;
    } catch {
      await sleep(INJECTION.PING_RETRY_DELAY_MS);
    }
  }

  throw new ExtensionError(ErrorCode.EXTRACTION_FAILED, TEXT.CONTENT_SCRIPT_INJECT_FAILED);
}

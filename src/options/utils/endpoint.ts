import type { AIConfig } from '@/types';
import { normalizeAiApiUrl } from '@/utils/url';

// Bind both the visible draft and the pending debounce batch to the new endpoint.
export function bindEndpointPatch(current: string, patch: Partial<AIConfig>): Partial<AIConfig> {
  const next = patch.apiUrl;
  if (
    next === undefined ||
    (normalizeAiApiUrl(next) ?? next.trim()) === (normalizeAiApiUrl(current) ?? current.trim())
  ) {
    return patch;
  }
  return { apiKey: '', model: '', ...patch };
}

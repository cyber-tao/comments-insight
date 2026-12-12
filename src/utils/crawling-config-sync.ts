import type {
  CrawlingConfig,
  CrawlingConfigUpdateSummary,
  FieldSelector,
  SelectorRule,
} from '@/types';
import { ConflictItem, MERGE_FIELDS, MergeChoice, MergeField } from '@/options/types/configImport';
import {
  hasCrawlingConfigContentChanged,
  resolveCrawlingConfigLastUpdated,
  stableStringify,
} from '@/utils/crawling-config';
import { generateUniqueId } from '@/utils/id-generator';
import { crawlingConfigSchema } from '@/utils/storage-validation';

export interface CrawlingConfigDiffResult {
  additions: CrawlingConfig[];
  conflicts: ConflictItem[];
  summary: CrawlingConfigUpdateSummary;
  diffFingerprint: string;
}

const incomingCrawlingConfigSchema = crawlingConfigSchema.extend({
  id: crawlingConfigSchema.shape.id.optional(),
  lastUpdated: crawlingConfigSchema.shape.lastUpdated.optional(),
});

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase();
}

function findField(fields: FieldSelector[] | undefined, name: string): FieldSelector | null {
  return fields?.find((f) => f.name === name) || null;
}

export function getCrawlingConfigMergeFieldValue(
  config: CrawlingConfig,
  field: MergeField,
): string | SelectorRule | FieldSelector | null {
  switch (field) {
    case 'siteName':
      return config.siteName || '';
    case 'container':
      return config.container;
    case 'item':
      return config.item;
    case 'loadMoreBtn':
      return config.loadMoreBtn || null;
    case 'fieldUsername':
      return findField(config.fields, 'username');
    case 'fieldContent':
      return findField(config.fields, 'content');
    case 'fieldTimestamp':
      return findField(config.fields, 'timestamp');
    case 'fieldLikes':
      return findField(config.fields, 'likes');
    case 'repliesContainer':
      return config.replies?.container || null;
    case 'repliesItem':
      return config.replies?.item || null;
    case 'repliesFieldUsername':
      return findField(config.replies?.fields, 'username');
    case 'repliesFieldContent':
      return findField(config.replies?.fields, 'content');
    case 'repliesFieldTimestamp':
      return findField(config.replies?.fields, 'timestamp');
    case 'repliesFieldLikes':
      return findField(config.replies?.fields, 'likes');
    case 'repliesExpandBtn':
      return config.replies?.expandBtn || null;
    case 'videoTime':
      return config.videoTime || null;
    case 'postContent':
      return config.postContent || null;
    case 'postTime':
      return config.postTime || null;
    default:
      return '';
  }
}

/** Apply the exact field choices used in the preview, including explicit removals. */
export function mergeCrawlingConfig({
  existing,
  incoming,
  choices,
  diffFields,
}: ConflictItem): CrawlingConfig | null {
  const merged = { ...existing };
  const replies = { ...existing.replies };
  let fields = [...existing.fields];
  let replyFields = [...(existing.replies?.fields ?? [])];

  for (const field of diffFields) {
    if (choices[field] !== 'incoming') continue;
    switch (field) {
      case 'siteName':
      case 'container':
      case 'item':
      case 'loadMoreBtn':
      case 'videoTime':
      case 'postContent':
      case 'postTime':
        Object.assign(merged, { [field]: incoming[field] });
        break;
      case 'repliesContainer':
        replies.container = incoming.replies?.container;
        break;
      case 'repliesItem':
        replies.item = incoming.replies?.item;
        break;
      case 'repliesExpandBtn':
        replies.expandBtn = incoming.replies?.expandBtn;
        break;
      default: {
        const previous = getCrawlingConfigMergeFieldValue(existing, field) as FieldSelector | null;
        const next = getCrawlingConfigMergeFieldValue(incoming, field) as FieldSelector | null;
        const replace = (source: FieldSelector[]) => {
          if (!next) return source.filter((entry) => entry !== previous);
          if (!previous) return [...source, next];
          return source.map((entry) => (entry === previous ? next : entry));
        };
        if (field.startsWith('replies')) replyFields = replace(replyFields);
        else fields = replace(fields);
      }
    }
  }
  merged.fields = fields;
  if (replies.container && replies.item) {
    merged.replies = {
      container: replies.container,
      item: replies.item,
      fields: replyFields,
      expandBtn: replies.expandBtn,
    };
  } else if (replies.container || replies.item || replyFields.length || replies.expandBtn) {
    return null;
  } else {
    delete merged.replies;
  }
  if (!hasCrawlingConfigContentChanged(existing, merged)) return existing;
  delete merged.fieldValidation;
  merged.lastUpdated = resolveCrawlingConfigLastUpdated({
    previous: existing,
    next: merged,
    preferredLastUpdated: incoming.lastUpdated,
  });
  return merged;
}

export function validateAndDedupeCrawlingConfigs(
  rawConfigs: unknown[],
  existingIds: Iterable<string> = [],
): CrawlingConfig[] {
  const usedIds = new Set(existingIds);
  const dedupedByDomain = new Map<string, CrawlingConfig>();

  for (const rawConfig of rawConfigs) {
    const parsed = incomingCrawlingConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      continue;
    }

    const candidate = parsed.data;
    let id = typeof candidate.id === 'string' && candidate.id.trim().length > 0 ? candidate.id : '';
    if (!id || usedIds.has(id)) {
      do {
        id = generateUniqueId('imported');
      } while (usedIds.has(id));
    }
    usedIds.add(id);

    const normalizedDomain = normalizeDomain(candidate.domain);
    const normalized: CrawlingConfig = {
      ...candidate,
      id,
      domain: normalizedDomain,
      lastUpdated: candidate.lastUpdated ?? Date.now(),
    };
    delete normalized.fieldValidation;

    dedupedByDomain.set(normalizedDomain, normalized);
  }

  return Array.from(dedupedByDomain.values());
}

export function diffCrawlingConfigs(
  localConfigs: CrawlingConfig[],
  incomingConfigs: CrawlingConfig[],
  options: {
    ignoredDomains?: readonly string[];
    defaultChoice?: MergeChoice;
  } = {},
): CrawlingConfigDiffResult {
  const ignoredSet = new Set((options.ignoredDomains ?? []).map(normalizeDomain));
  const defaultChoice: MergeChoice = options.defaultChoice ?? 'incoming';

  const existingByDomain = new Map<string, CrawlingConfig>(
    localConfigs.map((config) => [normalizeDomain(config.domain), config]),
  );

  const additions: CrawlingConfig[] = [];
  const conflicts: ConflictItem[] = [];

  for (const incoming of incomingConfigs) {
    const domain = normalizeDomain(incoming.domain);
    if (ignoredSet.has(domain)) {
      continue;
    }

    const existing = existingByDomain.get(domain);
    if (!existing) {
      additions.push(incoming);
      continue;
    }

    const diffFields = MERGE_FIELDS.filter((field) => {
      const currentValue = getCrawlingConfigMergeFieldValue(existing, field);
      const incomingValue = getCrawlingConfigMergeFieldValue(incoming, field);
      return stableStringify(currentValue) !== stableStringify(incomingValue);
    });

    if (diffFields.length > 0) {
      const choices = MERGE_FIELDS.reduce<Record<MergeField, MergeChoice>>(
        (acc, field) => {
          acc[field] = defaultChoice;
          return acc;
        },
        {} as Record<MergeField, MergeChoice>,
      );
      conflicts.push({ existing, incoming, diffFields, choices });
    }
  }

  const addedDomains = additions.map((config) => normalizeDomain(config.domain));
  const updatedDomains = conflicts.map((conflict) => normalizeDomain(conflict.existing.domain));
  const totalChanges = addedDomains.length + updatedDomains.length;

  const diffFingerprint =
    totalChanges === 0
      ? ''
      : stableStringify({
          additions: additions
            .map((config) => ({
              domain: normalizeDomain(config.domain),
              fields: MERGE_FIELDS.map((field) => [
                field,
                getCrawlingConfigMergeFieldValue(config, field),
              ]),
            }))
            .sort((a, b) => a.domain.localeCompare(b.domain)),
          updates: conflicts
            .map((conflict) => ({
              domain: normalizeDomain(conflict.existing.domain),
              fields: conflict.diffFields.map((field) => [
                field,
                getCrawlingConfigMergeFieldValue(conflict.incoming, field),
              ]),
            }))
            .sort((a, b) => a.domain.localeCompare(b.domain)),
        });

  return {
    additions,
    conflicts,
    summary: {
      addedDomains,
      updatedDomains,
      totalChanges,
    },
    diffFingerprint,
  };
}

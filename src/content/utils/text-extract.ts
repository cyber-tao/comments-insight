import { ANALYSIS_FORMAT } from '@/config/constants';
import { getShadowRoot } from '@/utils/dom-query';

const EMOJI_LABEL_ATTRIBUTES = [
  'alt',
  'aria-label',
  'title',
  'data-emoji',
  'data-alias',
  'data-emoticon',
  'data-emoji-name',
  'data-code',
  'data-text',
  'data-name',
  'shared-tooltip-text',
] as const;

const SKIPPED_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template']);
const TRACKER_IMAGE_SRC_REGEX =
  /(?:^|[/_-])(spacer|blank|pixel|transparent|1x1)\.(?:gif|png)(?:$|[?#])/i;
const EMOJI_HINT_REGEX = /emoji|emote|emoticon|sticker|face|biaoqing/i;
const UNICODE_EMOJI_REGEX = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u;
const WRAPPED_EMOJI_LABEL_REGEX = /^(?:\[.+\]|:[^:\s]+:|【.+】)$/;
const MAX_EMOJI_LABEL_LENGTH = 120;

const TEXT_NODE_TYPE = 3;
const ELEMENT_NODE_TYPE = 1;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function formatEmojiLabel(raw: string): string {
  const collapsed = collapseWhitespace(raw);
  const normalized =
    collapsed.length > MAX_EMOJI_LABEL_LENGTH
      ? collapsed.slice(0, MAX_EMOJI_LABEL_LENGTH).trim()
      : collapsed;

  if (WRAPPED_EMOJI_LABEL_REGEX.test(normalized) || UNICODE_EMOJI_REGEX.test(normalized)) {
    return normalized;
  }

  return `[${normalized}]`;
}

function hasEmojiHint(element: Element): boolean {
  const className = element.getAttribute('class') || '';
  const src = element.getAttribute('src') || element.getAttribute('data-src') || '';
  return EMOJI_HINT_REGEX.test(`${className} ${src}`);
}

/**
 * Resolve an inline emoji or emoticon image into readable semantic text.
 */
export function resolveEmojiImageText(img: Element): string | null {
  for (const attr of EMOJI_LABEL_ATTRIBUTES) {
    const raw = img.getAttribute(attr);
    if (raw) {
      const trimmed = collapseWhitespace(raw);
      if (trimmed.length > 0) {
        return formatEmojiLabel(trimmed);
      }
    }
  }

  const src = (img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
  if (src && TRACKER_IMAGE_SRC_REGEX.test(src)) {
    return null;
  }

  const role = img.getAttribute('role')?.trim().toLowerCase();
  const emojiLike = hasEmojiHint(img);
  if ((role === 'presentation' || role === 'none') && !emojiLike) {
    return null;
  }
  if (img.getAttribute('aria-hidden') === 'true' && !emojiLike) {
    return null;
  }

  return ANALYSIS_FORMAT.EMOJI_IMAGE_PLACEHOLDER;
}

function appendExtractedNodeText(node: Node, parts: string[]): void {
  if (node.nodeType === TEXT_NODE_TYPE) {
    if (node.textContent) {
      parts.push(node.textContent);
    }
    return;
  }

  if (node.nodeType !== ELEMENT_NODE_TYPE) {
    return;
  }

  const element = node as Element;
  const tag = element.localName?.toLowerCase() || element.tagName.toLowerCase();
  if (SKIPPED_TEXT_TAGS.has(tag) || element.hasAttribute('hidden')) {
    return;
  }

  if (tag === 'img') {
    const emojiText = resolveEmojiImageText(element);
    if (emojiText) {
      parts.push(emojiText);
    }
    return;
  }

  if (tag === 'slot') {
    const slot = element as HTMLSlotElement;
    const assigned =
      typeof slot.assignedNodes === 'function' ? slot.assignedNodes({ flatten: true }) : [];
    const targets = assigned.length > 0 ? assigned : Array.from(element.childNodes);
    for (const child of targets) {
      appendExtractedNodeText(child, parts);
    }
    return;
  }

  const shadowRoot = getShadowRoot(element);
  if (shadowRoot) {
    for (const child of Array.from(shadowRoot.childNodes)) {
      appendExtractedNodeText(child, parts);
    }
    if (!shadowRoot.querySelector('slot')) {
      for (const child of Array.from(element.childNodes)) {
        appendExtractedNodeText(child, parts);
      }
    }
    return;
  }

  if (
    element.getAttribute('role')?.trim().toLowerCase() === 'img' &&
    (element.textContent || '').trim().length === 0 &&
    !element.querySelector('img')
  ) {
    const label = element.getAttribute('aria-label') || element.getAttribute('title');
    if (label && collapseWhitespace(label).length > 0) {
      parts.push(formatEmojiLabel(label));
      return;
    }
  }

  for (const child of Array.from(element.childNodes)) {
    appendExtractedNodeText(child, parts);
  }
}

/**
 * Extract DOM text in document order while preserving inline emoji images as text.
 */
export function extractTextWithEmojis(root: Node): string {
  const parts: string[] = [];
  appendExtractedNodeText(root, parts);
  return parts.join('').trim();
}

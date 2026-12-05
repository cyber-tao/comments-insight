import type { FieldSelector, SelectorRule } from '@/types';
import { querySelectorAllDeep, queryXPathAll } from '@/utils/dom-query';
import { extractTextWithEmojis } from './text-extract';

export function findElementsByRule(
  context: Document | Element,
  rule?: SelectorRule | null,
  maxResults?: number,
  maxVisited?: number,
): Element[] {
  if (!rule || typeof rule.selector !== 'string' || !rule.selector.trim()) return [];
  if (rule.type === 'xpath') {
    const elements = queryXPathAll(context, rule.selector);
    return maxResults === undefined ? elements : elements.slice(0, maxResults);
  }
  if (rule.type !== 'css') return [];
  return querySelectorAllDeep(context, rule.selector, { maxResults, maxVisited });
}

export function findElementByRule(
  context: Document | Element,
  rule?: SelectorRule | null,
): Element | null {
  return findElementsByRule(context, rule, 1)[0] || null;
}

export function readFieldValue(element: Element, field: FieldSelector): string | null {
  if (field.attribute) {
    return element.getAttribute(field.attribute)?.trim() || null;
  }
  if (field.name === 'content') {
    return extractTextWithEmojis(element) || null;
  }
  return element.textContent?.trim() || null;
}

export function readField(context: Element, field?: FieldSelector): string | null {
  if (!field) return null;
  const element = findElementByRule(context, field.rule);
  if (!element) return null;
  return readFieldValue(element, field);
}

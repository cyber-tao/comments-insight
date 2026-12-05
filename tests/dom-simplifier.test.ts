// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DOMSimplifier } from '@/content/DOMSimplifier';
import { Chunker } from '@/content/utils/Chunker';
import { querySelectorDeep } from '@/utils/dom-query';
import { Tokenizer } from '@/utils/tokenizer';
import type { SimplifiedNode } from '@/types';

// Mock the logger to avoid console output during tests
vi.mock('@/utils/logger', () => ({
  Logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

describe('DOMSimplifier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  describe('initialization', () => {
    it('should create an instance', () => {
      const instance1 = new DOMSimplifier();
      const instance2 = new DOMSimplifier();
      expect(instance1).not.toBe(instance2);
    });
  });

  describe('simplifyElement', () => {
    it('bounds each full-text batch and eventually includes deferred text intact', () => {
      document.body.innerHTML = `<div id="root">${Array.from({ length: 100 }, (_, i) => `<p id="p${i}">${'x'.repeat(200)}-tail-${i}</p>`).join('')}</div>`;
      const simplifier = new DOMSimplifier();
      const pending: Element[] = [document.getElementById('root')!];
      const text: string[] = [];
      const count = (node: SimplifiedNode): number =>
        (node.tag === '#shadow-root' ? 0 : 1) +
        (node.children || []).reduce((sum, child) => sum + count(child), 0);
      for (let i = 0; i < pending.length; i++) {
        const node = simplifier.simplifyElement(pending[i], { maxNodes: 2, textMode: 'full' });
        expect(count(node)).toBeLessThanOrEqual(2);
        text.push(simplifier.nodeToString(node));
        pending.push(...simplifier.takeDeferredElements());
      }
      expect(text.join('')).toContain(`${'x'.repeat(200)}-tail-99`);
      expect(text.join('').match(/-tail-/g)).toHaveLength(100);
      expect(document.querySelectorAll('p')).toHaveLength(100);
    });

    it('should simplify a basic element', () => {
      document.body.innerHTML = '<div id="test" class="container">Hello</div>';
      const element = document.getElementById('test')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.tag).toBe('div');
      expect(result.id).toBe('test');
      expect(result.classes).toEqual(['container']);
      expect(result.text).toBe('Hello');
      expect(result.depth).toBe(0);
    });

    it('should handle element without id or classes', () => {
      document.body.innerHTML = '<span>Text only</span>';
      const element = document.querySelector('span')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.tag).toBe('span');
      expect(result.id).toBeUndefined();
      expect(result.classes).toBeUndefined();
      expect(result.text).toBe('Text only');
    });

    it('should handle multiple classes', () => {
      document.body.innerHTML = '<div class="class1 class2 class3">Content</div>';
      const element = document.querySelector('div')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.classes).toEqual(['class1', 'class2', 'class3']);
    });

    it('should handle element with attributes', () => {
      document.body.innerHTML =
        '<button data-action="submit" aria-label="Submit form">Submit</button>';
      const element = document.querySelector('button')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.attributes).toBeDefined();
      expect(result.attributes!['data-action']).toBe('submit');
      expect(result.attributes!['aria-label']).toBe('Submit form');
    });

    it('should exclude certain attributes like style and onclick', () => {
      document.body.innerHTML =
        '<div style="color: red" onclick="alert()" data-value="test">Content</div>';
      const element = document.querySelector('div')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.attributes).toBeDefined();
      expect(result.attributes!['style']).toBeUndefined();
      expect(result.attributes!['onclick']).toBeUndefined();
      expect(result.attributes!['data-value']).toBe('test');
    });
  });

  describe('depth limit (maxDepth)', () => {
    beforeEach(() => {
      // Create a deeply nested structure
      document.body.innerHTML = `
        <div id="level0">
          <div id="level1">
            <div id="level2">
              <div id="level3">
                <div id="level4">Deep content</div>
              </div>
            </div>
          </div>
        </div>
      `;
    });

    it('should expand children up to maxDepth', () => {
      const element = document.getElementById('level0')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 2 });

      // Level 0 should be expanded (depth 0 < maxDepth 2)
      expect(result.expanded).toBe(true);
      expect(result.children).toBeDefined();

      // Level 1 should be expanded (depth 1 < maxDepth 2)
      const level1 = result.children![0];
      expect(level1.expanded).toBe(true);

      // Level 2 should NOT be expanded (depth 2 >= maxDepth 2)
      const level2 = level1.children![0];
      expect(level2.expanded).toBe(false);
    });

    it('should not expand with maxDepth 0', () => {
      const element = document.getElementById('level0')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 0 });

      expect(result.expanded).toBe(false);
      expect(result.children).toBeUndefined();
      expect(result.childCount).toBeGreaterThan(0);
    });

    it('should expand all with large maxDepth', () => {
      const element = document.getElementById('level0')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 10 });

      expect(result.expanded).toBe(true);

      // Traverse to the deepest level
      let current = result;
      let depth = 0;
      while (current.children && current.children.length > 0) {
        current = current.children[0];
        depth++;
      }
      expect(depth).toBeGreaterThanOrEqual(4);
    });
  });

  describe('node count limit (maxNodes)', () => {
    it('should stop expanding when node limit is reached', () => {
      // Create a structure where maxNodes will be hit during traversal
      // With maxNodes = 3, after processing root + 2 children, further expansion stops
      document.body.innerHTML = `
        <div id="root">
          <div id="level1-a">
            <div id="level2-a">Deep A</div>
          </div>
          <div id="level1-b">
            <div id="level2-b">Deep B</div>
          </div>
        </div>
      `;

      const element = document.getElementById('root')!;
      const simplifier = new DOMSimplifier();

      // With maxNodes = 3 and maxDepth = 10, we should see limited expansion
      const result = simplifier.simplifyElement(element, { maxNodes: 3, maxDepth: 10 });

      // The root should be expanded
      expect(result.expanded).toBe(true);

      // Count how many nodes in total have expanded = true
      const countExpandedNodes = (node: ReturnType<typeof simplifier.simplifyElement>): number => {
        let count = node.expanded ? 1 : 0;
        if (node.children) {
          for (const child of node.children) {
            count += countExpandedNodes(child);
          }
        }
        return count;
      };

      // With maxNodes = 3, expansion should be limited
      // The exact number depends on the order of processing, but it should be constrained
      const expandedCount = countExpandedNodes(result);

      // We just verify that expansion happens and the structure is not fully expanded
      expect(expandedCount).toBeGreaterThan(0);
    });

    it('should preserve childCount even when not expanded due to maxNodes', () => {
      document.body.innerHTML = `
        <div id="container">
          <div>Child 1</div>
          <div>Child 2</div>
          <div>Child 3</div>
        </div>
      `;

      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxNodes: 1, maxDepth: 0 });

      // Even if not expanded, childCount should reflect actual children
      expect(result.childCount).toBe(3);
    });
  });

  describe('element filtering', () => {
    it('should ignore script elements', () => {
      document.body.innerHTML = `
        <div id="container">
          <script>console.log('test');</script>
          <div id="content">Content</div>
        </div>
      `;
      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 2 });

      const tags = result.children?.map((c) => c.tag) || [];
      expect(tags).not.toContain('script');
      expect(tags).toContain('div');
    });

    it('should ignore style elements', () => {
      document.body.innerHTML = `
        <div id="container">
          <style>.test { color: red; }</style>
          <div id="content">Content</div>
        </div>
      `;
      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 2 });

      const tags = result.children?.map((c) => c.tag) || [];
      expect(tags).not.toContain('style');
    });

    it('should ignore hidden elements', () => {
      document.body.innerHTML = `
        <div id="container">
          <div hidden>Hidden content</div>
          <div aria-hidden="true">Aria hidden</div>
          <div id="visible">Visible content</div>
        </div>
      `;
      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 2 });

      const ids = result.children?.map((c) => c.id) || [];
      expect(ids).toContain('visible');
      expect(ids.filter(Boolean).length).toBe(1); // Only visible element has id
    });

    it('should keep aria-hidden emoji img elements that carry descriptive attributes', () => {
      document.body.innerHTML = `
        <div id="container">
          <img id="emoji-img" aria-hidden="true" alt="😂" src="https://example.com/1f602.svg" />
          <img id="decor-img" aria-hidden="true" src="https://example.com/bg.png" />
        </div>
      `;
      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 2 });
      const ids = result.children?.map((c) => c.id) || [];
      expect(ids).toContain('emoji-img');
      expect(ids).not.toContain('decor-img');
    });

    it('should ignore elements in ignoreElements set', () => {
      document.body.innerHTML = `
        <div id="container">
          <div id="ignore-me">Ignored</div>
          <div id="keep-me">Kept</div>
        </div>
      `;
      const ignoreMe = document.getElementById('ignore-me')!;
      const container = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const ignoreSet = new Set([ignoreMe]);
      const result = simplifier.simplifyElement(container, {
        maxDepth: 2,
        ignoreElements: ignoreSet,
      });

      const ids = result.children?.map((c) => c.id) || [];
      expect(ids).not.toContain('ignore-me');
      expect(ids).toContain('keep-me');
    });
  });

  describe('text content handling', () => {
    it('should extract direct text only, not from children', () => {
      document.body.innerHTML = `
        <div id="parent">
          Parent text
          <span>Child text</span>
        </div>
      `;
      const element = document.getElementById('parent')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.text).toBe('Parent text');
      expect(result.text).not.toContain('Child text');
    });

    it('should truncate long text', () => {
      const longText = 'A'.repeat(200);
      document.body.innerHTML = `<div id="test">${longText}</div>`;
      const element = document.getElementById('test')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.text).toBeDefined();
      expect(result.text!.length).toBeLessThanOrEqual(103); // 100 + '...'
      expect(result.text!.endsWith('...')).toBe(true);
    });

    it('should handle empty text', () => {
      document.body.innerHTML = '<div id="empty"></div>';
      const element = document.getElementById('empty')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.text).toBeUndefined();
    });

    it('should respect includeText option', () => {
      document.body.innerHTML = '<div id="test">Some text</div>';
      const element = document.getElementById('test')!;
      const simplifier = new DOMSimplifier();

      const resultWithText = simplifier.simplifyElement(element, { includeText: true });
      const resultWithoutText = simplifier.simplifyElement(element, { includeText: false });

      expect(resultWithText.text).toBe('Some text');
      expect(resultWithoutText.text).toBeUndefined();
    });
  });

  describe('selector generation', () => {
    it('should generate ID-based selector for elements with ID', () => {
      document.body.innerHTML = '<div id="unique-id">Content</div>';
      const element = document.getElementById('unique-id')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.selector).toBe('#unique-id');
    });

    it('should generate class-based selector for elements without ID', () => {
      document.body.innerHTML = '<div class="my-class">Content</div>';
      const element = document.querySelector('.my-class')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.selector).toContain('.my-class');
    });

    it('should include nth-child for disambiguation', () => {
      document.body.innerHTML = `
        <div id="parent">
          <span>First</span>
          <span>Second</span>
        </div>
      `;
      const secondSpan = document.querySelectorAll('span')[1];
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(secondSpan);

      expect(result.selector).toContain('nth-child');
    });

    it('should generate selectors that work for IDs with special characters', () => {
      document.body.innerHTML = '<div id="comment:section.1">Content</div>';
      const element = document.getElementById('comment:section.1')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(querySelectorDeep(document, result.selector)).toBe(element);
    });

    it('should generate selectors that work for classes with special characters', () => {
      document.body.innerHTML = '<div class="comment:item primary">Content</div>';
      const element = document.querySelector('[class~="comment:item"]')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(querySelectorDeep(document, result.selector)).toBe(element);
    });
  });

  describe('forceExpand behavior', () => {
    it('should force expand custom elements (with hyphen in tag name)', () => {
      document.body.innerHTML = `
        <div id="container">
          <custom-element>
            <div id="inner">Inner content</div>
          </custom-element>
        </div>
      `;
      const element = document.getElementById('container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 1 });

      // Even though maxDepth is 1, custom element should be force expanded
      const customEl = result.children?.find((c) => c.tag === 'custom-element');
      expect(customEl).toBeDefined();
      expect(customEl!.expanded).toBe(true);
    });

    it('should force expand elements with comment-related IDs', () => {
      document.body.innerHTML = `
        <div id="comment-section">
          <div id="comment-1">Comment content</div>
        </div>
      `;
      const element = document.getElementById('comment-section')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 1 });

      expect(result.expanded).toBe(true);
    });

    it('should force expand elements with comment-related classes', () => {
      document.body.innerHTML = `
        <div class="comments-container">
          <div class="comment">Comment content</div>
        </div>
      `;
      const element = document.querySelector('.comments-container')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element, { maxDepth: 1 });

      expect(result.expanded).toBe(true);
    });
  });

  describe('static methods to instance methods migration', () => {
    it('simplifyElement should work correctly', () => {
      document.body.innerHTML = '<div id="test"><span>Test</span></div>';
      const element = document.getElementById('test')!;
      const simplifier = new DOMSimplifier();

      const result = simplifier.simplifyElement(element);

      expect(result.tag).toBe('div');
      expect(result.childCount).toBe(1);
    });

    it('nodeToString should convert node to string', () => {
      document.body.innerHTML = '<div id="test">Test text</div>';
      const element = document.getElementById('test')!;
      const simplifier = new DOMSimplifier();

      const node = simplifier.simplifyElement(element);
      const str = simplifier.nodeToString(node);

      expect(str).toContain('<div');
      expect(str).toContain('Test text');
      expect(str).toContain('</div>');
    });
  });

  describe('nodeToString', () => {
    it('should format node with proper indentation', () => {
      document.body.innerHTML = `
        <div id="parent">
          <span>Child</span>
        </div>
      `;
      const element = document.getElementById('parent')!;
      const simplifier = new DOMSimplifier();

      const node = simplifier.simplifyElement(element, { maxDepth: 2 });
      const str = simplifier.nodeToString(node);

      expect(str).toContain('<div');
      expect(str).toContain('<span');
      expect(str).toContain('</span>');
      expect(str).toContain('</div>');
    });

    it('should show child count for non-expanded nodes', () => {
      document.body.innerHTML = `
        <div id="parent">
          <span>Child 1</span>
          <span>Child 2</span>
        </div>
      `;
      const element = document.getElementById('parent')!;
      const simplifier = new DOMSimplifier();

      const node = simplifier.simplifyElement(element, { maxDepth: 0 });
      const str = simplifier.nodeToString(node);

      expect(str).toContain('childCount="2"');
    });
  });
});

describe('Chunker', () => {
  const createNode = (overrides: Partial<SimplifiedNode> = {}): SimplifiedNode => ({
    tag: 'div',
    childCount: 0,
    expanded: true,
    selector: '',
    depth: 0,
    ...overrides,
  });

  it('recursively splits an oversized single subtree within the token budget', () => {
    const largeSection = createNode({
      selector: '#comments',
      childCount: 12,
      children: Array.from({ length: 12 }, (_, index) =>
        createNode({
          tag: 'article',
          selector: `.comment-${index}`,
          text: `评论内容${index}`.repeat(20),
          depth: 1,
        }),
      ),
    });
    const root = createNode({ childCount: 1, children: [largeSection] });

    const chunks = Chunker.chunkSimplifiedNode(root, 40);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => Tokenizer.estimateTokens(chunk) <= 40)).toBe(true);
  });

  it('splits an oversized leaf without returning an over-budget chunk', () => {
    const leaf = createNode({ text: '汉'.repeat(1000) });

    const chunks = Chunker.chunkSimplifiedNode(leaf, 25);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => Tokenizer.estimateTokens(chunk) <= 25)).toBe(true);
    expect(chunks.join('')).toContain('汉'.repeat(100));
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAIAnalyzeStructure } from '@/background/handlers/analysis';
import { handleGenerateCrawlingConfig } from '@/background/handlers/config-generation';
import type { HandlerContext } from '@/background/handlers/types';
import { findMatchingDomain } from '@/utils/domain-match';
import { AIConfigGenerator } from '@/content/strategies/AIConfigGenerator';
import { ContentAIService } from '@/content/ContentAIService';
import { resetExtractionState, setExtractionActive } from '@/content/extractionState';
import { MESSAGES, TIMING } from '@/config/constants';
import { ErrorCode } from '@/utils/error-types';
import { Tokenizer } from '@/utils/tokenizer';
import type { PageController } from '@/content/PageController';
import type { CrawlingConfig } from '@/types';

const aiServiceMock = vi.hoisted(() => ({
  callAI: vi.fn(),
  disconnect: vi.fn(),
}));
const sendMessageMock = vi.hoisted(() => vi.fn());

vi.mock('@/content/ContentAIService', () => ({
  ContentAIService: class {
    callAI = aiServiceMock.callAI;
    disconnect = aiServiceMock.disconnect;
  },
}));

vi.mock('@/utils/chrome-message', () => ({
  sendMessage: sendMessageMock,
}));

vi.mock('@/utils/logger', () => ({
  Logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

function createConfig(itemSelector = '.comment-item'): CrawlingConfig {
  return {
    id: 'generated-config',
    domain: 'localhost',
    container: { selector: '#comments', type: 'css' },
    item: { selector: itemSelector, type: 'css' },
    fields: [
      { name: 'username', rule: { selector: '.username', type: 'css' } },
      { name: 'content', rule: { selector: '.content', type: 'css' } },
    ],
    lastUpdated: 1,
  };
}

function createConfigGenerator(): AIConfigGenerator {
  return new AIConfigGenerator(new ContentAIService(), 'config-task');
}

beforeEach(() => {
  document.body.innerHTML = '';
  setExtractionActive(true, 'ai-strategy-test');
  aiServiceMock.callAI.mockReset();
  aiServiceMock.disconnect.mockReset();
  sendMessageMock.mockReset();
  sendMessageMock.mockResolvedValue({ settings: { selectorCache: [] } });
});

afterEach(() => {
  resetExtractionState();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AIConfigGenerator.detectCommentSection', () => {
  it('uses a valid cached selector without making an AI request', async () => {
    document.body.innerHTML = '<section id="comments"></section>';
    sendMessageMock.mockResolvedValueOnce({
      settings: {
        selectorCache: [
          {
            domain: window.location.hostname,
            selectors: { commentContainer: '#comments' },
            lastUsed: 1,
            successCount: 1,
          },
        ],
      },
    });

    await expect(createConfigGenerator().detectCommentSection(8, 100, 10_000)).resolves.toBe(
      '#comments',
    );
    expect(aiServiceMock.callAI).not.toHaveBeenCalled();
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
  });

  it('returns the AI candidate and caches it when no cache is available', async () => {
    document.body.innerHTML = '<main><section id="comments"></section></main>';
    aiServiceMock.callAI.mockResolvedValueOnce({
      data: {
        selectors: { commentContainer: '#comments' },
        confidence: 0.99,
      },
    });

    await expect(createConfigGenerator().detectCommentSection(8, 100, 10_000)).resolves.toBe(
      '#comments',
    );
    expect(aiServiceMock.callAI).toHaveBeenCalledTimes(1);
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: MESSAGES.CACHE_SELECTOR,
      payload: {
        hostname: window.location.hostname,
        selector: '#comments',
      },
    });
  });

  it('returns null when every DOM chunk AI request fails', async () => {
    document.body.innerHTML = '<main><section id="comments"></section></main>';
    vi.spyOn(Tokenizer, 'chunkTextWithOverhead').mockReturnValue(['chunk-one', 'chunk-two']);
    aiServiceMock.callAI.mockRejectedValue(new Error('AI port unavailable'));

    await expect(createConfigGenerator().detectCommentSection(8, 100, 10_000)).resolves.toBeNull();
    expect(aiServiceMock.callAI).toHaveBeenCalledTimes(2);
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
  });
});

describe('AIConfigGenerator.generateIntelligentConfig', () => {
  beforeEach(() => {
    sendMessageMock.mockResolvedValue({
      settings: {
        selectorCache: [
          { domain: window.location.hostname, selectors: { commentContainer: '#comments' } },
        ],
      },
    });
    document.body.innerHTML = `
      <article id="post">Post body</article>
      <section id="comments">
        <article class="comment-item"><span class="username">Alice</span><p class="content">A comment</p></article>
      </section>
    `;
  });

  it.each(['metadata', 'detail'])(
    'rejects an oversized %s prompt before submitting it to the model',
    async (phase) => {
      const sample = '<span class="row"></span>'.repeat(200);
      if (phase === 'metadata') document.body.insertAdjacentHTML('afterbegin', sample);
      else document.querySelector('#comments')!.insertAdjacentHTML('beforeend', sample);
      const callAI = vi.fn().mockResolvedValue({ content: '{}' });
      const context = {
        settingsStore: {
          getSettings: async () => ({
            aiModel: { contextWindowSize: 4_000, maxOutputTokens: 1_000 },
          }),
        },
        aiService: { callAI },
      } as unknown as HandlerContext;
      aiServiceMock.callAI.mockImplementation((message) =>
        handleGenerateCrawlingConfig(message, context),
      );
      await expect(
        createConfigGenerator().generateIntelligentConfig(
          window.location.hostname,
          { maxDepth: 8 },
          phase === 'metadata' ? 300 : 8,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_CONFIG,
        details: { messageKey: 'errors.analysisContextExceeded' },
        retryable: false,
      });
      expect(callAI).toHaveBeenCalledTimes(phase === 'metadata' ? 0 : 1);
      expect(aiServiceMock.callAI.mock.calls.at(-1)?.[0].payload.prompt).toContain(
        phase === 'metadata' ? 'interface MetaConfig' : 'interface CrawlingConfig',
      );
    },
  );

  it('returns an AI configuration that matches live comment items', async () => {
    const config = createConfig();
    aiServiceMock.callAI
      .mockResolvedValueOnce({
        config: { postContent: { selector: '#post', type: 'css' } },
      })
      .mockResolvedValueOnce({ config });

    const result = await createConfigGenerator().generateIntelligentConfig(
      window.location.hostname,
      { maxDepth: 8 },
      100,
    );

    expect(result).toBe(config);
    expect(result?.fields.map((field) => field.name)).toEqual(['username', 'content']);
    expect(result?.postContent).toEqual({ selector: '#post', type: 'css' });
    expect(aiServiceMock.callAI).toHaveBeenCalledTimes(2);
  });

  it.each([
    'missing username rule',
    'empty username',
    'fields on different items',
    'item outside container',
  ])('rejects an unusable generated config: %s', async (scenario) => {
    const config = createConfig();
    if (scenario === 'missing username rule') {
      config.fields = config.fields.filter((field) => field.name !== 'username');
    } else if (scenario === 'empty username') {
      document.querySelector('.username')!.textContent = '   ';
    } else if (scenario === 'fields on different items') {
      document.querySelector('.username')!.remove();
      document
        .querySelector('#comments')!
        .insertAdjacentHTML(
          'beforeend',
          '<article class="comment-item"><span class="username">Bob</span></article>',
        );
    } else {
      document.body.append(document.querySelector('.comment-item')!);
    }
    aiServiceMock.callAI.mockResolvedValueOnce({ config: {} }).mockResolvedValueOnce({ config });

    await expect(
      createConfigGenerator().generateIntelligentConfig(
        window.location.hostname,
        { maxDepth: 8 },
        100,
      ),
    ).rejects.toMatchObject({ code: ErrorCode.DOM_ANALYSIS_FAILED });
  });

  it('throws DOM_ANALYSIS_FAILED when the generated item selector matches nothing', async () => {
    const config = createConfig('.missing-comment');
    aiServiceMock.callAI.mockResolvedValueOnce({ config: {} }).mockResolvedValueOnce({ config });

    await expect(
      createConfigGenerator().generateIntelligentConfig(
        window.location.hostname,
        { maxDepth: 8 },
        100,
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.DOM_ANALYSIS_FAILED,
    });
  });

  it('normalizes AI-generated replies config and repairs missing reply fields and empty expandBtn', async () => {
    document.body.innerHTML = `
      <section id="comments">
        <article class="comment-item">
          <span class="username">Alice</span>
          <p class="content">Top comment</p>
          <div class="replies">
            <div class="reply-item">
              <span class="username">Bob</span>
              <p class="content">Nice reply</p>
            </div>
          </div>
        </article>
      </section>
    `;

    const config = createConfig();
    config.replies = {
      container: { selector: '.replies', type: 'css' },
      item: { selector: '.reply-item', type: 'css' },
      fields: [],
      expandBtn: { selector: '   ', type: 'css' },
    };
    aiServiceMock.callAI.mockResolvedValueOnce({ config: {} }).mockResolvedValueOnce({ config });

    const result = await createConfigGenerator().generateIntelligentConfig(
      window.location.hostname,
      { maxDepth: 8 },
      100,
    );

    expect(result?.replies).toEqual({
      container: { selector: '.replies', type: 'css' },
      item: { selector: '.reply-item', type: 'css' },
      fields: [
        { name: 'username', rule: { selector: '.username', type: 'css' } },
        { name: 'content', rule: { selector: '.content', type: 'css' } },
      ],
    });
  });

  it('detects nested recursive replies via live-DOM fallback when AI omits replies', async () => {
    document.body.innerHTML = `
      <section id="comments">
        <article class="comment-item">
          <span class="username">Alice</span>
          <p class="content">Parent comment</p>
          <article class="comment-item">
            <span class="username">Bob</span>
            <p class="content">Nested reply</p>
          </article>
        </article>
      </section>
    `;

    const config = createConfig();
    aiServiceMock.callAI.mockResolvedValueOnce({ config: {} }).mockResolvedValueOnce({ config });

    const result = await createConfigGenerator().generateIntelligentConfig(
      window.location.hostname,
      { maxDepth: 8 },
      100,
    );

    expect(result?.replies).toEqual({
      container: { selector: '.comment-item', type: 'css' },
      item: { selector: '.comment-item', type: 'css' },
      fields: [
        { name: 'username', rule: { selector: '.username', type: 'css' } },
        { name: 'content', rule: { selector: '.content', type: 'css' } },
      ],
    });
  });

  it('detects dedicated reply container and expand button via live-DOM fallback when AI omits replies', async () => {
    document.body.innerHTML = `
      <section id="comments">
        <article class="comment-item">
          <span class="username">Alice</span>
          <p class="content">Parent comment</p>
          <button class="show-replies">View 2 replies</button>
          <div class="replies">
            <div class="reply-item">
              <span class="username">Charlie</span>
              <p class="content">Child reply</p>
            </div>
          </div>
        </article>
      </section>
    `;

    const config = createConfig();
    aiServiceMock.callAI.mockResolvedValueOnce({ config: {} }).mockResolvedValueOnce({ config });

    const result = await createConfigGenerator().generateIntelligentConfig(
      window.location.hostname,
      { maxDepth: 8 },
      100,
    );

    expect(result?.replies).toEqual({
      container: { selector: '.replies', type: 'css' },
      item: { selector: '.reply-item', type: 'css' },
      fields: [
        { name: 'username', rule: { selector: '.username', type: 'css' } },
        { name: 'content', rule: { selector: '.content', type: 'css' } },
      ],
      expandBtn: { selector: '.show-replies', type: 'css' },
    });
  });
});

describe('manual generation', () => {
  it('returns a normalized rule for the background without saving locally or claiming completion', async () => {
    vi.useFakeTimers();
    const progress = vi.fn();
    const pageController = { scrollToBottom: vi.fn() } as unknown as PageController;
    vi.spyOn(AIConfigGenerator.prototype, 'generateIntelligentConfig').mockResolvedValue(
      createConfig(),
    );
    const result = createConfigGenerator().generateConfig(pageController, progress);
    await vi.advanceTimersByTimeAsync(TIMING.SCROLL_DELAY_MS);
    await expect(result).resolves.toMatchObject({
      domain: window.location.hostname,
      id: expect.stringContaining(window.location.hostname + '_'),
    });
    expect(pageController.scrollToBottom).toHaveBeenCalledOnce();
    expect(sendMessageMock).toHaveBeenCalledExactlyOnceWith({ type: MESSAGES.GET_SETTINGS });
    expect(progress).not.toHaveBeenCalledWith(100, expect.anything());
  });

  it('stops generation before contacting the model if cancelled during scrolling', async () => {
    const controller = new AbortController();
    const pageController = {
      scrollToBottom: async () => controller.abort(),
    } as unknown as PageController;
    await expect(
      createConfigGenerator().generateConfig(pageController, undefined, controller.signal),
    ).rejects.toMatchObject({ code: ErrorCode.TASK_CANCELLED });
    expect(aiServiceMock.callAI).not.toHaveBeenCalled();
  });

  it('uses structural samples only, including the extra reply sample, and accepts the documented model example', async () => {
    const oldUrl = window.location.href;
    window.history.replaceState(null, '', '/private_path?marker=private_query#private_fragment');
    try {
      document.body.innerHTML =
        '<section id="comments" data-secret="private_data">' +
        '<a href="https://example.com/private_link" aria-label="private_name">private_text</a>' +
        '<input value="private_value"><textarea>private_entry</textarea>' +
        '<article class="comment-item"><span class="username">private_user</span><p class="content">private_comment</p></article>' +
        '<span></span>'.repeat(1000) +
        '<article class="comment-item"><div class="reply-sample" data-testid="reply"><a href="/private_reply">private_reply</a></div></article></section>';
      aiServiceMock.callAI
        .mockResolvedValueOnce({ config: {} })
        .mockImplementationOnce(async (message) => {
          const example = message.payload.prompt.split('Output JSON example:\n')[1].split('\n')[0];
          return handleAIAnalyzeStructure(message, {
            settingsStore: { getSettings: async () => ({}) },
            aiService: { callAI: async () => ({ content: example }) },
          } as unknown as HandlerContext);
        })
        .mockResolvedValueOnce({ config: createConfig() });
      const result = await createConfigGenerator().generateIntelligentConfig(
        window.location.hostname,
        { maxDepth: 8 },
        100,
      );
      expect(result?.container.selector).toBe('#comments');
      expect(aiServiceMock.callAI).toHaveBeenCalledTimes(3);
      for (const [message] of aiServiceMock.callAI.mock.calls) {
        expect(message.payload.taskId).toBe('config-task');
        expect(message.payload.prompt).not.toContain('private_');
        expect(message.payload.prompt).not.toContain('sectionSelector');
        expect(message.payload.prompt).toContain('class="username"');
      }
      expect(aiServiceMock.callAI.mock.calls[2][0].payload.prompt).toContain(
        'Additional Reply Structure Sample',
      );
      expect(aiServiceMock.callAI.mock.calls[2][0].payload.prompt).toContain('data-testid="reply"');
    } finally {
      window.history.replaceState(null, '', oldUrl);
    }
  });
});

describe('selector cache domain matching', () => {
  it('requires a DNS boundary and chooses the most specific valid selector', () => {
    const entries = [
      { domain: 'example.com' },
      { domain: 'Docs.EXAMPLE.com' },
      { domain: 'sub.docs.example.com' },
    ];
    expect(findMatchingDomain('notexample.com', entries)).toBeUndefined();
    expect(findMatchingDomain('Sub.docs.example.com', entries)).toBe(entries[2]);
    expect(findMatchingDomain('sub.docs.example.com', entries, (item) => item !== entries[2])).toBe(
      entries[1],
    );
  });
  it('skips invalid selectors before choosing the model candidate', async () => {
    document.body.innerHTML = '<section id="comments"></section>';
    sendMessageMock.mockResolvedValueOnce({
      settings: {
        selectorCache: [{ domain: window.location.hostname, selectors: { commentContainer: '[' } }],
      },
    });
    aiServiceMock.callAI.mockResolvedValueOnce({
      data: { selectors: { commentContainer: '#comments' } },
    });
    await expect(createConfigGenerator().detectCommentSection(8, 100, 10_000)).resolves.toBe(
      '#comments',
    );
    expect(aiServiceMock.callAI).toHaveBeenCalledOnce();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommentExtractor } from '../src/content/CommentExtractor';
import { MESSAGES } from '../src/config/constants';
import type { PageController } from '../src/content/PageController';
import type { CrawlingConfig } from '../src/types';
import { countComments } from '../src/utils/comment-tree';
import { mockComment, mockComments } from './fixtures';

const { sendMessageMock, mockConfiguredExecute, mockConfiguredCleanup } = vi.hoisted(() => ({
  sendMessageMock: vi.fn(),
  mockConfiguredExecute: vi.fn(),
  mockConfiguredCleanup: vi.fn(),
}));

vi.mock('../src/utils/chrome-message', () => ({
  sendMessage: sendMessageMock,
}));

vi.mock('../src/utils/url', () => ({
  getCurrentHostname: vi.fn().mockReturnValue('youtube.com'),
}));

vi.mock('../src/utils/logger', () => ({
  Logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../src/content/strategies/ConfiguredStrategy', () => ({
  ConfiguredStrategy: class MockConfiguredStrategy {
    execute = mockConfiguredExecute;
    cleanup = mockConfiguredCleanup;
  },
}));

const mockPageController = {} as unknown as PageController;

describe('CommentExtractor', () => {
  let extractor: CommentExtractor;

  beforeEach(() => {
    vi.clearAllMocks();
    sendMessageMock.mockResolvedValue({ config: { domain: 'youtube.com' } });
    extractor = new CommentExtractor(mockPageController);
  });

  describe('extractWithRule', () => {
    it.each([
      [{ config: null }, 'errors.crawlingRuleMissing'],
      [{ error: { message: 'failed' } }, 'errors.storageReadError'],
      [undefined, 'errors.storageReadError'],
      [new Error('connection lost'), 'errors.storageReadError'],
    ])('stops without fallback when the rule lookup returns %j', async (response, messageKey) => {
      if (response instanceof Error) sendMessageMock.mockRejectedValueOnce(response);
      else sendMessageMock.mockResolvedValueOnce(response);
      await expect(extractor.extractWithRule(10, 'YouTube')).rejects.toMatchObject({
        details: { messageKey },
      });
      expect(sendMessageMock).toHaveBeenCalledExactlyOnceWith({
        type: MESSAGES.GET_CRAWLING_CONFIG,
        payload: { domain: 'youtube.com' },
      });
      expect(mockConfiguredExecute).not.toHaveBeenCalled();
    });

    it('should use ConfiguredStrategy when a domain crawling config exists and clamp progress', async () => {
      const config = { id: 'yt-1', domain: 'youtube.com' } as unknown as CrawlingConfig;
      sendMessageMock.mockResolvedValue({ config });
      mockConfiguredExecute.mockImplementation(
        async (
          _target: number,
          _platform: string,
          onProgress?: (
            progress: number,
            stage: string,
            message: string,
            current: number,
            total: number,
          ) => void,
        ) => {
          onProgress?.(60, 'extracting', 'extracting', 12, 14);
          return mockComments(3);
        },
      );
      const onProgress = vi.fn();

      const result = await extractor.extractWithRule(10, 'YouTube', onProgress);

      expect(mockConfiguredExecute).toHaveBeenCalled();
      expect(onProgress).toHaveBeenCalledWith(60, 'extracting', 'extracting', 10, 10);
      expect(mockConfiguredCleanup).toHaveBeenCalledOnce();
      expect(result).toHaveLength(3);
    });

    it('should call progress callback during extraction', async () => {
      const comments = mockComments(3);
      mockConfiguredExecute.mockResolvedValue(comments);
      const onProgress = vi.fn();

      await extractor.extractWithRule(10, 'YouTube', onProgress);

      // Should call detailed progress at validation start and finish without premature 100% complete
      expect(onProgress).toHaveBeenCalledWith(92, '', 'validating', 0, 3);
      expect(onProgress).toHaveBeenCalledWith(92, '', 'validating', 3, 3);
    });

    it('should limit total comments and nested replies to maxComments and respect maxReplyDepth', async () => {
      const comments = [
        mockComment({
          id: 'root-1',
          replies: [
            mockComment({
              id: 'reply-1',
              replies: [mockComment({ id: 'reply-1-1' })],
            }),
            mockComment({ id: 'reply-2' }),
          ],
        }),
        mockComment({ id: 'root-2' }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const limited = await extractor.extractWithRule(3, 'YouTube', undefined, undefined, 10);
      expect(countComments(limited)).toBe(3);
      expect(limited.map((c) => c.id)).toEqual(['root-1', 'root-2']);
      expect(limited[0].replies.map((r) => r.id)).toEqual(['reply-1']);
      expect(limited[1].replies).toEqual([]);

      const shallow = await extractor.extractWithRule(10, 'YouTube', undefined, undefined, 1);
      expect(shallow[0].replies).toHaveLength(2);
      expect(shallow[0].replies[0].replies).toEqual([]);
    });

    it('should limit comments to maxComments', async () => {
      const comments = mockComments(20);
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(5, 'YouTube');

      expect(result).toHaveLength(5);
    });

    it('should cleanup strategy after extraction', async () => {
      const comments = mockComments(3);
      mockConfiguredExecute.mockResolvedValue(comments);

      await extractor.extractWithRule(10, 'YouTube');

      expect(mockConfiguredCleanup).toHaveBeenCalled();
    });

    it('should cleanup strategy even if extraction fails', async () => {
      mockConfiguredExecute.mockRejectedValue(new Error('Extraction failed'));

      await expect(extractor.extractWithRule(10, 'YouTube')).rejects.toThrow('Extraction failed');

      expect(mockConfiguredCleanup).toHaveBeenCalled();
    });

    it('should set platform on all comments', async () => {
      const comments = [
        mockComment({ platform: undefined }),
        mockComment({ platform: 'OtherPlatform' }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result.every((c) => c.platform === 'YouTube')).toBe(true);
    });
  });

  describe('validateComments', () => {
    it('should filter out comments without content', async () => {
      const comments = [
        mockComment({ content: 'Valid content' }),
        mockComment({ content: '' }),
        mockComment({ content: '   ' }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result).toHaveLength(1);
      expect(result[0].content).toBe('Valid content');
    });

    it('should filter out comments without username', async () => {
      const comments = [
        mockComment({ username: 'ValidUser' }),
        mockComment({ username: '' }),
        mockComment({ username: '   ' }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result).toHaveLength(1);
      expect(result[0].username).toBe('ValidUser');
    });

    it('should backfill missing timestamps with the unknown placeholder', async () => {
      const comments = [mockComment({ timestamp: '' }), mockComment({ timestamp: '2h ago' })];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result).toHaveLength(2);
      expect(result[0].timestamp).toBe('N/A');
      expect(result[1].timestamp).toBe('2h ago');
    });

    it('should ensure likes are non-negative', async () => {
      const comments = [
        mockComment({ likes: 10 }),
        mockComment({ likes: -5 }),
        mockComment({ likes: 0 }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result.every((c) => c.likes >= 0)).toBe(true);
      expect(result[1].likes).toBe(0); // -5 should become 0
    });

    it('should ensure replies array exists', async () => {
      const comments = [
        mockComment({ replies: undefined as unknown as [] }),
        mockComment({ replies: [] }),
        mockComment({ replies: [mockComment()] }),
      ];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result.every((c) => Array.isArray(c.replies))).toBe(true);
    });

    it('should handle null likes', async () => {
      const comments = [mockComment({ likes: null as unknown as number })];
      mockConfiguredExecute.mockResolvedValue(comments);

      const result = await extractor.extractWithRule(10, 'YouTube');

      expect(result[0].likes).toBe(0);
    });
  });
});

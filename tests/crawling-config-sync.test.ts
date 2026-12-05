import { describe, expect, it } from 'vitest';
import type { CrawlingConfig } from '@/types';
import {
  diffCrawlingConfigs,
  validateAndDedupeCrawlingConfigs,
} from '@/utils/crawling-config-sync';

function makeConfig(domain: string, overrides: Partial<CrawlingConfig> = {}): CrawlingConfig {
  return {
    id: `id-${domain}`,
    domain,
    siteName: domain,
    container: { selector: '.comments', type: 'css' },
    item: { selector: '.comment', type: 'css' },
    fields: [
      { name: 'username', rule: { selector: '.author', type: 'css' } },
      { name: 'content', rule: { selector: '.text', type: 'css' } },
      { name: 'timestamp', rule: { selector: '.time', type: 'css' } },
      { name: 'likes', rule: { selector: '.likes', type: 'css' } },
    ],
    lastUpdated: 1000,
    ...overrides,
  };
}

describe('utils/crawling-config-sync', () => {
  it('validates incoming configs, fills missing ids/timestamps, and deduplicates by domain', () => {
    const validated = validateAndDedupeCrawlingConfigs(
      [
        { invalid: true },
        {
          domain: ' YouTube.COM ',
          container: { selector: '#first', type: 'css' },
          item: { selector: '.item', type: 'css' },
          fields: [{ name: 'content', rule: { selector: '.body', type: 'css' } }],
        },
        {
          id: 'existing-id',
          domain: 'youtube.com',
          container: { selector: '#second', type: 'css' },
          item: { selector: '.item', type: 'css' },
          fields: [{ name: 'content', rule: { selector: '.body', type: 'css' } }],
        },
      ],
      ['existing-id'],
    );

    expect(validated).toHaveLength(1);
    expect(validated[0].domain).toBe('youtube.com');
    expect(validated[0].container.selector).toBe('#second');
    expect(validated[0].id).not.toBe('existing-id');
    expect(typeof validated[0].lastUpdated).toBe('number');
  });

  it('diffs additions, per-field updates including postTime, and respects ignoredDomains', () => {
    const local = [
      makeConfig('youtube.com'),
      makeConfig('reddit.com', { postTime: { selector: '.old-time', type: 'css' } }),
    ];
    const incoming = [
      makeConfig('youtube.com'),
      makeConfig('reddit.com', {
        postTime: { selector: 'time[datetime]', type: 'css' },
        postContent: { selector: '.post-body', type: 'css' },
      }),
      makeConfig('bilibili.com'),
      makeConfig('x.com'),
    ];

    const diff = diffCrawlingConfigs(local, incoming, {
      ignoredDomains: ['X.COM'],
      defaultChoice: 'incoming',
    });

    expect(diff.summary).toEqual({
      addedDomains: ['bilibili.com'],
      updatedDomains: ['reddit.com'],
      totalChanges: 2,
    });
    expect(diff.additions.map((c) => c.domain)).toEqual(['bilibili.com']);
    expect(diff.conflicts).toHaveLength(1);
    expect(diff.conflicts[0].diffFields).toEqual(['postContent', 'postTime']);
    expect(diff.conflicts[0].choices.postTime).toBe('incoming');
    expect(diff.diffFingerprint.length).toBeGreaterThan(0);

    const reversedIncoming = [...incoming].reverse();
    const reversedDiff = diffCrawlingConfigs(local, reversedIncoming, {
      ignoredDomains: ['x.com'],
      defaultChoice: 'incoming',
    });
    expect(reversedDiff.diffFingerprint).toBe(diff.diffFingerprint);
  });

  it('produces an empty diffFingerprint when local and incoming configs match', () => {
    const local = [makeConfig('youtube.com')];
    const incoming = [makeConfig('youtube.com', { id: 'different-id', lastUpdated: 999999 })];

    const diff = diffCrawlingConfigs(local, incoming);
    expect(diff.summary.totalChanges).toBe(0);
    expect(diff.diffFingerprint).toBe('');
  });
});

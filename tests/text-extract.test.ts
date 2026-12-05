// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ANALYSIS_FORMAT } from '@/config/constants';
import { extractTextWithEmojis, resolveEmojiImageText } from '@/content/utils/text-extract';

describe('content/utils/text-extract', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('extracts YouTube Unicode and custom emoji images inline', () => {
    document.body.innerHTML = `<div id="content-text"><span>So good</span><img alt="😂" src="https://fonts.gstatic.com/s/e/notoemoji/latest/1f602/emoji.svg" /><img alt=":cat-orange-whistling:" shared-tooltip-text=":cat-orange-whistling:" src="https://yt3.ggpht.com/emote.png" /><span>!</span></div>`;

    const el = document.getElementById('content-text')!;
    expect(extractTextWithEmojis(el)).toBe('So good😂:cat-orange-whistling:!');
  });

  it('preserves Bilibili [doge] bracketed emoji and Shadow DOM slotted content without duplication', () => {
    const richText = document.createElement('bili-rich-text');
    const shadow = richText.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<div id="contents"><slot></slot></div>';

    const span = document.createElement('span');
    span.appendChild(document.createTextNode('太强了'));
    const emoji = document.createElement('img');
    emoji.setAttribute('alt', '[doge]');
    emoji.setAttribute('src', 'https://i0.hdslb.com/bfs/emote/doge.png');
    span.appendChild(emoji);
    richText.appendChild(span);
    document.body.appendChild(richText);

    const contents = shadow.getElementById('contents')!;
    expect(extractTextWithEmojis(contents)).toBe('太强了[doge]');
    expect(extractTextWithEmojis(richText)).toBe('太强了[doge]');
  });

  it('extracts X Twemoji, flag, and keycap Unicode emojis inline', () => {
    document.body.innerHTML = `<div data-testid="tweetText"><span>Hot take</span><img alt="🔥" src="https://abs-0.twimg.com/emoji/v2/svg/1f525.svg" /><img alt="🇨🇳" src="https://abs-0.twimg.com/emoji/v2/svg/1f1e8-1f1f3.svg" /><img alt="1️⃣" src="https://abs-0.twimg.com/emoji/v2/svg/31-20e3.svg" /></div>`;

    expect(extractTextWithEmojis(document.querySelector('[data-testid="tweetText"]')!)).toBe(
      'Hot take🔥🇨🇳1️⃣',
    );
  });

  it('falls back to [emoji] for descriptive-less Xiaohongshu emoji images', () => {
    document.body.innerHTML = `
      <div class="note-text">
        哈哈<img class="note-content-emoji" alt="" src="https://picasso-static.xiaohongshu.com/fe-platform/abc.png" />笑死
      </div>
    `;

    expect(extractTextWithEmojis(document.querySelector('.note-text')!)).toBe(
      `哈哈${ANALYSIS_FORMAT.EMOJI_IMAGE_PLACEHOLDER}笑死`,
    );
  });

  it('wraps plain word descriptions in brackets and truncates overly long alt labels', () => {
    const longAlt = 'a'.repeat(150);
    document.body.innerHTML = `
      <div id="wrap">
        hello<img alt="smile" /><img alt="赞" /><img alt="${longAlt}" />world
      </div>
    `;

    const wrap = document.getElementById('wrap')!;
    expect(extractTextWithEmojis(wrap)).toBe(`hello[smile][赞][${'a'.repeat(120)}]world`);
  });

  it('follows attribute priority and supports data-* fallback attributes', () => {
    const imgDataAlias = document.createElement('img');
    imgDataAlias.setAttribute('data-alias', 'thumbsup');
    expect(resolveEmojiImageText(imgDataAlias)).toBe('[thumbsup]');

    const imgSharedTooltip = document.createElement('img');
    imgSharedTooltip.setAttribute('shared-tooltip-text', ':custom_wave:');
    expect(resolveEmojiImageText(imgSharedTooltip)).toBe(':custom_wave:');

    const imgTitleOverData = document.createElement('img');
    imgTitleOverData.setAttribute('title', '[生气]');
    imgTitleOverData.setAttribute('data-emoji', 'angry');
    expect(resolveEmojiImageText(imgTitleOverData)).toBe('[生气]');
  });

  it('extracts CSS-sprite role="img" nodes when text is empty', () => {
    document.body.innerHTML = `
      <div id="sprite">nice <span role="img" aria-label="thumbs up"></span> job</div>
    `;
    expect(extractTextWithEmojis(document.getElementById('sprite')!)).toBe('nice [thumbs up] job');
  });

  it('filters out spacer trackers, hidden nodes, script/style, and non-emoji aria-hidden images', () => {
    document.body.innerHTML = `
      <div id="clean">
        keep
        <img src="https://cdn.example.com/spacer.gif" />
        <img aria-hidden="true" src="https://cdn.example.com/decorative-border.png" />
        <img aria-hidden="true" class="comment-emoji" src="https://cdn.example.com/emote-1.png" />
        <span hidden>secret</span>
        <script>const x = 1;</script>
        <style>.a{}</style>
      </div>
    `;

    const extracted = extractTextWithEmojis(document.getElementById('clean')!).replace(/\s+/g, ' ');
    expect(extracted).toBe(`keep ${ANALYSIS_FORMAT.EMOJI_IMAGE_PLACEHOLDER}`);
  });

  it('returns non-empty string for emoji-only comment elements', () => {
    document.body.innerHTML = `<div id="only"><img alt="👍" /></div>`;
    expect(extractTextWithEmojis(document.getElementById('only')!)).toBe('👍');
  });
});

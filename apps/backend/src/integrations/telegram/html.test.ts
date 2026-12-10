import { describe, expect, it } from 'vitest';
import { escapeHtml, renderHtml, tgHtml, telegramTextMaxLength, truncateText } from './html.ts';

describe('escapeHtml', () => {
  it.each<[string, string, string]>([
    ['less-than', '<', '&lt;'],
    ['greater-than', '>', '&gt;'],
    ['ampersand', '&', '&amp;'],
    ['double quote', '"', '&quot;'],
    ['all special characters at once', `<&>"`, '&lt;&amp;&gt;&quot;'],
    ['user content that looks like a tag', '<b>not bold</b>', '&lt;b&gt;not bold&lt;/b&gt;'],
    ['an entity written by the user, kept literal', '&amp; &#39;', '&amp;amp; &amp;#39;'],
    ['text without special characters', 'Liverpool 2:1 Arsenal', 'Liverpool 2:1 Arsenal'],
    ['characters Telegram does not require escaped', `' / \\ * _ [ ]`, `' / \\ * _ [ ]`],
    ['non-ASCII text and emoji', 'Úloha č. 3 ⚽', 'Úloha č. 3 ⚽'],
    ['the empty string', '', ''],
  ])('escapes %s', (_case, text, escaped) => {
    expect(escapeHtml(text)).toBe(escaped);
  });
});

describe('html', () => {
  it('keeps the literal markup and escapes interpolated user content', () => {
    const title = 'Exam <Networks> & "Security"';

    expect(renderHtml(tgHtml`<b>${title}</b>\n${'due 9:00'}`)).toBe(
      '<b>Exam &lt;Networks&gt; &amp; &quot;Security&quot;</b>\ndue 9:00',
    );
  });

  it('keeps an attribute closed whatever the value contains', () => {
    const href = 'https://example.com/?a=1&b="2"><script>';

    expect(renderHtml(tgHtml`<a href="${href}">link</a>`)).toBe(
      '<a href="https://example.com/?a=1&amp;b=&quot;2&quot;&gt;&lt;script&gt;">link</a>',
    );
  });

  it('inserts nested html without escaping it again', () => {
    const score = tgHtml`<tg-spoiler>${'2 < 3'}</tg-spoiler>`;

    expect(renderHtml(tgHtml`<b>Result</b> ${score} at ${90}'`)).toBe(
      "<b>Result</b> <tg-spoiler>2 &lt; 3</tg-spoiler> at 90'",
    );
  });

  it('builds a message from a template without values', () => {
    expect(renderHtml(tgHtml`<i>Test message</i>`)).toBe('<i>Test message</i>');
  });

  it('places values at the start and end of the template', () => {
    expect(renderHtml(tgHtml`${'<'}${'>'}`)).toBe('&lt;&gt;');
  });
});

describe('truncateText', () => {
  it.each<[string, string, number, string]>([
    ['text within the limit', 'short', 10, 'short'],
    ['text exactly at the limit', 'abcde', 5, 'abcde'],
    ['text over the limit', 'abcdefgh', 5, 'abcd…'],
    ['a surrogate pair at the cut', 'ab😀cd', 4, 'ab…'],
    ['a surrogate pair before the cut', 'ab😀cd', 5, 'ab😀…'],
    ['a limit of one', 'abc', 1, '…'],
    ['a limit of zero', 'abc', 0, ''],
  ])('handles %s', (_case, text, maxLength, expected) => {
    const truncated = truncateText(text, maxLength);

    expect(truncated).toBe(expected);
    expect(truncated.length).toBeLessThanOrEqual(maxLength);
  });

  it('defaults to the Telegram message limit', () => {
    const truncated = truncateText('x'.repeat(5_000));

    expect(telegramTextMaxLength).toBe(4096);
    expect(truncated).toHaveLength(4096);
    expect(truncated.endsWith('x…')).toBe(true);
  });

  it('truncates before escaping, so no entity is cut in half', () => {
    const message = renderHtml(tgHtml`${truncateText('a&b&c&d', 4)}`);

    expect(message).toBe('a&amp;b…');
  });
});

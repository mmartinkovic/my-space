import { describe, expect, it } from 'vitest';
import { extractFirstUrl } from '../index.ts';

describe('extractFirstUrl', () => {
  it.each([
    ['plain text', 'Buy a network cable'],
    ['an empty body', ''],
    ['a domain without a scheme', 'see www.example.com or example.com/path'],
    ['an ftp link', 'ftp://files.example.com/a.zip'],
    ['a mailto link', 'mailto:someone@example.com'],
    ['a javascript link', 'javascript:alert(1)'],
    ['a scheme ending in https', 'xhttps://example.com'],
    ['a compound scheme', 'git+https://example.com/repo.git'],
    ['a scheme without a host', 'starts with https:// as usual'],
    ['a scheme followed by punctuation only', 'https://...'],
    ['a scheme with one slash', 'https:/example.com'],
  ])('finds nothing in %s', (_case, body) => {
    expect(extractFirstUrl(body)).toBeNull();
  });

  it.each([
    ['only the link', 'https://example.com', 'https://example.com'],
    ['an http link', 'http://example.com/a', 'http://example.com/a'],
    ['a link inside a sentence', 'Read https://example.com/a today', 'https://example.com/a'],
    [
      'a link on its own line',
      'Read later\nhttps://example.com/a\nthanks',
      'https://example.com/a',
    ],
    ['the first of several', 'https://one.example/1 http://two.example/2', 'https://one.example/1'],
    ['a link after another scheme', 'ftp://a.example https://b.example', 'https://b.example'],
    ['a link after a bare scheme', 'https:// then https://b.example', 'https://b.example'],
    [
      'a query and a fragment',
      'https://example.com/s?q=a,b&x=1#part-2',
      'https://example.com/s?q=a,b&x=1#part-2',
    ],
    ['a port', 'http://localhost:3000/inbox', 'http://localhost:3000/inbox'],
    ['an IPv6 host', 'http://[2001:db8::1]:8080/', 'http://[2001:db8::1]:8080/'],
    ['an IPv6 host at the end', 'ping http://[::1].', 'http://[::1]'],
    ['a host with diacritics', 'https://škola.example/úloha', 'https://škola.example/úloha'],
    [
      'a link containing another link',
      'https://archive.example/web/https://example.com/a',
      'https://archive.example/web/https://example.com/a',
    ],
  ])('finds %s', (_case, body, expected) => {
    expect(extractFirstUrl(body)).toBe(expected);
  });

  it.each([
    ['HTTPS://Example.com/Path', 'https://Example.com/Path'],
    ['Http://example.com', 'http://example.com'],
  ])('writes the scheme of %s in lower case and keeps the rest', (body, expected) => {
    expect(extractFirstUrl(body)).toBe(expected);
  });

  it.each([
    ['a full stop', 'See https://example.com/a.', 'https://example.com/a'],
    ['a comma', 'https://example.com/a, then rest', 'https://example.com/a'],
    ['several marks', 'Really https://example.com/a?!…', 'https://example.com/a'],
    ['brackets around it', '(see https://example.com/a).', 'https://example.com/a'],
    ['a Markdown link', '[notes](https://example.com/a)', 'https://example.com/a'],
    ['straight quotes', 'open "https://example.com/a"', 'https://example.com/a'],
    ['single quotes', "open 'https://example.com/a'", 'https://example.com/a'],
    ['Slovak quotes', 'otvor „https://example.com/a“', 'https://example.com/a'],
    ['angle brackets', '<https://example.com/a>', 'https://example.com/a'],
    [
      'a bracket that belongs to the link',
      'https://example.com/Port_(networking)',
      'https://example.com/Port_(networking)',
    ],
    [
      'a link with its own bracket inside brackets',
      '(https://example.com/Port_(networking))',
      'https://example.com/Port_(networking)',
    ],
    ['a trailing slash, which is kept', 'https://example.com/a/', 'https://example.com/a/'],
  ])('separates the link from the text around it: %s', (_case, body, expected) => {
    expect(extractFirstUrl(body)).toBe(expected);
  });
});

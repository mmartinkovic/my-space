import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, createNonce } from './csp.ts';

const directivesOf = (policy: string): ReadonlyMap<string, string> =>
  new Map(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources.join(' ')];
    }),
  );

describe('createNonce', () => {
  it('returns 16 random bytes as base64', () => {
    expect(atob(createNonce())).toHaveLength(16);
  });

  it('returns a different nonce on every call', () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce));
    expect(nonces.size).toBe(100);
  });
});

describe('buildContentSecurityPolicy', () => {
  it('builds the SECURITY.md §5 policy around the nonce', () => {
    const directives = directivesOf(
      buildContentSecurityPolicy({ nonce: 'abc123==', allowEval: false }),
    );
    expect(Object.fromEntries(directives)).toEqual({
      'default-src': "'self'",
      'script-src': "'self' 'nonce-abc123==' 'strict-dynamic'",
      'style-src': "'self' 'unsafe-inline'",
      'img-src': "'self' data:",
      'connect-src': "'self' https://cloudflare-dns.com https://dns.google",
      'worker-src': "'self'",
      'manifest-src': "'self'",
      'frame-ancestors': "'none'",
      'base-uri': "'none'",
      'form-action': "'self'",
    });
  });

  it('allows eval in scripts only when asked to (development)', () => {
    const directives = directivesOf(
      buildContentSecurityPolicy({ nonce: 'abc123==', allowEval: true }),
    );
    expect(directives.get('script-src')).toBe(
      "'self' 'nonce-abc123==' 'strict-dynamic' 'unsafe-eval'",
    );
  });
});

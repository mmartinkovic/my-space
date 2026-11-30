const nonceByteLength = 16;

/** A fresh, unguessable CSP nonce (128 random bits, base64) for one request. */
export const createNonce = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(nonceByteLength));
  return btoa(String.fromCharCode(...bytes));
};

type ContentSecurityPolicyOptions = {
  readonly nonce: string;
  /** React needs `eval` in development to rebuild server error stacks in the browser. */
  readonly allowEval: boolean;
};

/** The HTML Content-Security-Policy of SECURITY.md §5. */
export const buildContentSecurityPolicy = ({
  nonce,
  allowEval,
}: ContentSecurityPolicyOptions): string => {
  const scriptSources = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (allowEval) {
    scriptSources.push("'unsafe-eval'");
  }
  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self' https://cloudflare-dns.com https://dns.google",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ];
  return directives.join('; ');
};

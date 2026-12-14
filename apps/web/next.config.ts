import type { NextConfig } from 'next';

/** Backend of `pnpm dev` (BACKEND_HOST / BACKEND_PORT defaults in .env.example). */
const devBackendOrigin = 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  // CLAUDE.md is the only agent manual; stops `next dev` from writing AGENTS.md.
  agentRules: false,
  transpilePackages: [
    '@projectu/core-api-client',
    '@projectu/core-domain',
    '@projectu/core-i18n',
    '@projectu/core-nettools',
    '@projectu/core-schemas',
  ],
  // In production Caddy routes /api to the backend on the same origin (ADR 0010); in
  // development the Next.js dev server proxies it, so the API client needs no CORS.
  rewrites: () =>
    Promise.resolve(
      process.env.NODE_ENV === 'development'
        ? [{ source: '/api/:path*', destination: `${devBackendOrigin}/api/:path*` }]
        : [],
    ),
};

export default nextConfig;

import { fastifyRateLimit } from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../errors.ts';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

type RateLimit = { readonly max: number; readonly timeWindowMs: number };

type RateLimitBudget = {
  readonly name: string;
  /** Checked in order; a request counts towards a limit only if every earlier one let it through. */
  readonly limits: readonly RateLimit[];
};

type RateLimitGroup = RateLimitBudget & {
  /** Receives the matched route pattern, e.g. `/api/auth/login/options`. */
  readonly matches: (routeUrl: string) => boolean;
};

/**
 * Route groups of SECURITY.md §6 — change both together. Each group has its own budget per client
 * IP; a route belongs to the first group that matches it.
 */
export const rateLimitGroups = [
  {
    name: 'auth',
    matches: (url) => url.startsWith('/api/auth/login/') || url.startsWith('/api/auth/setup/'),
    limits: [
      { max: 10, timeWindowMs: minuteMs },
      { max: 50, timeWindowMs: dayMs },
    ],
  },
  {
    name: 'recovery',
    matches: (url) => url === '/api/auth/recovery',
    limits: [{ max: 5, timeWindowMs: hourMs }],
  },
  {
    name: 'telegram-webhook',
    matches: (url) => url === '/api/telegram/webhook',
    limits: [{ max: 60, timeWindowMs: minuteMs }],
  },
  {
    name: 'ical',
    matches: (url) => url.startsWith('/ical/'),
    limits: [{ max: 60, timeWindowMs: hourMs }],
  },
] as const satisfies readonly RateLimitGroup[];

/** Everything else, including unknown URLs: the authenticated API budget. */
export const defaultRateLimitGroup = {
  name: 'api',
  limits: [{ max: 300, timeWindowMs: minuteMs }],
} as const satisfies RateLimitBudget;

type Limiter = ReturnType<FastifyInstance['createRateLimit']>;

type GroupLimiters = { readonly group: RateLimitBudget; readonly limiters: readonly Limiter[] };

/** Returns the limiters of the group a route belongs to (`undefined` = no route matched). */
const createGroupLimiters = (app: FastifyInstance) => {
  const withLimiters = (group: RateLimitBudget): GroupLimiters => ({
    group,
    limiters: group.limits.map((limit) =>
      app.createRateLimit({ max: limit.max, timeWindow: limit.timeWindowMs }),
    ),
  });
  const groups = rateLimitGroups.map((group) => ({
    ...withLimiters(group),
    matches: group.matches,
  }));
  const fallback = withLimiters(defaultRateLimitGroup);
  return (routeUrl: string | undefined): GroupLimiters =>
    (routeUrl === undefined ? undefined : groups.find(({ matches }) => matches(routeUrl))) ??
    fallback;
};

/** Seconds until the request may be retried, or `undefined` when every limit lets it through. */
const retryAfterSeconds = async (
  request: FastifyRequest,
  limiters: readonly Limiter[],
): Promise<number | undefined> => {
  for (const limiter of limiters) {
    const result = await limiter(request);
    if (!result.isAllowed && result.isExceeded) {
      return result.ttlInSeconds;
    }
  }
  return undefined;
};

/**
 * Global `onRequest` rate limiting (SECURITY.md §6): in-memory counters keyed by the client IP,
 * which `trustProxy` derives from the trusted reverse proxy only (IPv6 grouped per /64).
 * Registered first, so floods are cut off before the Origin check and the session lookup.
 * Over the limit → 429 `rate-limited` with `Retry-After`.
 */
export const registerRateLimit = (app: FastifyInstance): void => {
  // `global: false`: no per-route hooks; the hook below applies the groups itself.
  app.register(fastifyRateLimit, { global: false });
  // `createRateLimit` exists only once the plugin has loaded (at `ready()`), after this hook is
  // added — so the limiters are created on the first request, then reused.
  let limitersFor: ReturnType<typeof createGroupLimiters> | undefined;
  app.addHook('onRequest', async (request, reply) => {
    limitersFor ??= createGroupLimiters(app);
    const { group, limiters } = limitersFor(request.routeOptions.url);
    const retryAfter = await retryAfterSeconds(request, limiters);
    if (retryAfter === undefined) {
      return;
    }
    request.log.warn({ group: group.name }, 'rate limit exceeded');
    reply.header('retry-after', retryAfter);
    throw new AppError({ kind: 'rate-limited', message: 'Too many requests' });
  });
};

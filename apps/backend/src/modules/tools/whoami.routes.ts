import type { IncomingHttpHeaders } from 'node:http';
import { isIPv4, isIPv6 } from 'node:net';
import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import {
  whoamiResponseSchema,
  type RequestHeader,
  type WhoamiResponse,
} from '@projectu/core-schemas';

/** Credentials and proxy headers that are never echoed (SECURITY.md §2 I4, keep in sync). */
const omittedHeaders: ReadonlySet<string> = new Set([
  'cookie',
  'authorization',
  'proxy-authorization',
  'x-real-ip',
  'forwarded',
  'via',
]);
const omittedHeaderPrefix = 'x-forwarded-';

const isEchoed = (name: string): boolean =>
  !omittedHeaders.has(name) && !name.startsWith(omittedHeaderPrefix);

/** Node lower-cases header names, so they are unique and compare by code unit. */
const echoedHeaders = (headers: IncomingHttpHeaders): RequestHeader[] =>
  Object.entries(headers)
    .flatMap(([name, value]) =>
      value === undefined || !isEchoed(name)
        ? []
        : [{ name, value: typeof value === 'string' ? value : value.join(', ') }],
    )
    .toSorted((a, b) => (a.name < b.name ? -1 : 1));

/** `::ffff:a.b.c.d`, how a dual-stack socket reports an IPv4 client. */
const ipv4MappedPrefix = /^::ffff:(?=\d+\.)/i;
/** `%eth0`, the interface a link-local IPv6 client is reached through; local to the server. */
const zoneId = /%.*$/;

const clientAddress = (requestIp: string): Pick<WhoamiResponse, 'ip' | 'ipVersion'> => {
  const ip = requestIp.replace(ipv4MappedPrefix, '').replace(zoneId, '');
  if (isIPv4(ip)) {
    return { ip, ipVersion: 4 };
  }
  if (isIPv6(ip)) {
    return { ip, ipVersion: 6 };
  }
  throw new Error('The trusted proxy sent a client address that is not an IP address');
};

/**
 * "My IP & request headers" (features/network-tools.md). Needs a full session (global auth
 * hook); `request.ip` follows `X-Forwarded-For` only when the trusted proxy sent it.
 */
export const whoamiRoutes: FastifyPluginCallbackZod = (app, _options, done) => {
  app.get(
    '/api/tools/whoami',
    { schema: { response: { 200: whoamiResponseSchema } } },
    (request) => ({
      ...clientAddress(request.ip),
      headers: echoedHeaders(request.headers),
    }),
  );

  done();
};

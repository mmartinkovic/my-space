import { z } from 'zod';
import { idSchema } from './common.ts';

/** `push_subscription.id`: the server's id of one browser install's subscription. */
export const pushSubscriptionIdSchema = idSchema('PushSubscriptionId');

/** Device label chosen by the owner (`push_subscription.label`, e.g. "iPhone"). */
export const pushSubscriptionLabelSchema = z.string().trim().min(1).max(64);

/**
 * Push services the server may POST to (DATA-SOURCES.md §7, SECURITY.md §4): an endpoint host
 * must equal an `exact` entry or end with a `suffix` entry. Anything else is refused, so a
 * subscription cannot turn the server into a request proxy to arbitrary hosts.
 */
export const pushServiceHosts = {
  /** Chrome (FCM) and Firefox (Mozilla autopush). */
  exact: ['fcm.googleapis.com', 'updates.push.services.mozilla.com'],
  /** Apple (Safari, iOS Home Screen apps) and Windows Push Notification Services (Edge). */
  suffix: ['.push.apple.com', '.notify.windows.com'],
} as const;

const pushEndpointMaxLength = 2048;

/**
 * `https://` + lowercase DNS host without port or user info + a path of printable ASCII. Browsers serialise endpoints this way; anything else is refused
 * rather than normalised, so the host read here is the host the server connects to.
 */
const pushEndpointPattern = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[\x21-\x7E]*)$/;

const isPushServiceHost = (host: string): boolean =>
  pushServiceHosts.exact.some((allowed) => host === allowed) ||
  pushServiceHosts.suffix.some((allowed) => host.endsWith(allowed));

/**
 * Host of a push endpoint, or `undefined` when the endpoint is not an `https` URL of an allowed
 * push service. The API returns only this host, never the full endpoint (it is a capability URL).
 */
export const pushEndpointHost = (endpoint: string): string | undefined => {
  if (endpoint.length > pushEndpointMaxLength) {
    return undefined;
  }
  const host = pushEndpointPattern.exec(endpoint)?.[1];
  return host !== undefined && isPushServiceHost(host) ? host : undefined;
};

const pushEndpointSchema = z
  .string()
  .refine((endpoint) => pushEndpointHost(endpoint) !== undefined, {
    error: 'Not an https endpoint of an allowed push service',
  });

/**
 * A base64url key as the browser reports it, normalised to the unpadded form stored in
 * `push_subscription` (some browsers add `=` padding).
 */
const pushKeySchema = (pattern: RegExp, error: string) =>
  z
    .string()
    .max(128)
    .transform((value) => value.replace(/=+$/, ''))
    .pipe(z.string().regex(pattern, { error }));

/**
 * `keys.p256dh`: the 65-byte uncompressed P-256 point (`0x04 || x || y`) = 87 unpadded base64url
 * characters; `0x04` encodes as `B` followed by a character from `A`–`P`.
 */
const p256dhPattern = /^B[A-P][A-Za-z0-9_-]{85}$/;

/** `keys.auth`: the 16-byte authentication secret = 22 unpadded base64url characters. */
const authSecretPattern = /^[A-Za-z0-9_-]{22}$/;

/**
 * `POST /api/push/subscriptions` — `PushSubscription.toJSON()` of the browser plus a label;
 * other members (`expirationTime`) are ignored. Subscribing a known endpoint again updates it.
 */
export const pushSubscribeRequestSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: pushKeySchema(p256dhPattern, 'Not a 65-byte uncompressed P-256 point'),
    auth: pushKeySchema(authSecretPattern, 'Not a 16-byte authentication secret'),
  }),
  label: pushSubscriptionLabelSchema,
});

/** `PATCH /api/push/subscriptions/:id` — renames a subscription. */
export const pushSubscriptionRenameRequestSchema = z.object({
  label: pushSubscriptionLabelSchema,
});

/**
 * A subscription as the settings screen shows it; timestamps are ISO 8601 UTC. Named `Info` so it
 * does not shadow the DOM's `PushSubscription` in the web app.
 */
export const pushSubscriptionInfoSchema = z.object({
  id: pushSubscriptionIdSchema,
  label: z.string(),
  /** Host of the push service (e.g. `web.push.apple.com`); the full endpoint is never returned. */
  endpointHost: z.string(),
  /** `null` = the browser sent no `User-Agent` header. */
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** `null` = no push delivered yet. */
  lastSuccessAt: z.iso.datetime().nullable(),
  /** Failed deliveries in a row; the subscription is deleted at 10. */
  consecutiveFailures: z.int().min(0),
});

/** `GET /api/push/subscriptions` — oldest first. */
export const pushSubscriptionListResponseSchema = z.object({
  subscriptions: z.array(pushSubscriptionInfoSchema),
});

/**
 * `GET /api/push/vapid-public-key` — the VAPID application server key for
 * `pushManager.subscribe({ applicationServerKey })`: the 65-byte uncompressed P-256 point,
 * unpadded base64url.
 */
export const vapidPublicKeyResponseSchema = z.object({
  publicKey: z.string().regex(p256dhPattern),
});

/**
 * `POST /api/push/test` — outcome of the test notification, counted over all subscriptions; all
 * zero when no device is subscribed.
 */
export const pushTestResponseSchema = z.object({
  /** Accepted by the push service. */
  delivered: z.int().min(0),
  /** Not accepted; the subscription is kept and its failure counted. */
  failed: z.int().min(0),
  /** Subscriptions deleted: expired, or failed for the 10th time in a row. */
  removed: z.int().min(0),
});

export type PushSubscriptionId = z.infer<typeof pushSubscriptionIdSchema>;
export type PushSubscribeRequest = z.input<typeof pushSubscribeRequestSchema>;
export type PushSubscriptionRenameRequest = z.input<typeof pushSubscriptionRenameRequestSchema>;
export type PushSubscriptionInfo = z.infer<typeof pushSubscriptionInfoSchema>;
export type PushSubscriptionListResponse = z.infer<typeof pushSubscriptionListResponseSchema>;
export type PushTestResponse = z.infer<typeof pushTestResponseSchema>;
export type VapidPublicKeyResponse = z.infer<typeof vapidPublicKeyResponseSchema>;

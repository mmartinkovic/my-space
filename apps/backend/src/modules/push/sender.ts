import { assertNever, buildPushPayload, pushTtlSeconds } from '@projectu/core-domain';
import type { PushContent } from '@projectu/core-domain';
import { pushEndpointHost } from '@projectu/core-schemas';
import { generateRequestDetails, getVapidHeaders } from 'web-push';
import type { JobLogger } from '../../jobs/boss.ts';
import type { PushSubscriptionRepository, PushSubscriptionRow } from './repository.ts';
import type { VapidKeys } from './vapid.ts';

const requestTimeoutMs = 10_000;
/**
 * Apple asks not to renew the VAPID token more than once an hour (DATA-SOURCES.md §7); `web-push`
 * signs tokens that are valid for 12 hours.
 */
const vapidTokenReuseMs = 6 * 60 * 60 * 1_000;
const responseSampleMaxLength = 300;

export type PushMessage = PushContent & {
  /** When the notification goes stale (`notification.expires_at`); `null` = kept for 12 hours. */
  readonly expiresAt: Date | null;
};

/** What became of a push to one subscription. */
export type PushDelivery =
  | { readonly subscriptionId: string; readonly status: 'delivered' }
  | {
      readonly subscriptionId: string;
      readonly status: 'failed';
      /** Contains neither the endpoint nor a response body, so it may be stored and shown. */
      readonly error: string;
      /** The subscription was deleted: expired, or failed for the 10th time in a row. */
      readonly removed: boolean;
    };

/** Sends to every subscription; rejects only for an invalid message or a database error. */
export type PushSender = (input: {
  readonly message: PushMessage;
  /** Logger of the request or job that sends. */
  readonly log: JobLogger;
}) => Promise<readonly PushDelivery[]>;

/** POSTs to a push service: the global `fetch`, or a detour to a local fake in tests. */
export type PushTransport = (endpoint: string, init: RequestInit) => Promise<Response>;

export type PushSenderOptions = {
  readonly subscriptions: Pick<
    PushSubscriptionRepository,
    'list' | 'remove' | 'recordSuccess' | 'recordFailure'
  >;
  /** The private key signs every request: never log it. */
  readonly vapid: VapidKeys & { readonly subject: string };
  readonly clock: () => Date;
  readonly transport?: PushTransport;
};

type AttemptResult =
  | { readonly kind: 'delivered' }
  /** 404 / 410: the push service no longer knows the subscription. */
  | { readonly kind: 'gone'; readonly status: number }
  | { readonly kind: 'failed'; readonly reason: string; readonly detail: object };

/**
 * Start of an error response for the log. Error pages may repeat the requested path or query,
 * which are the secret parts of the endpoint, so both are masked.
 */
const sampleResponse = ({
  endpoint,
  body,
}: {
  readonly endpoint: string;
  readonly body: string;
}) => {
  const { pathname, search } = new URL(endpoint);
  return [pathname, search]
    .filter((secret) => secret !== '')
    .reduce((text, secret) => text.replaceAll(secret, '[endpoint]'), body)
    .slice(0, responseSampleMaxLength);
};

/** `Authorization` header per push service origin, reused until `vapidTokenReuseMs` is over. */
const createVapidAuthorization = ({
  vapid,
  clock,
}: Pick<PushSenderOptions, 'vapid' | 'clock'>): ((origin: string) => string) => {
  const issued = new Map<string, { readonly authorization: string; readonly at: number }>();
  return (origin) => {
    const now = clock().getTime();
    const known = issued.get(origin);
    if (known !== undefined && now - known.at < vapidTokenReuseMs) {
      return known.authorization;
    }
    const { Authorization: authorization } = getVapidHeaders(
      origin,
      vapid.subject,
      vapid.publicKey,
      vapid.privateKey,
      'aes128gcm',
    );
    issued.set(origin, { authorization, at: now });
    return authorization;
  };
};

/**
 * Web Push sender (ADR 0006): one Declarative Web Push payload, encrypted for each subscription by
 * `web-push` and POSTed with `fetch`, which unlike the library's own request has one deadline for
 * the whole exchange. A delivery resets the failure count; 404/410 deletes the subscription; any
 * other failure is counted.
 */
export const createPushSender = ({
  subscriptions,
  vapid,
  clock,
  transport = fetch,
}: PushSenderOptions): PushSender => {
  const vapidAuthorization = createVapidAuthorization({ vapid, clock });

  const attempt = async ({
    subscription: { endpoint, p256dh, auth },
    payload,
    ttlSeconds,
  }: {
    readonly subscription: PushSubscriptionRow;
    readonly payload: string;
    readonly ttlSeconds: number;
  }): Promise<AttemptResult> => {
    // Checked on subscribe too; a host that has left the allowlist since gets no request.
    const host = pushEndpointHost(endpoint);
    if (host === undefined) {
      return { kind: 'failed', reason: 'Push service host is not allowed', detail: {} };
    }
    const authorization = vapidAuthorization(`https://${host}`);
    let response: Response;
    let responseBody: string;
    try {
      const { method, headers, body } = generateRequestDetails(
        { endpoint, keys: { p256dh, auth } },
        payload,
        {
          TTL: ttlSeconds,
          // Every push is shown to the owner right away, none is background data.
          urgency: 'high',
          headers: { Authorization: authorization },
        },
      );
      response = await transport(endpoint, {
        method,
        headers,
        body: new Uint8Array(body),
        // A redirect could lead to a host outside the allowlist, so it counts as a failure.
        redirect: 'manual',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      responseBody = await response.text();
    } catch (error: unknown) {
      // Encryption fails here too, for a `p256dh` that is not a point on the curve.
      return { kind: 'failed', reason: 'Push could not be sent', detail: { err: error } };
    }
    if (response.ok) {
      return { kind: 'delivered' };
    }
    const { status } = response;
    if (status === 404 || status === 410) {
      return { kind: 'gone', status };
    }
    return {
      kind: 'failed',
      reason: `Push service answered HTTP ${String(status)}`,
      detail: { status, responseSample: sampleResponse({ endpoint, body: responseBody }) },
    };
  };

  return async ({ message: { expiresAt, ...content }, log }) => {
    const payload = buildPushPayload(content);
    const ttlSeconds = pushTtlSeconds({ now: clock(), expiresAt });

    const deliver = async (subscription: PushSubscriptionRow): Promise<PushDelivery> => {
      const { id } = subscription;
      const fields = {
        pushSubscriptionId: id,
        endpointHost: pushEndpointHost(subscription.endpoint),
      };
      const result = await attempt({ subscription, payload, ttlSeconds });
      switch (result.kind) {
        case 'delivered':
          await subscriptions.recordSuccess({ id, at: clock() });
          log.info(fields, 'push delivered');
          return { subscriptionId: id, status: 'delivered' };
        case 'gone':
          await subscriptions.remove(id);
          log.info({ ...fields, status: result.status }, 'expired push subscription deleted');
          return {
            subscriptionId: id,
            status: 'failed',
            error: `Subscription expired (HTTP ${String(result.status)})`,
            removed: true,
          };
        case 'failed': {
          const removed = await subscriptions.recordFailure(id);
          log.warn({ ...fields, ...result.detail, reason: result.reason, removed }, 'push failed');
          return { subscriptionId: id, status: 'failed', error: result.reason, removed };
        }
        default:
          return assertNever(result);
      }
    };

    return Promise.all((await subscriptions.list()).map(deliver));
  };
};

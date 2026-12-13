import type { FastifyPluginCallbackZod } from '@fastify/type-provider-zod';
import { getDictionary } from '@projectu/core-i18n';
import {
  pushEndpointHost,
  pushSubscribeRequestSchema,
  pushSubscriptionIdSchema,
  pushSubscriptionInfoSchema,
  pushSubscriptionListResponseSchema,
  pushSubscriptionRenameRequestSchema,
  pushTestResponseSchema,
  vapidPublicKeyResponseSchema,
} from '@projectu/core-schemas';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import type { LocaleReader } from '../settings/locale.ts';
import type { PushSubscriptionRepository, PushSubscriptionRow } from './repository.ts';
import type { PushDelivery, PushSender } from './sender.ts';

/**
 * Dependencies of the Web Push routes; absent in a process without the `api` role or without
 * VAPID keys (Web Push disabled).
 */
export type PushRoutesOptions = {
  readonly subscriptions: PushSubscriptionRepository;
  /** `VAPID_PUBLIC_KEY`, the application server key browsers subscribe with. */
  readonly vapidPublicKey: string;
  readonly sendPush: PushSender;
  readonly readLocale: LocaleReader;
  /** `APP_ORIGIN`: a tap on the test notification opens the app there. */
  readonly appOrigin: string;
};

const pushSubscriptionParamsSchema = z.object({ id: pushSubscriptionIdSchema });

/**
 * Host of a stored endpoint. Every stored endpoint passed the push-service check when it was
 * subscribed; should a host later leave the allowlist, the row is still listed (so it can be
 * deleted) with the host read by the URL parser.
 */
const endpointHostOf = (endpoint: string): string =>
  pushEndpointHost(endpoint) ?? new URL(endpoint).hostname;

const toSubscriptionInfo = (row: PushSubscriptionRow) => ({
  // Parsing gives the id its brand; a database UUID always passes.
  id: pushSubscriptionIdSchema.parse(row.id),
  label: row.label,
  endpointHost: endpointHostOf(row.endpoint),
  userAgent: row.userAgent,
  createdAt: row.createdAt.toISOString(),
  lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
  consecutiveFailures: row.consecutiveFailures,
});

const countDeliveries = (deliveries: readonly PushDelivery[]) => {
  const failures = deliveries.filter((delivery) => delivery.status === 'failed');
  const removed = failures.filter((failure) => failure.removed).length;
  return {
    delivered: deliveries.length - failures.length,
    failed: failures.length - removed,
    removed,
  };
};

const subscriptionNotFound = (): AppError =>
  new AppError({
    kind: 'not-found',
    code: 'push-subscription-not-found',
    message: 'Push subscription not found',
  });

/**
 * Web Push subscriptions of the owner's devices (ADR 0006). The VAPID public key is public
 * (SECURITY.md §4); every other route needs a full session (global auth hook). The full endpoint
 * is a capability URL: it is never returned or logged.
 */
export const pushRoutes: FastifyPluginCallbackZod<PushRoutesOptions> = (
  app,
  { subscriptions, vapidPublicKey, sendPush, readLocale, appOrigin },
  done,
) => {
  app.get(
    '/api/push/vapid-public-key',
    { schema: { response: { 200: vapidPublicKeyResponseSchema } } },
    () => ({ publicKey: vapidPublicKey }),
  );

  app.post(
    '/api/push/subscriptions',
    { schema: { body: pushSubscribeRequestSchema, response: { 201: pushSubscriptionInfoSchema } } },
    async (request, reply) => {
      const { endpoint, keys, label } = request.body;
      const row = await subscriptions.upsert({
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        label,
        userAgent: request.headers['user-agent'] ?? null,
      });
      const info = toSubscriptionInfo(row);
      request.log.info(
        { pushSubscriptionId: info.id, endpointHost: info.endpointHost },
        'push subscription saved',
      );
      return reply.code(201).send(info);
    },
  );

  app.get(
    '/api/push/subscriptions',
    { schema: { response: { 200: pushSubscriptionListResponseSchema } } },
    async () => ({ subscriptions: (await subscriptions.list()).map(toSubscriptionInfo) }),
  );

  app.patch(
    '/api/push/subscriptions/:id',
    {
      schema: {
        params: pushSubscriptionParamsSchema,
        body: pushSubscriptionRenameRequestSchema,
        response: { 200: pushSubscriptionInfoSchema },
      },
    },
    async (request) => {
      const renamed = await subscriptions.rename({
        id: request.params.id,
        label: request.body.label,
      });
      if (renamed === undefined) {
        throw subscriptionNotFound();
      }
      request.log.info({ pushSubscriptionId: renamed.id }, 'push subscription renamed');
      return toSubscriptionInfo(renamed);
    },
  );

  app.delete(
    '/api/push/subscriptions/:id',
    { schema: { params: pushSubscriptionParamsSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      if (!(await subscriptions.remove(request.params.id))) {
        throw subscriptionNotFound();
      }
      request.log.info({ pushSubscriptionId: request.params.id }, 'push subscription deleted');
      return reply.code(204).send(null);
    },
  );

  // The outcome per device is logged by the sender.
  app.post(
    '/api/push/test',
    { schema: { response: { 200: pushTestResponseSchema } } },
    async (request) => {
      const locale = await readLocale();
      const { title, body } = getDictionary(locale).notifications.test;
      const deliveries = await sendPush({
        message: { title, body, navigate: `${appOrigin}/`, lang: locale, expiresAt: null },
        log: request.log,
      });
      return countDeliveries(deliveries);
    },
  );

  done();
};

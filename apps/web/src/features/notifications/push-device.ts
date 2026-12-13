import type { ApiClient } from '@projectu/core-api-client';
import {
  pushSubscribeRequestSchema,
  pushSubscriptionInfoSchema,
  pushSubscriptionListResponseSchema,
  pushTestResponseSchema,
  vapidPublicKeyResponseSchema,
  type PushSubscribeRequest,
  type PushTestResponse,
} from '@projectu/core-schemas';
import { apiClient } from '../../lib/api-client.ts';
import { unwrap } from '../../lib/unwrap.ts';
import { deviceName } from '../auth/device-name.ts';
import { registerServiceWorker } from '../pwa/register-service-worker.ts';
import { pushSupport, readPushEnvironment, type PushSupport } from './push-support.ts';

export type PushDeviceState =
  | Exclude<PushSupport, 'supported'>
  /** The owner or the system refused notifications; only the device's settings can allow them. */
  | 'blocked'
  | 'off'
  | 'on';

/** Every call rejects with an `ApiRequestError` when the API refuses or cannot be reached. */
export type PushDevice = {
  readonly state: () => Promise<PushDeviceState>;
  /**
   * Asks for the permission and subscribes this browser; must be called from a tap. Rejects with
   * `PushPermissionError` when notifications were not allowed.
   */
  readonly enable: () => Promise<void>;
  /** Sends the test notification to every subscribed device. */
  readonly sendTest: () => Promise<PushTestResponse>;
};

export class PushPermissionError extends Error {
  override readonly name = 'PushPermissionError';

  constructor() {
    super('Notification permission was not granted');
  }
}

/** The server's id of this browser's subscription; the API never returns the endpoint itself. */
const subscriptionIdKey = 'push-subscription-id';

const labelMaxLength = 64;
const workerStartTimeoutMs = 15_000;

/** `serviceWorker.ready` stays pending for ever when the worker cannot be installed. */
const activeRegistration = async (): Promise<ServiceWorkerRegistration> => {
  await registerServiceWorker();
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    timeout.reject(new Error('The service worker did not start in time'));
  }, workerStartTimeoutMs);
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
};

const subscribeWithKey = async (
  { pushManager }: ServiceWorkerRegistration,
  applicationServerKey: string,
): Promise<PushSubscription> => {
  const options = { userVisibleOnly: true, applicationServerKey };
  try {
    return await pushManager.subscribe(options);
  } catch (error: unknown) {
    const existing = await pushManager.getSubscription();
    // `InvalidStateError`: subscribed with an earlier VAPID key, whose pushes no longer arrive.
    if (!(error instanceof Error) || error.name !== 'InvalidStateError' || existing === null) {
      throw error;
    }
    await existing.unsubscribe();
    return pushManager.subscribe(options);
  }
};

const toSubscribeRequest = (subscription: PushSubscription): PushSubscribeRequest =>
  pushSubscribeRequestSchema.parse({
    ...subscription.toJSON(),
    label: deviceName(navigator.userAgent).slice(0, labelMaxLength),
  });

export const createPushDevice = ({ api }: { readonly api: ApiClient }): PushDevice => {
  const isKnownToServer = async (): Promise<boolean> => {
    const id = localStorage.getItem(subscriptionIdKey);
    const { subscriptions } = await unwrap(
      api.get('/api/push/subscriptions', { schema: pushSubscriptionListResponseSchema }),
    );
    return subscriptions.some((subscription) => subscription.id === id);
  };

  return {
    state: async () => {
      const support = pushSupport(readPushEnvironment());
      if (support !== 'supported') return support;
      if (Notification.permission === 'denied') return 'blocked';
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (Notification.permission !== 'granted' || !subscription) return 'off';
      // The server deletes a subscription that keeps failing; the browser does not learn about it.
      return (await isKnownToServer()) ? 'on' : 'off';
    },

    enable: async () => {
      // First, while the tap still counts: once granted, the rest needs no user gesture.
      if ((await Notification.requestPermission()) !== 'granted') throw new PushPermissionError();
      const registration = await activeRegistration();
      const { publicKey } = await unwrap(
        api.get('/api/push/vapid-public-key', { schema: vapidPublicKeyResponseSchema }),
      );
      const subscription = await subscribeWithKey(registration, publicKey);
      const { id } = await unwrap(
        api.post('/api/push/subscriptions', {
          schema: pushSubscriptionInfoSchema,
          body: toSubscribeRequest(subscription),
        }),
      );
      localStorage.setItem(subscriptionIdKey, id);
    },

    sendTest: () => unwrap(api.post('/api/push/test', { schema: pushTestResponseSchema })),
  };
};

/** This browser's Web Push over the web API client. */
export const pushDevice = createPushDevice({ api: apiClient });

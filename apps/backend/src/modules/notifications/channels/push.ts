import type { PushSender } from '../../push/sender.ts';
import type { NotificationChannel } from '../dispatcher.ts';

/**
 * Web Push as a notification channel: one push per subscribed device. It counts as sent when at
 * least one device got it; what happened to each device is logged by the sender.
 */
export const createPushChannel =
  ({
    sendPush,
    appOrigin,
  }: {
    readonly sendPush: PushSender;
    readonly appOrigin: string;
  }): NotificationChannel =>
  async ({ content: { webPush }, locale, expiresAt, log }) => {
    const { path, ...texts } = webPush;
    const deliveries = await sendPush({
      message: { ...texts, navigate: `${appOrigin}${path}`, lang: locale, expiresAt },
      log,
    });
    if (deliveries.some(({ status }) => status === 'delivered')) {
      return { status: 'sent', providerMessageId: null };
    }
    const errors = new Set(
      deliveries.flatMap((delivery) => (delivery.status === 'failed' ? [delivery.error] : [])),
    );
    return {
      status: 'failed',
      error: errors.size === 0 ? 'No push subscription' : [...errors].join(', '),
    };
  };

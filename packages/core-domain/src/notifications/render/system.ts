import { getDictionary } from '@projectu/core-i18n';
import type { Locale, NotificationParams } from '@projectu/core-schemas';
import { assertNever } from '../../assert-never.ts';

/** `params` of a `system` notification: why it was raised. */
export type SystemNotificationParams = Extract<NotificationParams, { type: 'system' }>['params'];

export type RenderSystemNotificationQuery = {
  params: SystemNotificationParams;
  locale: Locale;
};

/** Plain text, the same on both channels: the Telegram channel still has to escape it as HTML. */
export type RenderedSystemNotification = {
  title: string;
  body: string;
  /** Page of the app a tap on the push opens. */
  path: '/system' | '/settings/security';
};

/**
 * Texts of a `system` notification (features/notifications.md "Default routing"). Source names are
 * those of the System page, event names those of the security log; a security event adds what to
 * do when it was not the owner and opens Settings → Security, everything else the System page.
 */
export const renderSystemNotification = ({
  params,
  locale,
}: RenderSystemNotificationQuery): RenderedSystemNotification => {
  const dictionary = getDictionary(locale);
  const texts = dictionary.notifications.system;
  switch (params.reason) {
    case 'source_failing':
      return {
        title: texts.sourceFailingTitle,
        body: texts.sourceFailing({ source: dictionary.system.dataSources.names[params.source] }),
        path: '/system',
      };
    case 'backup_failed':
      return { title: texts.backupFailedTitle, body: texts.backupFailed, path: '/system' };
    case 'security_event':
      return {
        title: texts.securityEventTitle,
        body: `${dictionary.auth.security.events.kinds[params.authEvent]}. ${texts.notYou}`,
        path: '/settings/security',
      };
    default:
      return assertNever(params);
  }
};

import { assertNever, renderSystemNotification } from '@projectu/core-domain';
import type { NotificationContent, NotificationRenderer } from './dispatcher.ts';

/**
 * The renderer of every notification type the dispatcher sends. A type answers `undefined` until
 * the subtask that plans it adds its case (P2-02b, P3-08b, P3-08c, P4-02b, P5-04).
 */
export const renderNotification: NotificationRenderer = ({ notification, locale }) => {
  switch (notification.type) {
    case 'system': {
      const { title, body, path } = renderSystemNotification({
        params: notification.params,
        locale,
      });
      const content: NotificationContent = {
        webPush: { title, body, path },
        telegram: { title, body },
      };
      return Promise.resolve(content);
    }
    case 'morning_brief':
    case 'deadline_reminder':
    case 'football_kickoff':
    case 'football_result':
    case 'f1_session_start':
    case 'f1_result':
    case 'budget_limit':
      return Promise.resolve(undefined);
    default:
      return assertNever(notification);
  }
};

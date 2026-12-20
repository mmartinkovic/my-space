import type { NotificationParams } from '@projectu/core-schemas';
import { describe, expect, it } from 'vitest';
import { renderNotification } from './render.ts';

const render = (typed: NotificationParams, locale: 'sk' | 'en' = 'sk') =>
  renderNotification({
    notification: { ...typed, id: '6f1c5b2e-8d3a-4c7e-9b1f-2a4d6e8f0a1c', sportEventId: null },
    locale,
    zone: 'Europe/Bratislava',
    now: new Date('2026-12-13T12:00:00Z'),
  });

describe('renderNotification', () => {
  it('gives a system notification the same texts on both channels', async () => {
    expect(
      await render({ type: 'system', params: { reason: 'backup_failed' } }, 'en'),
    ).toStrictEqual({
      webPush: {
        title: 'Backup failed',
        body: 'The last server backup did not succeed. See the System page for details.',
        path: '/system',
      },
      telegram: {
        title: 'Backup failed',
        body: 'The last server backup did not succeed. See the System page for details.',
      },
    });
  });

  it('opens Settings → Security for a security event', async () => {
    const content = await render({
      type: 'system',
      params: { reason: 'security_event', authEvent: 'passkey_added' },
    });

    expect(content?.webPush).toMatchObject({
      title: 'Bezpečnostná udalosť',
      path: '/settings/security',
    });
    expect(content?.telegram.body).toMatch(/^Passkey pridaný\. Ak to nebolo od teba/);
  });

  it.each<NotificationParams>([
    { type: 'morning_brief', params: { localDate: '2026-12-13' } },
    { type: 'deadline_reminder', params: { offsetDays: 1 } },
    { type: 'football_kickoff', params: { minutesBefore: 60 } },
    { type: 'football_result', params: {} },
    { type: 'f1_session_start', params: { minutesBefore: 30 } },
    { type: 'f1_result', params: {} },
    { type: 'budget_limit', params: { thresholdPercent: 80, month: '2026-12' } },
  ])('has no texts for $type yet', async (typed) => {
    expect(await render(typed)).toBeUndefined();
  });
});

'use client';

import { assertNever } from '@projectu/core-domain';
import { formatDateTime, getDictionary } from '@projectu/core-i18n';
import type { AuthEvent, Locale } from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';
import { unwrap } from '../../lib/unwrap.ts';
import { loadErrorMessage } from './auth-error.ts';
import { authEventLog, type AuthEventLog } from './auth-flows.ts';
import { deviceName } from './device-name.ts';

export const authEventsQueryKey = ['auth', 'events'] as const;

/** Where an event came from; `null` for the server's CLI, which has neither device nor address. */
const eventOrigin = ({ ip, userAgent }: AuthEvent, locale: Locale): string | null => {
  if (ip === null) return null;
  const texts = getDictionary(locale).auth.security.sessions;
  const device = deviceName(userAgent ?? '');
  return `${device === '' ? texts.unknownDevice : device} · ${texts.ipAddress({ ip })}`;
};

type AuthEventRowProps = { readonly locale: Locale; readonly event: AuthEvent };

const AuthEventRow = ({ locale, event }: AuthEventRowProps) => {
  const kind = getDictionary(locale).auth.security.events.kinds[event.kind];
  const origin = eventOrigin(event, locale);

  return (
    <li className="flex flex-col gap-1 py-3">
      <p className="wrap-anywhere">
        {event.passkeyNickname === null ? kind : `${kind} · ${event.passkeyNickname}`}
      </p>
      <p className="text-sm text-muted">
        {formatDateTime({
          instant: new Date(event.createdAt),
          locale,
          timeZone: displayTimeZone,
        })}
      </p>
      {origin !== null && <p className="text-sm wrap-anywhere text-muted">{origin}</p>}
    </li>
  );
};

type AuthEventsSectionProps = {
  readonly locale: Locale;
  /** Security log API call; tests pass a fake, the page uses the browser's. */
  readonly log?: AuthEventLog;
};

/**
 * Settings → Security: the recent entries of the security audit log, so the owner notices a sign-in
 * or a change that was not theirs (features/auth.md). Read-only.
 */
export const AuthEventsSection = ({ locale, log = authEventLog }: AuthEventsSectionProps) => {
  const texts = getDictionary(locale).auth.security.events;
  const headingId = useId();
  const events = useQuery({
    queryKey: authEventsQueryKey,
    queryFn: () => unwrap(log.list()),
  });

  const list = () => {
    switch (events.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(events.error, locale)}
          </p>
        );
      case 'success':
        return events.data.events.length === 0 ? (
          <p className="text-muted">{texts.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {events.data.events.map((event) => (
              <AuthEventRow key={event.id} locale={locale} event={event} />
            ))}
          </ul>
        );
      default:
        return assertNever(events);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {list()}
    </section>
  );
};

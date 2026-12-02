'use client';

import { assertNever } from '@projectu/core-domain';
import { formatDateTime, getDictionary } from '@projectu/core-i18n';
import type { Locale, Session } from '@projectu/core-schemas';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';
import { unwrap } from '../../lib/unwrap.ts';
import { loadErrorMessage } from './auth-error.ts';
import {
  authFlows,
  sessionManagement,
  type AuthFlows,
  type SessionManagement,
} from './auth-flows.ts';
import { deviceName } from './device-name.ts';
import {
  ConfirmChange,
  secondaryButtonClassName,
  useGuardedChange,
  type Refresh,
} from './guarded-change.tsx';

const sessionsQueryKey = ['auth', 'sessions'] as const;

type RevokeSessionProps = {
  readonly locale: Locale;
  readonly sessionId: Session['id'];
  /** Ids of the elements describing the session, so the equal buttons of several rows can be told apart. */
  readonly describedBy: string;
  readonly revoke: SessionManagement['revoke'];
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
};

const RevokeSession = ({
  locale,
  sessionId,
  describedBy,
  revoke,
  stepUp,
  refresh,
}: RevokeSessionProps) => {
  const [confirming, setConfirming] = useState(false);
  const { change, reset, submission, prompt } = useGuardedChange({ locale, stepUp, refresh });
  const texts = getDictionary(locale).auth.security.sessions;

  if (!confirming) {
    return (
      <button
        type="button"
        aria-describedby={describedBy}
        onClick={() => {
          setConfirming(true);
        }}
        className={`${secondaryButtonClassName} self-start`}
      >
        {texts.revoke}
      </button>
    );
  }

  return (
    <ConfirmChange
      question={texts.revokeConfirm}
      submitLabel={texts.revokeSubmit}
      pendingLabel={texts.revoking}
      cancelLabel={texts.cancel}
      submission={submission}
      prompt={prompt}
      onConfirm={() => void change(() => revoke(sessionId))}
      onCancel={() => {
        reset();
        setConfirming(false);
      }}
    />
  );
};

type SessionRowProps = {
  readonly locale: Locale;
  readonly session: Session;
  readonly revoke: SessionManagement['revoke'];
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
};

const SessionRow = ({ locale, session, revoke, stepUp, refresh }: SessionRowProps) => {
  const texts = getDictionary(locale).auth.security.sessions;
  const deviceElementId = useId();
  const timesElementId = useId();
  const device = deviceName(session.userAgent);
  const dateTime = (iso: string) =>
    formatDateTime({ instant: new Date(iso), locale, timeZone: displayTimeZone });

  return (
    <li aria-labelledby={deviceElementId} className="flex flex-col gap-3 py-4">
      <div className="flex flex-col gap-1">
        {session.current && <p className="font-semibold">{texts.current}</p>}
        {session.scope === 'recovery' && (
          <p className="font-semibold text-accent">{texts.recovery}</p>
        )}
        <p id={deviceElementId} className="wrap-anywhere">
          {device === '' ? texts.unknownDevice : device}
        </p>
        <p id={timesElementId} className="text-sm text-muted">
          {texts.signedIn({ date: dateTime(session.createdAt) })}
          {' · '}
          {texts.lastSeen({ date: dateTime(session.lastSeenAt) })}
        </p>
        <p className="text-sm wrap-anywhere text-muted">{texts.ipAddress({ ip: session.ip })}</p>
        {device !== session.userAgent && (
          <details className="text-sm text-muted">
            <summary className="w-fit cursor-pointer leading-11">{texts.userAgent}</summary>
            <p className="wrap-anywhere">{session.userAgent}</p>
          </details>
        )}
      </div>
      {!session.current && (
        <RevokeSession
          locale={locale}
          sessionId={session.id}
          describedBy={`${deviceElementId} ${timesElementId}`}
          revoke={revoke}
          stepUp={stepUp}
          refresh={refresh}
        />
      )}
    </li>
  );
};

type SessionsSectionProps = {
  readonly locale: Locale;
  /** Session API calls; tests pass fakes, the page uses the browser's. */
  readonly management?: SessionManagement;
  readonly stepUp?: AuthFlows['stepUp'];
};

/**
 * Settings → Security: where the owner is signed in, and ending any session but the current one
 * (features/auth.md). Recovery sessions are listed too, so one opened by someone else is noticed.
 */
export const SessionsSection = ({
  locale,
  management = sessionManagement,
  stepUp = authFlows.stepUp,
}: SessionsSectionProps) => {
  const texts = getDictionary(locale).auth.security.sessions;
  const headingId = useId();
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: sessionsQueryKey,
    queryFn: () => unwrap(management.list()),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: sessionsQueryKey });

  const list = () => {
    switch (sessions.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(sessions.error, locale)}
          </p>
        );
      case 'success':
        return (
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {sessions.data.sessions.map((session) => (
              <SessionRow
                key={session.id}
                locale={locale}
                session={session}
                revoke={management.revoke}
                stepUp={stepUp}
                refresh={refresh}
              />
            ))}
          </ul>
        );
      default:
        return assertNever(sessions);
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

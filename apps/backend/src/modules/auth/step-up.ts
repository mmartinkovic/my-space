import { AppError } from '../../errors.ts';
import type { SessionRow } from './session.repository.ts';

/**
 * Guard of sensitive actions (features/auth.md): the session's step-up window
 * (`elevated_until`) must still be open at `now`. Otherwise 403 `step-up-required`; the client
 * then runs the step-up ceremony (`/api/auth/step-up/*`) and retries.
 */
export const assertSteppedUp = ({
  session,
  now,
}: {
  readonly session: Pick<SessionRow, 'elevatedUntil'>;
  readonly now: Date;
}): void => {
  if (session.elevatedUntil === null || session.elevatedUntil.getTime() <= now.getTime()) {
    throw new AppError({
      kind: 'forbidden',
      code: 'step-up-required',
      message: 'Confirm with your passkey to continue',
    });
  }
};

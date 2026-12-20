import type { FastifyBaseLogger } from 'fastify';

/**
 * A security event the owner is told about outside the app (features/auth.md, SECURITY.md §2
 * (R1)), in addition to its `auth_event` entry.
 */
export type SecurityAlert = {
  readonly kind:
    'setup_completed' | 'passkey_added' | 'recovery_code_used' | 'recovery_codes_regenerated';
  readonly at: Date;
};

/** Hands a security alert over for delivery; rejects when that fails. */
export type SecurityAlertSender = (alert: SecurityAlert) => Promise<void>;

/**
 * Sends an alert after the event has happened. A failed delivery is logged and never fails the
 * request: the action it reports is already done and recorded in `auth_event`.
 */
export const sendSecurityAlert = async ({
  send,
  alert,
  log,
}: {
  readonly send: SecurityAlertSender;
  readonly alert: SecurityAlert;
  readonly log: FastifyBaseLogger;
}): Promise<void> => {
  try {
    await send(alert);
  } catch (error: unknown) {
    log.error({ err: error, alertKind: alert.kind }, 'security alert could not be sent');
  }
};

import type { FastifyBaseLogger } from 'fastify';

/**
 * A security event the owner is told about outside the app (features/auth.md, SECURITY.md §2
 * (R1)), in addition to its `auth_event` entry.
 */
export type SecurityAlert = {
  readonly kind: 'recovery_code_used' | 'recovery_codes_regenerated';
  /** Client address of the request that caused the event. */
  readonly ip: string;
  readonly at: Date;
};

/** Delivers a security alert; the Telegram channel provides one in P1-03b. */
export type SecurityAlertSender = (alert: SecurityAlert) => Promise<void>;

/** The sender until a delivery channel exists: alerts go nowhere, `auth_event` is the record. */
export const discardSecurityAlert: SecurityAlertSender = () => Promise.resolve();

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

import { createHash, randomBytes } from 'node:crypto';
import type { SessionRepository, SessionRow } from './session.repository.ts';

export type SessionScope = SessionRow['scope'];
export type ClientKind = SessionRow['clientKind'];

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** Sliding lifetime of a full session (ADR 0005). */
export const fullSessionLifetimeMs = 30 * dayMs;
/** Fixed lifetime of a recovery session (SECURITY.md §3 (4)); never extended. */
export const recoverySessionLifetimeMs = 15 * minuteMs;
/** A full session is extended at most once per this interval, so requests rarely write. */
export const sessionRenewalIntervalMs = 60 * minuteMs;
/** How long a step-up keeps sensitive actions unlocked (SECURITY.md §3 (3)). */
export const stepUpLifetimeMs = 10 * minuteMs;

const lifetimeMs = (scope: SessionScope): number =>
  scope === 'full' ? fullSessionLifetimeMs : recoverySessionLifetimeMs;

const tokenBytes = 32;
/** 32 random bytes in base64url without padding. */
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const userAgentMaxLength = 300;

/** SHA-256 of the token as sent by the client; only this hash is stored (ADR 0005). */
export const hashSessionToken = (token: string): Buffer =>
  createHash('sha256').update(token, 'utf8').digest();

export type IssuedSession = {
  /** The secret for the cookie; never stored or logged. */
  readonly token: string;
  readonly session: SessionRow;
};

export type AuthenticatedSession = {
  readonly session: SessionRow;
  /** `true` when this request extended the session, so the cookie lifetime must be refreshed. */
  readonly renewed: boolean;
};

export type SessionService = {
  readonly create: (input: {
    readonly scope: SessionScope;
    readonly clientKind: ClientKind;
    readonly userAgent: string;
    readonly ip: string;
  }) => Promise<IssuedSession>;
  /** Resolves a client token to its live session; `undefined` for unknown, expired or malformed tokens. */
  readonly authenticate: (token: string) => Promise<AuthenticatedSession | undefined>;
  /** Every session that has not expired, most recently seen first. */
  readonly listActive: () => Promise<SessionRow[]>;
  /** Opens the session's step-up window for `stepUpLifetimeMs` from now; returns its end. */
  readonly elevate: (sessionId: string) => Promise<Date>;
  /** Deletes the session a client token belongs to; unknown or malformed tokens are ignored. */
  readonly revokeByToken: (token: string) => Promise<void>;
  /** Deletes one session; `false` when no session has this id. */
  readonly revoke: (sessionId: string) => Promise<boolean>;
  /** Deletes every session ("log out everywhere"); returns how many there were. */
  readonly revokeAll: () => Promise<number>;
};

export type SessionServiceOptions = {
  readonly repository: SessionRepository;
  readonly clock: () => Date;
};

export const createSessionService = ({
  repository,
  clock,
}: SessionServiceOptions): SessionService => ({
  create: async ({ scope, clientKind, userAgent, ip }) => {
    const token = randomBytes(tokenBytes).toString('base64url');
    // `created_at` and `expires_at` come from one reading of the clock: the recovery-lifetime CHECK compares them.
    const now = clock();
    const session = await repository.insert({
      tokenHash: hashSessionToken(token),
      scope,
      clientKind,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + lifetimeMs(scope)),
      userAgent: userAgent.slice(0, userAgentMaxLength),
      ip,
    });
    return { token, session };
  },

  authenticate: async (token) => {
    if (!tokenPattern.test(token)) {
      return undefined;
    }
    const now = clock();
    const session = await repository.findActiveByTokenHash({
      tokenHash: hashSessionToken(token),
      now,
    });
    if (session === undefined) {
      return undefined;
    }
    const isRenewalDue =
      session.scope === 'full' &&
      now.getTime() - session.lastSeenAt.getTime() >= sessionRenewalIntervalMs;
    if (!isRenewalDue) {
      return { session, renewed: false };
    }
    const expiresAt = new Date(now.getTime() + fullSessionLifetimeMs);
    await repository.extend({ id: session.id, lastSeenAt: now, expiresAt });
    return { session: { ...session, lastSeenAt: now, expiresAt }, renewed: true };
  },

  listActive: () => repository.listActive(clock()),

  elevate: async (sessionId) => {
    const elevatedUntil = new Date(clock().getTime() + stepUpLifetimeMs);
    await repository.elevate({ id: sessionId, elevatedUntil });
    return elevatedUntil;
  },

  revokeByToken: async (token) => {
    if (tokenPattern.test(token)) {
      await repository.deleteByTokenHash(hashSessionToken(token));
    }
  },

  revoke: (sessionId) => repository.deleteById(sessionId),

  revokeAll: () => repository.deleteAll(),
});

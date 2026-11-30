import { randomUUID } from 'node:crypto';
import type { SessionRepository, SessionRow } from '../src/modules/auth/session.repository.ts';
import {
  createSessionService,
  type SessionScope,
  type SessionService,
} from '../src/modules/auth/session.service.ts';
import { sessionCookieName } from '../src/plugins/auth.ts';

/** `SessionRepository` over a Map, for unit tests of the service and the auth hook. */
export const createInMemorySessionRepository = (): SessionRepository & {
  readonly rows: Map<string, SessionRow>;
} => {
  const rows = new Map<string, SessionRow>();
  return {
    rows,
    insert: (row) => {
      const now = new Date();
      const inserted: SessionRow = {
        ...row,
        id: row.id ?? randomUUID(),
        clientKind: row.clientKind ?? 'web',
        createdAt: row.createdAt ?? now,
        lastSeenAt: row.lastSeenAt ?? now,
        elevatedUntil: row.elevatedUntil ?? null,
      };
      rows.set(inserted.id, inserted);
      return Promise.resolve(inserted);
    },
    findActiveByTokenHash: ({ tokenHash, now }) =>
      Promise.resolve(
        [...rows.values()].find(
          (row) => row.tokenHash.equals(tokenHash) && row.expiresAt.getTime() > now.getTime(),
        ),
      ),
    listActive: (now) =>
      Promise.resolve(
        [...rows.values()]
          .filter((row) => row.expiresAt.getTime() > now.getTime())
          .toSorted(
            (a, b) =>
              b.lastSeenAt.getTime() - a.lastSeenAt.getTime() ||
              b.createdAt.getTime() - a.createdAt.getTime(),
          ),
      ),
    extend: ({ id, lastSeenAt, expiresAt }) => {
      const row = rows.get(id);
      if (row !== undefined) {
        rows.set(id, { ...row, lastSeenAt, expiresAt });
      }
      return Promise.resolve();
    },
    elevate: ({ id, elevatedUntil }) => {
      const row = rows.get(id);
      if (row !== undefined) {
        rows.set(id, { ...row, elevatedUntil });
      }
      return Promise.resolve();
    },
    deleteByTokenHash: (tokenHash) => {
      for (const row of rows.values()) {
        if (row.tokenHash.equals(tokenHash)) {
          rows.delete(row.id);
        }
      }
      return Promise.resolve();
    },
    deleteById: (id) => Promise.resolve(rows.delete(id)),
    deleteAll: () => {
      const count = rows.size;
      rows.clear();
      return Promise.resolve(count);
    },
  };
};

export type TestSessions = {
  readonly sessions: SessionService;
  readonly repository: ReturnType<typeof createInMemorySessionRepository>;
  /** Creates a session and returns the `Cookie` request header that carries it. */
  readonly signIn: (scope?: SessionScope) => Promise<string>;
};

/** In-memory sessions with a controllable clock (defaults to the real one). */
export const createTestSessions = ({
  clock = () => new Date(),
}: { readonly clock?: () => Date } = {}): TestSessions => {
  const repository = createInMemorySessionRepository();
  const sessions = createSessionService({ repository, clock });
  return {
    sessions,
    repository,
    signIn: async (scope = 'full') => {
      const { token } = await sessions.create({
        scope,
        clientKind: 'web',
        userAgent: 'vitest',
        ip: '127.0.0.1',
      });
      return `${sessionCookieName}=${token}`;
    },
  };
};

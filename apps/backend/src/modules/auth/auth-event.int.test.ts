import { desc } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { authEvent } from '../../db/schema/index.ts';
import { createAuthEventWriter } from './auth-event.ts';

const database = await createTestDatabase();
const recordAuthEvent = createAuthEventWriter(database.db);

afterAll(async () => {
  await database.drop();
});

const latestEvent = async () => {
  const [row] = await database.db
    .select()
    .from(authEvent)
    .orderBy(desc(authEvent.createdAt), desc(authEvent.id))
    .limit(1);
  return row;
};

describe('auth event writer', () => {
  it('appends a request event with its context', async () => {
    await recordAuthEvent({
      kind: 'passkey_added',
      ip: '192.0.2.1',
      userAgent: 'Firefox',
      detail: 'Laptop',
    });
    expect(await latestEvent()).toMatchObject({
      kind: 'passkey_added',
      ip: '192.0.2.1',
      userAgent: 'Firefox',
      detail: 'Laptop',
    });
  });

  it('stores a CLI event without client context', async () => {
    await recordAuthEvent({ kind: 'session_revoked', ip: null, userAgent: null });
    expect(await latestEvent()).toMatchObject({
      kind: 'session_revoked',
      ip: null,
      userAgent: null,
      detail: null,
    });
  });

  it('truncates the user agent to 300 characters', async () => {
    await recordAuthEvent({ kind: 'login_failed', ip: '192.0.2.1', userAgent: 'x'.repeat(500) });
    expect((await latestEvent())?.userAgent).toHaveLength(300);
  });
});

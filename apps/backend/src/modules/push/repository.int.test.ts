import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { pushSubscription } from '../../db/schema/index.ts';
import { createPushSubscriptionRepository, type PushSubscriptionInput } from './repository.ts';

const database = await createTestDatabase();
const { db } = database;
const repository = createPushSubscriptionRepository(db);

afterAll(async () => {
  await database.drop();
});

beforeEach(async () => {
  await db.delete(pushSubscription);
});

const endpoint = 'https://web.push.apple.com/QGuQyavXutnMH8jYfMpM';

const input = (overrides: Partial<PushSubscriptionInput> = {}): PushSubscriptionInput => ({
  endpoint,
  p256dh: `BA${'a'.repeat(85)}`,
  auth: 'a'.repeat(22),
  label: 'iPhone',
  userAgent: 'Mozilla/5.0 (iPhone)',
  ...overrides,
});

describe('upsert', () => {
  it('stores a new subscription without deliveries or failures', async () => {
    const row = await repository.upsert(input());

    expect(row).toMatchObject({
      ...input(),
      lastSuccessAt: null,
      consecutiveFailures: 0,
    });
  });

  it('updates a known endpoint in place and resets its failures', async () => {
    const first = await repository.upsert(input());
    const deliveredAt = new Date('2026-12-01T07:00:00Z');
    await db
      .update(pushSubscription)
      .set({ consecutiveFailures: 4, lastSuccessAt: deliveredAt })
      .where(eq(pushSubscription.id, first.id));

    const renewed = input({
      p256dh: `BP${'b'.repeat(85)}`,
      auth: 'b'.repeat(22),
      label: 'iPhone 17',
      userAgent: null,
    });
    const second = await repository.upsert(renewed);

    expect(second).toEqual({
      ...renewed,
      id: first.id,
      createdAt: first.createdAt,
      lastSuccessAt: deliveredAt,
      consecutiveFailures: 0,
    });
    expect(await repository.list()).toHaveLength(1);
  });

  it('keeps the first 300 characters of a user agent', async () => {
    const row = await repository.upsert(input({ userAgent: 'x'.repeat(400) }));

    expect(row.userAgent).toBe('x'.repeat(300));
  });
});

describe('list', () => {
  it('returns subscriptions oldest first', async () => {
    await db.insert(pushSubscription).values([
      {
        ...input({ endpoint: `${endpoint}-new`, label: 'New' }),
        createdAt: new Date('2026-12-02'),
      },
      {
        ...input({ endpoint: `${endpoint}-old`, label: 'Old' }),
        createdAt: new Date('2026-12-01'),
      },
    ]);

    const labels = (await repository.list()).map((row) => row.label);

    expect(labels).toEqual(['Old', 'New']);
  });
});

describe('rename', () => {
  it('sets the label', async () => {
    const { id } = await repository.upsert(input());

    const renamed = await repository.rename({ id, label: 'Work phone' });

    expect(renamed).toMatchObject({ id, label: 'Work phone', endpoint });
  });

  it('returns undefined for a missing id', async () => {
    await repository.upsert(input());

    expect(await repository.rename({ id: randomUUID(), label: 'Ghost' })).toBeUndefined();
  });
});

describe('remove', () => {
  it('deletes the subscription', async () => {
    const { id } = await repository.upsert(input());

    expect(await repository.remove(id)).toBe(true);
    expect(await repository.list()).toEqual([]);
  });

  it('returns false for a missing id and deletes nothing', async () => {
    await repository.upsert(input());

    expect(await repository.remove(randomUUID())).toBe(false);
    expect(await repository.list()).toHaveLength(1);
  });
});

describe('recordSuccess', () => {
  it('sets the delivery time and resets the failures of that subscription only', async () => {
    const delivered = await repository.upsert(input());
    const other = await repository.upsert(input({ endpoint: `${endpoint}-other` }));
    await db.update(pushSubscription).set({ consecutiveFailures: 5 });
    const at = new Date('2026-12-13T07:00:00Z');

    await repository.recordSuccess({ id: delivered.id, at });

    expect(await repository.list()).toEqual(
      expect.arrayContaining([
        { ...delivered, lastSuccessAt: at, consecutiveFailures: 0 },
        { ...other, consecutiveFailures: 5 },
      ]),
    );
  });
});

describe('recordFailure', () => {
  it('counts up to 9 failures and deletes the subscription on the 10th', async () => {
    const { id } = await repository.upsert(input());

    for (let failures = 1; failures < 10; failures += 1) {
      expect(await repository.recordFailure(id)).toBe(false);
      expect(await repository.list()).toMatchObject([{ id, consecutiveFailures: failures }]);
    }

    expect(await repository.recordFailure(id)).toBe(true);
    expect(await repository.list()).toEqual([]);
  });

  it('returns false for a missing id', async () => {
    expect(await repository.recordFailure(randomUUID())).toBe(false);
  });
});

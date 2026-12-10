import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { expectViolation } from '../../../test/violations.ts';
import { pushSubscription } from './push.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

type NewPushSubscription = typeof pushSubscription.$inferInsert;

let endpointCounter = 0;
/** A distinct endpoint per insert, so only the constraint under test can fail. */
const uniqueEndpoint = () => {
  endpointCounter += 1;
  return `https://web.push.apple.com/subscription-${String(endpointCounter)}`;
};

const subscription = (overrides: Partial<NewPushSubscription> = {}): NewPushSubscription => ({
  endpoint: uniqueEndpoint(),
  p256dh: `B${'A'.repeat(86)}`,
  auth: 'abcdefghijklmnopqrst-_',
  label: 'iPhone',
  ...overrides,
});

describe('push_subscription', () => {
  it('starts without deliveries or failures', async () => {
    const values = subscription();
    const [row] = await db.insert(pushSubscription).values(values).returning();

    expect(row).toMatchObject({
      ...values,
      userAgent: null,
      lastSuccessAt: null,
      consecutiveFailures: 0,
    });
    expect(row?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row?.createdAt).toBeInstanceOf(Date);
  });

  it('keeps one subscription per endpoint', async () => {
    const endpoint = uniqueEndpoint();
    await db.insert(pushSubscription).values(subscription({ endpoint }));

    await expectViolation(
      db.insert(pushSubscription).values(subscription({ endpoint, label: 'Other' })),
      'push_subscription_endpoint_unique',
    );
  });

  it.each<[string, Partial<NewPushSubscription>, string]>([
    ['a plain-http endpoint', { endpoint: 'http://push.example.test/1' }, 'endpoint_check'],
    ['a p256dh key one character short', { p256dh: 'A'.repeat(86) }, 'p256dh_check'],
    ['a padded p256dh key', { p256dh: `${'A'.repeat(86)}=` }, 'p256dh_check'],
    ['a standard-base64 p256dh key', { p256dh: `${'A'.repeat(86)}+` }, 'p256dh_check'],
    ['an auth secret one character too long', { auth: `${'A'.repeat(22)}A` }, 'auth_check'],
    ['a padded auth secret', { auth: `${'A'.repeat(22)}==` }, 'auth_check'],
    ['an empty label', { label: '' }, 'label_check'],
    ['a label over 64 characters', { label: 'x'.repeat(65) }, 'label_check'],
    ['a negative failure count', { consecutiveFailures: -1 }, 'failures_check'],
  ])('rejects %s', async (_case, overrides, constraint) => {
    await expectViolation(
      db.insert(pushSubscription).values(subscription(overrides)),
      `push_subscription_${constraint}`,
    );
  });

  it('accepts a 64-character label and a user agent', async () => {
    const values = subscription({ label: 'x'.repeat(64), userAgent: 'Mozilla/5.0 (iPhone)' });
    const [row] = await db.insert(pushSubscription).values(values).returning();

    expect(row).toMatchObject(values);
  });
});

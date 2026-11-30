import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../../../test/db.ts';
import { createTestAuthenticator } from '../../../test/webauthn-authenticator.ts';
import { webauthnChallenge, webauthnCredential } from '../../db/schema/index.ts';
import { createChallengeRepository } from './challenge.repository.ts';
import { createWebAuthnService, generateUserHandle } from './webauthn.service.ts';

const database = await createTestDatabase();
const { db } = database;

afterAll(async () => {
  await database.drop();
});

const appOrigin = 'https://dash.example.test';
const now = new Date('2026-03-01T12:00:00Z');

describe('webauthn service with PostgreSQL', () => {
  it('registers a passkey whose mapped row fits webauthn_credential', async () => {
    const service = createWebAuthnService({
      appOrigin,
      rpId: 'dash.example.test',
      rpName: 'Dashboard',
      challenges: createChallengeRepository(db),
    });
    const authenticator = createTestAuthenticator();
    const options = await service.registrationOptions({
      userHandle: generateUserHandle(),
      excludeCredentialIds: [],
      sessionId: null,
      now,
    });

    const { credential } = await service.verifyRegistration({
      response: authenticator.register({ options, origin: appOrigin, backedUp: true }),
      nickname: 'iPhone',
      now,
    });
    const [row] = await db.insert(webauthnCredential).values(credential).returning();

    expect(row).toMatchObject({
      credentialId: authenticator.credentialId,
      publicKey: authenticator.cosePublicKey,
      signCount: 0,
      transports: ['internal'],
      deviceType: 'multiDevice',
      backedUp: true,
      nickname: 'iPhone',
      createdAt: now,
      lastUsedAt: null,
    });
    expect(await db.select().from(webauthnChallenge)).toEqual([]);
  });
});

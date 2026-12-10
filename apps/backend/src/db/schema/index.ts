/**
 * Drizzle schema barrel: every table and enum module is re-exported here so that
 * drizzle-kit (migration generation) and the typed client see the whole schema.
 */
export {
  authEventKindEnum,
  backupRunKindEnum,
  challengeKindEnum,
  clientKindEnum,
  dataSourceEnum,
  localeEnum,
  sessionScopeEnum,
} from './enums.ts';
export { appSettings } from './settings.ts';
export { authEvent, recoveryCode, session, webauthnChallenge, webauthnCredential } from './auth.ts';
export { pushSubscription } from './push.ts';
export { apiCache, backupRun, dataSourceStatus } from './system.ts';

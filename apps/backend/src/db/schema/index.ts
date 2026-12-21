/**
 * Drizzle schema barrel: every table and enum module is re-exported here so that
 * drizzle-kit (migration generation) and the typed client see the whole schema.
 */
export {
  authEventKindEnum,
  backupRunKindEnum,
  bigMatchReasonEnum,
  captureSourceEnum,
  challengeKindEnum,
  channelEnum,
  clientKindEnum,
  dataSourceEnum,
  deadlinePriorityEnum,
  deadlineStatusEnum,
  deliveryStatusEnum,
  eventKindEnum,
  eventStatusEnum,
  f1SessionTypeEnum,
  inboxStatusEnum,
  localeEnum,
  notificationStatusEnum,
  notificationTypeEnum,
  sessionScopeEnum,
  sportEnum,
  subjectStatusEnum,
} from './enums.ts';
export { appSettings } from './settings.ts';
export { authEvent, recoveryCode, session, webauthnChallenge, webauthnCredential } from './auth.ts';
export { f1Circuit, f1Constructor, f1Driver, f1Session, f1SessionResult, f1Weekend } from './f1.ts';
export { inboxItem } from './inbox.ts';
export {
  eventReminderRule,
  notification,
  notificationDelivery,
  notificationPreference,
} from './notifications.ts';
export { pushSubscription } from './push.ts';
export { deadline, subject } from './school.ts';
export {
  competition,
  eventWatch,
  footballMatch,
  spoilerSetting,
  sportEvent,
  team,
} from './sports.ts';
export { apiCache, backupRun, dataSourceStatus } from './system.ts';
export { telegramUpdate } from './telegram.ts';
export { weatherLocation } from './weather.ts';

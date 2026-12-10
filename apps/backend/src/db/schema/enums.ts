import {
  channels,
  dataSources,
  deliveryStatuses,
  localeSchema,
  notificationStatuses,
  notificationTypes,
} from '@projectu/core-schemas';
import { pgEnum } from 'drizzle-orm/pg-core';

/**
 * PostgreSQL enums used by the tables that exist so far (DATA-MODEL.md "Enums").
 * An enum that is also part of the API contract takes its values from `core-schemas`.
 */
export const localeEnum = pgEnum('locale', localeSchema.enum);

export const sessionScopeEnum = pgEnum('session_scope', ['full', 'recovery']);

export const clientKindEnum = pgEnum('client_kind', ['web', 'native']);

export const challengeKindEnum = pgEnum('challenge_kind', ['registration', 'authentication']);

export const authEventKindEnum = pgEnum('auth_event_kind', [
  'setup_completed',
  'login_succeeded',
  'login_failed',
  'passkey_added',
  'passkey_removed',
  'recovery_code_used',
  'recovery_codes_regenerated',
  'session_revoked',
  'ical_token_rotated',
  'auth_reset',
]);

export const dataSourceEnum = pgEnum('data_source', dataSources);

/** What a `backup_run` row reports: the nightly backup or a restore drill (`ops/restore-test.sh`). */
export const backupRunKindEnum = pgEnum('backup_run_kind', ['backup', 'restore_drill']);

export const sportEnum = pgEnum('sport', ['football', 'f1']);

export const f1SessionTypeEnum = pgEnum('f1_session_type', [
  'fp1',
  'fp2',
  'fp3',
  'sprint_qualifying',
  'sprint',
  'qualifying',
  'race',
]);

export const notificationTypeEnum = pgEnum('notification_type', notificationTypes);

export const notificationStatusEnum = pgEnum('notification_status', notificationStatuses);

export const channelEnum = pgEnum('channel', channels);

export const deliveryStatusEnum = pgEnum('delivery_status', deliveryStatuses);

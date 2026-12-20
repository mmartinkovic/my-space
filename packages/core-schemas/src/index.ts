import { z } from 'zod';

export {
  authEventIdSchema,
  authEventKindSchema,
  authEventKinds,
  authEventListResponseSchema,
  authEventSchema,
  authenticationOptionsSchema,
  authenticationResponseSchema,
  authenticatorTransports,
  loginVerifyRequestSchema,
  passkeyAddVerifyRequestSchema,
  passkeyIdSchema,
  passkeyListResponseSchema,
  passkeyNicknameSchema,
  passkeyRenameRequestSchema,
  passkeySchema,
  recoveryCodeStatusResponseSchema,
  recoveryCodesResponseSchema,
  recoveryPasskeyVerifyRequestSchema,
  recoveryRequestSchema,
  registrationOptionsSchema,
  registrationResponseSchema,
  sessionIdSchema,
  sessionListResponseSchema,
  sessionSchema,
  setupOptionsRequestSchema,
  setupVerifyRequestSchema,
  setupVerifyResponseSchema,
  stepUpResponseSchema,
  stepUpVerifyRequestSchema,
} from './auth.ts';
export type {
  AuthEvent,
  AuthEventId,
  AuthEventKind,
  AuthEventListResponse,
  AuthenticationOptions,
  AuthenticationResponse,
  AuthenticatorTransport,
  LoginVerifyRequest,
  Passkey,
  PasskeyAddVerifyRequest,
  PasskeyId,
  PasskeyListResponse,
  PasskeyRenameRequest,
  RecoveryCodeStatusResponse,
  RecoveryCodesResponse,
  RecoveryPasskeyVerifyRequest,
  RecoveryRequest,
  RegistrationOptions,
  RegistrationResponse,
  Session,
  SessionId,
  SessionListResponse,
  SetupOptionsRequest,
  SetupVerifyRequest,
  SetupVerifyResponse,
  StepUpResponse,
  StepUpVerifyRequest,
} from './auth.ts';
export { idSchema } from './common.ts';
export type { Id } from './common.ts';
export {
  deadlineCreateRequestSchema,
  deadlineIdSchema,
  deadlineListQuerySchema,
  deadlineListResponseSchema,
  deadlinePriorities,
  deadlinePrioritySchema,
  deadlineSchema,
  deadlineStatusSchema,
  deadlineStatuses,
  deadlineUpdateRequestSchema,
  subjectIdSchema,
} from './deadlines.ts';
export type {
  Deadline,
  DeadlineCreateRequest,
  DeadlineId,
  DeadlineListQuery,
  DeadlineListResponse,
  DeadlinePriority,
  DeadlineStatus,
  DeadlineUpdateRequest,
  SubjectId,
} from './deadlines.ts';
export { errorResponseSchema, validationIssueSchema } from './errors.ts';
export type { ErrorResponse, ValidationIssue } from './errors.ts';
export { livenessResponseSchema, readinessResponseSchema } from './health.ts';
export type { LivenessResponse, ReadinessResponse } from './health.ts';
export {
  captureSourceSchema,
  captureSources,
  inboxConversionResponseSchema,
  inboxItemCreateRequestSchema,
  inboxItemIdSchema,
  inboxItemSchema,
  inboxListQuerySchema,
  inboxListResponseSchema,
  inboxStatusSchema,
  inboxStatuses,
  inboxViewSchema,
  inboxViews,
} from './inbox.ts';
export type {
  CaptureSource,
  InboxConversionResponse,
  InboxItem,
  InboxItemCreateRequest,
  InboxItemId,
  InboxListQuery,
  InboxListResponse,
  InboxStatus,
  InboxView,
} from './inbox.ts';
export {
  budgetThresholdPercents,
  channelSchema,
  channels,
  deliveryStatusSchema,
  deliveryStatuses,
  notificationDeliverySchema,
  notificationIdSchema,
  notificationListItemSchema,
  notificationListResponseSchema,
  notificationParamsSchema,
  notificationPreferenceSchema,
  notificationSettingsSchema,
  notificationSettingsUpdateRequestSchema,
  notificationStatusSchema,
  notificationStatuses,
  notificationTypeSchema,
  notificationTypes,
  quietHoursSchema,
  reminderMinutesBeforeSchema,
} from './notifications.ts';
export type {
  Channel,
  DeliveryStatus,
  NotificationDelivery,
  NotificationId,
  NotificationListItem,
  NotificationListResponse,
  NotificationParams,
  NotificationPreference,
  NotificationSettings,
  NotificationSettingsUpdateRequest,
  NotificationStatus,
  NotificationType,
} from './notifications.ts';
export {
  pushEndpointHost,
  pushServiceHosts,
  pushSubscribeRequestSchema,
  pushSubscriptionIdSchema,
  pushSubscriptionInfoSchema,
  pushSubscriptionLabelSchema,
  pushSubscriptionListResponseSchema,
  pushSubscriptionRenameRequestSchema,
  pushTestResponseSchema,
  vapidPublicKeyResponseSchema,
} from './push.ts';
export type {
  PushSubscribeRequest,
  PushSubscriptionId,
  PushSubscriptionInfo,
  PushSubscriptionListResponse,
  PushSubscriptionRenameRequest,
  PushTestResponse,
  VapidPublicKeyResponse,
} from './push.ts';
export {
  spoilerSettingsSchema,
  spoilerSettingsUpdateRequestSchema,
  sportEventIdSchema,
  sportSchema,
  sports,
} from './sports.ts';
export type {
  SpoilerSettings,
  SpoilerSettingsUpdateRequest,
  Sport,
  SportEventId,
} from './sports.ts';
export {
  subjectCreateRequestSchema,
  subjectListResponseSchema,
  subjectSchema,
  subjectStatusSchema,
  subjectStatuses,
  subjectUpdateRequestSchema,
} from './subjects.ts';
export type {
  Subject,
  SubjectCreateRequest,
  SubjectListResponse,
  SubjectStatus,
  SubjectUpdateRequest,
} from './subjects.ts';
export {
  backupRunSchema,
  dataSourceHealthSchema,
  dataSourceSchema,
  dataSources,
  failedJobSchema,
  systemSummaryResponseSchema,
} from './system.ts';
export type {
  BackupRun,
  DataSource,
  DataSourceHealth,
  FailedJob,
  SystemSummaryResponse,
} from './system.ts';
export {
  telegramDeliveryErrorSchema,
  telegramStatusResponseSchema,
  telegramTestFailureReasonSchema,
  telegramTestFailureReasons,
  telegramTestResponseSchema,
} from './telegram.ts';
export type {
  TelegramDeliveryError,
  TelegramStatusResponse,
  TelegramTestFailureReason,
  TelegramTestResponse,
} from './telegram.ts';
export { requestHeaderSchema, whoamiResponseSchema } from './tools.ts';
export type { RequestHeader, WhoamiResponse } from './tools.ts';

/** UI and message languages supported by the app (ADR 0008). */
export const localeSchema = z.enum(['sk', 'en']);

export type Locale = z.infer<typeof localeSchema>;

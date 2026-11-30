import { z } from 'zod';

export {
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
  AuthenticationOptions,
  AuthenticationResponse,
  AuthenticatorTransport,
  LoginVerifyRequest,
  Passkey,
  PasskeyAddVerifyRequest,
  PasskeyId,
  PasskeyListResponse,
  PasskeyRenameRequest,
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
export { errorResponseSchema, validationIssueSchema } from './errors.ts';
export type { ErrorResponse, ValidationIssue } from './errors.ts';
export { livenessResponseSchema, readinessResponseSchema } from './health.ts';
export type { LivenessResponse, ReadinessResponse } from './health.ts';

/** UI and message languages supported by the app (ADR 0008). */
export const localeSchema = z.enum(['sk', 'en']);

export type Locale = z.infer<typeof localeSchema>;

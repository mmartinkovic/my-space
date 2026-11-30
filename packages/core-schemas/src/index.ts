import { z } from 'zod';

export {
  authenticatorTransports,
  passkeyNicknameSchema,
  registrationOptionsSchema,
  registrationResponseSchema,
  setupOptionsRequestSchema,
  setupVerifyRequestSchema,
  setupVerifyResponseSchema,
} from './auth.ts';
export type {
  AuthenticatorTransport,
  RegistrationOptions,
  RegistrationResponse,
  SetupOptionsRequest,
  SetupVerifyRequest,
  SetupVerifyResponse,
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

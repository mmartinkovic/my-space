import type { z } from 'zod';

/** Why a text input breaks its core-schemas rule; the auth rules only limit the length. */
export type FieldProblem =
  { readonly kind: 'required' } | { readonly kind: 'too-long'; readonly max: number };

export type FieldCheck =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly problem: FieldProblem };

/**
 * Checks a text input against the schema the API validates it with, so the form and the server
 * agree on the rules. On success the value is the parsed one (trimmed where the schema trims).
 */
export const checkTextField = (schema: z.ZodString, input: string): FieldCheck => {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  const issue = result.error.issues[0];
  if (issue?.code === 'too_big') {
    return { ok: false, problem: { kind: 'too-long', max: Number(issue.maximum) } };
  }
  return { ok: false, problem: { kind: 'required' } };
};

export const problemOf = (check: FieldCheck): FieldProblem | null =>
  check.ok ? null : check.problem;

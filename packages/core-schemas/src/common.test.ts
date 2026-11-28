import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { idSchema, type Id } from './index.ts';

const deadlineIdSchema = idSchema('DeadlineId');

describe('idSchema', () => {
  it.each(['019a3f2e-7c11-7a3b-9d2e-4f5a6b7c8d9e', 'b3b8c1de-2f4a-4c6e-8a1b-0d9e8f7a6b5c'])(
    'accepts the UUID %s',
    (value) => {
      expect(deadlineIdSchema.parse(value)).toBe(value);
    },
  );

  it.each(['', '42', 'not-a-uuid', 42, null])('rejects %j', (value) => {
    expect(deadlineIdSchema.safeParse(value).success).toBe(false);
  });

  it('names the entity in the error message', () => {
    expect(deadlineIdSchema.safeParse('42').error?.issues[0]?.message).toBe('Invalid DeadlineId');
  });

  it('brands the parsed id so entities cannot be mixed up', () => {
    expectTypeOf<z.infer<typeof deadlineIdSchema>>().toEqualTypeOf<Id<'DeadlineId'>>();
    expectTypeOf<Id<'DeadlineId'>>().not.toEqualTypeOf<Id<'SubjectId'>>();
    expectTypeOf<string>().not.toExtend<Id<'DeadlineId'>>();
  });
});

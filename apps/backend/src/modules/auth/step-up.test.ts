import { describe, expect, it } from 'vitest';
import { AppError } from '../../errors.ts';
import { assertSteppedUp } from './step-up.ts';

const now = new Date('2026-03-01T12:00:00Z');
const at = (offsetMs: number) => new Date(now.getTime() + offsetMs);

const thrownDetail = (run: () => void) => {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof AppError) {
      return error.detail;
    }
    throw new Error('expected an AppError', { cause: error });
  }
  throw new Error('expected the guard to throw');
};

describe('assertSteppedUp', () => {
  it.each([
    ['ends a millisecond from now', at(1)],
    ['ends in 10 minutes', at(10 * 60_000)],
  ])('lets a session through whose step-up window %s', (_case, elevatedUntil) => {
    expect(() => {
      assertSteppedUp({ session: { elevatedUntil }, now });
    }).not.toThrow();
  });

  it.each([
    ['never stepped up', null],
    ['whose window ends right now', now],
    ['whose window ended a millisecond ago', at(-1)],
  ])('refuses a session that %s with 403 step-up-required', (_case, elevatedUntil) => {
    expect(
      thrownDetail(() => {
        assertSteppedUp({ session: { elevatedUntil }, now });
      }),
    ).toMatchObject({ kind: 'forbidden', code: 'step-up-required' });
  });
});

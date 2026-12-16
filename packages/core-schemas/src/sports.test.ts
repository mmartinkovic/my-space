import { describe, expect, it } from 'vitest';
import { spoilerSettingsSchema, spoilerSettingsUpdateRequestSchema } from './sports.ts';

describe('spoilerSettingsSchema', () => {
  it('requires every sport', () => {
    expect(
      spoilerSettingsSchema.safeParse({
        enabled: { football: true, f1: false },
        autoRevealHours: 24,
      }).success,
    ).toBe(true);
    expect(
      spoilerSettingsSchema.safeParse({ enabled: { football: true }, autoRevealHours: 24 }).success,
    ).toBe(false);
  });
});

describe('spoilerSettingsUpdateRequestSchema', () => {
  it.each([
    ['one sport', { enabled: { f1: false } }],
    ['both sports', { enabled: { football: false, f1: true } }],
    ['the shortest auto-reveal', { autoRevealHours: 1 }],
    ['the longest auto-reveal', { autoRevealHours: 720 }],
    ['everything', { enabled: { football: true }, autoRevealHours: 48 }],
  ])('accepts %s', (_case, body) => {
    expect(spoilerSettingsUpdateRequestSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an empty body', {}],
    ['no sport', { enabled: {} }],
    ['a misspelt member only', { autoRevealHour: 12 }],
    ['an unknown sport', { enabled: { tennis: true } }],
    ['a switch that is not a boolean', { enabled: { football: 'false' } }],
    ['0 hours', { autoRevealHours: 0 }],
    ['721 hours', { autoRevealHours: 721 }],
    ['a fraction of an hour', { autoRevealHours: 1.5 }],
    ['hours as text', { autoRevealHours: '24' }],
    ['null hours', { autoRevealHours: null }],
  ])('rejects %s', (_case, body) => {
    expect(spoilerSettingsUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { subjectCreateRequestSchema, subjectUpdateRequestSchema } from './subjects.ts';

const createRequest = (overrides: Record<string, unknown> = {}) => ({
  code: 'PRPR',
  name: 'Procedural programming',
  color: '#1a2b3c',
  ...overrides,
});

/** Values refused by both the create and the update request. */
const invalidMembers: [string, Record<string, unknown>][] = [
  ['an empty code', { code: '' }],
  ['a lower-case code', { code: 'prpr' }],
  ['a code with a space', { code: 'PR PR' }],
  ['a code with a hyphen', { code: 'PR-1' }],
  ['a code with a diacritic', { code: 'ČÍS' }],
  ['a code with a trailing newline', { code: 'PRPR\n' }],
  ['a code over 16 characters', { code: 'A'.repeat(17) }],
  ['an empty name', { name: '' }],
  ['a name of whitespace only', { name: '   ' }],
  ['a name over 100 characters', { name: 'x'.repeat(101) }],
  ['an upper-case colour', { color: '#1A2B3C' }],
  ['a colour without #', { color: '1a2b3c' }],
  ['a short colour', { color: '#abc' }],
  ['a colour with alpha', { color: '#1a2b3cff' }],
  ['a colour that is not hexadecimal', { color: '#1a2b3g' }],
  ['a colour name', { color: 'red' }],
];

describe('subjectCreateRequestSchema', () => {
  it.each(['A', '7', 'PRPR', 'MAT2', 'A'.repeat(16)])('accepts the code %s', (code) => {
    expect(subjectCreateRequestSchema.parse(createRequest({ code })).code).toBe(code);
  });

  it.each(['#000000', '#ffffff', '#1a2b3c'])('accepts the colour %s', (color) => {
    expect(subjectCreateRequestSchema.parse(createRequest({ color })).color).toBe(color);
  });

  it('trims the name', () => {
    const name = 'x'.repeat(100);
    expect(subjectCreateRequestSchema.parse(createRequest({ name: `  ${name} ` })).name).toBe(name);
  });

  it.each([
    ...invalidMembers,
    ['a missing code', { code: undefined }],
    ['a missing name', { name: undefined }],
    ['a missing colour', { color: undefined }],
  ])('rejects %s', (_case, overrides) => {
    expect(subjectCreateRequestSchema.safeParse(createRequest(overrides)).success).toBe(false);
  });
});

describe('subjectUpdateRequestSchema', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a name', { name: 'Essay writing' }],
    ['a status', { status: 'archived' }],
    ['every member', { ...createRequest(), status: 'active' }],
    ['nothing', {}],
  ])('returns only the members that are present: %s', (_case, request) => {
    expect(subjectUpdateRequestSchema.parse(request)).toStrictEqual(request);
  });

  it.each([...invalidMembers, ['an unknown status', { status: 'deleted' }]])(
    'rejects %s',
    (_case, request) => {
      expect(subjectUpdateRequestSchema.safeParse(request).success).toBe(false);
    },
  );
});

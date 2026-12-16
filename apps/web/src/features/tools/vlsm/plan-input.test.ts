import { describe, expect, it } from 'vitest';
import { parseHostsNeeded, readPlanInput, writePlanInput, type PlanInput } from './plan-input.ts';

const roundTrip = (input: PlanInput): PlanInput => {
  const params = new URLSearchParams();
  writePlanInput(params, input);
  return readPlanInput(new URLSearchParams(params.toString()));
};

describe('plan in the URL params', () => {
  it.each<{ title: string; input: PlanInput }>([
    {
      title: 'names with diacritics, & and ,',
      input: {
        base: '192.168.1.0/24',
        networks: [
          { name: 'Učebňa č. 3', hosts: '50' },
          { name: 'R&D = 100 %, lab+1', hosts: '10' },
        ],
      },
    },
    {
      title: 'an empty row between others and at the end',
      input: {
        base: '10.0.0.0/8',
        networks: [
          { name: 'A', hosts: '5' },
          { name: '', hosts: '' },
          { name: 'B', hosts: '' },
          { name: '', hosts: '' },
        ],
      },
    },
    {
      title: 'invalid text as typed',
      input: { base: '10.0.0.', networks: [{ name: ' ', hosts: '1,5&' }] },
    },
    { title: 'the untouched form', input: { base: '', networks: [{ name: '', hosts: '' }] } },
  ])('keeps $title', ({ input }) => {
    expect(roundTrip(input)).toEqual(input);
  });

  it.each([
    { title: 'no params', search: '' },
    { title: 'a name without hosts', search: 'name=LAN' },
    { title: 'hosts without a name', search: 'hosts=10' },
    { title: 'different counts', search: 'name=A&hosts=1&name=B' },
    { title: 'unknown params', search: 'net=A&row=1' },
  ])('starts with one empty row for $title', ({ search }) => {
    expect(readPlanInput(new URLSearchParams(search))).toEqual({
      base: '',
      networks: [{ name: '', hosts: '' }],
    });
  });

  it('keeps the base network when the rows are malformed', () => {
    expect(readPlanInput(new URLSearchParams('base=10.0.0.0/24&name=A')).base).toBe('10.0.0.0/24');
  });

  it('replaces the previous plan, keeps other params and adds none for the untouched form', () => {
    const params = new URLSearchParams('other=1&base=10.0.0.0/24&name=A&hosts=1&name=B&hosts=2');

    writePlanInput(params, { base: '', networks: [{ name: '', hosts: '' }] });

    expect(params.toString()).toBe('other=1');
  });
});

describe('parseHostsNeeded', () => {
  it.each([
    ['100', 100],
    [' 7 ', 7],
    ['0', 0],
    ['', Number.NaN],
    ['-5', Number.NaN],
    ['1.5', Number.NaN],
    ['1e3', Number.NaN],
    ['0x10', Number.NaN],
    ['ten', Number.NaN],
  ])('reads "%s" as %d', (text, hostsNeeded) => {
    expect(parseHostsNeeded(text)).toBe(hostsNeeded);
  });
});

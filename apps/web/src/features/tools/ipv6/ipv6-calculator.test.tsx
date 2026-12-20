// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ipv6Calculator } from './ipv6-calculator.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/ipv6';
const texts = getDictionary('en').tools.ipv6;

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(cleanup);

const openWith = (subnet: string): void => {
  window.history.replaceState(
    null,
    '',
    `${pagePath}?${new URLSearchParams({ subnet }).toString()}`,
  );
  render(<Ipv6Calculator locale="en" />);
};

const input = (): HTMLElement => screen.getByRole('textbox', { name: texts.inputLabel });

/** The definition list of the result as a map from label to value. */
const results = (sectionName = texts.results.title): Map<string | null, string | null> => {
  const section = within(screen.getByRole('region', { name: sectionName }));
  const values = section.getAllByRole('definition');
  return new Map(
    section
      .getAllByRole('term')
      .map((term, index) => [term.textContent, values[index]?.textContent ?? null] as const),
  );
};

describe('Ipv6Calculator', () => {
  it('shows every value of a /64 while typing', () => {
    render(<Ipv6Calculator locale="en" />);

    fireEvent.change(input(), { target: { value: '2001:DB8:0:0:8:800:200C:417A/64' } });

    expect([...results()]).toEqual([
      ['Compressed address', '2001:db8::8:800:200c:417a/64'],
      ['Full address', '2001:0db8:0000:0000:0008:0800:200c:417a/64'],
      ['Network', '2001:db8::/64'],
      ['First address', '2001:db8::'],
      ['Last address', '2001:db8::ffff:ffff:ffff:ffff'],
      ['Subnets /64', '1'],
      ['Address type', 'Documentation (2001:db8::/32, 3fff::/20)'],
    ]);
    expect(input().getAttribute('aria-invalid')).toBe('false');
  });

  it.each([
    {
      subnet: '::/0',
      compressed: '::/0',
      full: '0000:0000:0000:0000:0000:0000:0000:0000/0',
      type: 'Unspecified (::)',
    },
    {
      subnet: '0:0:0:0:0:0:0:1/128',
      compressed: '::1/128',
      full: '0000:0000:0000:0000:0000:0000:0000:0001/128',
      type: 'Loopback (::1)',
    },
    {
      subnet: 'fe80:0:0:1::1 64',
      compressed: 'fe80:0:0:1::1/64',
      full: 'fe80:0000:0000:0001:0000:0000:0000:0001/64',
      type: 'Link-local (fe80::/10)',
    },
    {
      subnet: '2001:db8:0:1:1:1:1:1/48',
      compressed: '2001:db8:0:1:1:1:1:1/48',
      full: '2001:0db8:0000:0001:0001:0001:0001:0001/48',
      type: 'Documentation (2001:db8::/32, 3fff::/20)',
    },
    {
      subnet: '::ffff:c000:201/96',
      compressed: '::ffff:192.0.2.1/96',
      full: '0000:0000:0000:0000:0000:ffff:c000:0201/96',
      type: 'IPv4-mapped (::ffff:0:0/96)',
    },
  ])('compresses and expands $subnet', ({ subnet, compressed, full, type }) => {
    openWith(subnet);

    const rows = results();
    expect(rows.get('Compressed address')).toBe(compressed);
    expect(rows.get('Full address')).toBe(full);
    expect(rows.get('Address type')).toBe(type);
  });

  it.each([
    { subnet: '::/0', count: '18,446,744,073,709,551,616' },
    { subnet: '2001:db8::/48', count: '65,536' },
    { subnet: '2001:db8::1/127', count: '0' },
  ])('counts the /64 subnets of $subnet without losing digits', ({ subnet, count }) => {
    openWith(subnet);

    expect(results().get('Subnets /64')).toBe(count);
  });

  it('localises the count and the type', () => {
    window.history.replaceState(null, '', `${pagePath}?subnet=fd00::1/32`);
    render(<Ipv6Calculator locale="sk" />);

    const rows = results('Výsledok');
    expect(rows.get('Podsiete /64')?.replaceAll(/\s/g, ' ')).toBe('4 294 967 296');
    expect(rows.get('Typ adresy')).toBe('Unikátna lokálna (fc00::/7)');
  });

  it.each([
    { code: 'missingPrefix', value: '2001:db8::1' },
    { code: 'invalidFormat', value: '2001:db8::1/64/8' },
    { code: 'invalidAddress', value: '2001:db8::1::2/64' },
    { code: 'invalidAddress', value: 'fe80::1%eth0/64' },
    { code: 'invalidPrefix', value: '2001:db8::1/129' },
    { code: 'invalidPrefix', value: '2001:db8::1/064' },
  ] as const)('explains $code for "$value" instead of showing a result', ({ code, value }) => {
    openWith('2001:db8::1/64');

    fireEvent.change(input(), { target: { value } });

    const error = screen.getByText(texts.errors[code]);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(screen.queryAllByRole('region')).toEqual([]);
  });

  it.each(['', '   '])('shows the hint and no error for the empty input "%s"', (value) => {
    openWith('2001:db8::1/64');

    fireEvent.change(input(), { target: { value } });

    expect(screen.getByText(texts.inputHint)).toBeDefined();
    expect(input().getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryAllByRole('region')).toEqual([]);
  });

  it('reads the input from the URL', () => {
    openWith('2001:db8:abcd:12::1/56');

    expect(screen.getByDisplayValue('2001:db8:abcd:12::1/56')).toBe(input());
    expect(results().get('Network')).toBe('2001:db8:abcd::/56');
  });

  it('writes the input to the URL without adding history entries', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<Ipv6Calculator locale="en" />);

    fireEvent.change(input(), { target: { value: '2001:db8::/32' } });
    expect(window.location.pathname).toBe(pagePath);
    expect(new URLSearchParams(window.location.search).get('subnet')).toBe('2001:db8::/32');
    expect(new URLSearchParams(window.location.search).get('other')).toBe('1');

    fireEvent.change(input(), { target: { value: '' } });
    expect(window.location.search).toBe('?other=1');
    expect(window.history.length).toBe(entries);
  });
});

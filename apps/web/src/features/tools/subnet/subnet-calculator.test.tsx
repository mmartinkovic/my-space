// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubnetCalculator } from './subnet-calculator.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/subnet';
const texts = getDictionary('en').tools.subnet;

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
  render(<SubnetCalculator locale="en" />);
};

const input = (): HTMLElement => screen.getByRole('textbox', { name: texts.inputLabel });

/** The definition list of a section as `[label, value]` pairs. */
const rowsOf = (sectionName: string): (readonly [string | null, string | null])[] => {
  const section = within(screen.getByRole('region', { name: sectionName }));
  const values = section.getAllByRole('definition');
  return section
    .getAllByRole('term')
    .map((term, index) => [term.textContent, values[index]?.textContent ?? null] as const);
};

describe('SubnetCalculator', () => {
  it('shows every value of a /24 while typing', () => {
    render(<SubnetCalculator locale="en" />);

    fireEvent.change(input(), { target: { value: '192.168.1.10/24' } });

    expect(rowsOf(texts.results.title)).toEqual([
      ['Network', '192.168.1.0/24'],
      ['Broadcast', '192.168.1.255'],
      ['First host', '192.168.1.1'],
      ['Last host', '192.168.1.254'],
      ['Hosts', '254'],
      ['Addresses', '256'],
      ['Mask', '255.255.255.0'],
      ['Wildcard mask', '0.0.0.255'],
      ['Class', 'C'],
      ['Address type', 'Private (RFC 1918)'],
    ]);
    expect(input().getAttribute('aria-invalid')).toBe('false');
  });

  it('splits the binary view of a /24 at the host bits', () => {
    openWith('192.168.1.10/24');

    const binary = within(screen.getByRole('region', { name: texts.binary.title }));
    const bits = binary
      .getAllByRole('definition')
      .map((value) => Array.from(value.querySelectorAll('span'), (part) => part.textContent));
    expect(bits).toEqual([
      ['11000000.10101000.00000001.', '00001010'],
      ['11111111.11111111.11111111.', '00000000'],
    ]);
    expect(binary.getByText('Network: 24 bits')).toBeDefined();
    expect(binary.getByText('Host: 8 bits')).toBeDefined();
  });

  it.each([
    { subnet: '10.0.0.1/0', parts: ['00001010.00000000.00000000.00000001'] },
    { subnet: '10.0.0.1/32', parts: ['00001010.00000000.00000000.00000001'] },
    { subnet: '10.0.0.1/12', parts: ['00001010.0000', '0000.00000000.00000001'] },
  ])('shows the address bits of $subnet in $parts.length part(s)', ({ subnet, parts }) => {
    openWith(subnet);

    const [address] = within(screen.getByRole('region', { name: texts.binary.title })).getAllByRole(
      'definition',
    );
    expect(Array.from(address?.querySelectorAll('span') ?? [], (part) => part.textContent)).toEqual(
      parts,
    );
  });

  it.each([
    { subnet: '10.0.0.0/31', first: '10.0.0.0', last: '10.0.0.1', hosts: '2' },
    { subnet: '10.0.0.7/32', first: '10.0.0.7', last: '10.0.0.7', hosts: '1' },
  ])('shows no broadcast for $subnet', ({ subnet, first, last, hosts }) => {
    openWith(subnet);

    const rows = new Map(rowsOf(texts.results.title));
    expect(rows.get('Broadcast')).toBe('None');
    expect(rows.get('First host')).toBe(first);
    expect(rows.get('Last host')).toBe(last);
    expect(rows.get('Hosts')).toBe(hosts);
  });

  it('localises the counts, the class and the type', () => {
    window.history.replaceState(null, '', `${pagePath}?subnet=224.0.0.1/4`);
    render(<SubnetCalculator locale="sk" />);

    const rows = new Map(rowsOf('Výsledok'));
    expect(rows.get('Počet adries')?.replaceAll(/\s/g, ' ')).toBe('268 435 456');
    expect(rows.get('Trieda')).toBe('D (multicast)');
    expect(rows.get('Typ adresy')).toBe('Multicast (224.0.0.0/4)');
  });

  it.each([
    { code: 'missingMask', value: '10.0.0.1' },
    { code: 'invalidFormat', value: '10.0.0.1/24/8' },
    { code: 'invalidAddress', value: '10.0.0.256/24' },
    { code: 'invalidMask', value: '10.0.0.1/33' },
  ] as const)('explains $code instead of showing a result', ({ code, value }) => {
    openWith('10.0.0.1/24');

    fireEvent.change(input(), { target: { value } });

    const error = screen.getByText(texts.errors[code]);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(screen.queryAllByRole('region')).toEqual([]);
  });

  it.each(['', '   '])('shows the hint and no error for the empty input "%s"', (value) => {
    openWith('10.0.0.1/24');

    fireEvent.change(input(), { target: { value } });

    expect(screen.getByText(texts.inputHint)).toBeDefined();
    expect(input().getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryAllByRole('region')).toEqual([]);
  });

  it('reads the input from the URL', () => {
    openWith('172.16.5.4 255.255.0.0');

    expect(screen.getByDisplayValue('172.16.5.4 255.255.0.0')).toBe(input());
    expect(new Map(rowsOf(texts.results.title)).get('Network')).toBe('172.16.0.0/16');
  });

  it('writes the input to the URL without adding history entries', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<SubnetCalculator locale="en" />);

    fireEvent.change(input(), { target: { value: '10.0.0.1/8' } });
    expect(window.location.pathname).toBe(pagePath);
    expect(new URLSearchParams(window.location.search).get('subnet')).toBe('10.0.0.1/8');
    expect(new URLSearchParams(window.location.search).get('other')).toBe('1');

    fireEvent.change(input(), { target: { value: '' } });
    expect(window.location.search).toBe('?other=1');
    expect(window.history.length).toBe(entries);
  });
});

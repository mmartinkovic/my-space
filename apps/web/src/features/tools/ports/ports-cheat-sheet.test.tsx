// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { commonPorts } from '@projectu/core-nettools';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortsCheatSheet } from './ports-cheat-sheet.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/ports';
const texts = getDictionary('en').tools.ports;

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(cleanup);

const openWith = (search: string): void => {
  window.history.replaceState(
    null,
    '',
    `${pagePath}?${new URLSearchParams({ search }).toString()}`,
  );
  render(<PortsCheatSheet locale="en" />);
};

const input = (): HTMLElement => screen.getByRole('textbox', { name: texts.searchLabel });

const portTable = () => within(screen.getByRole('region', { name: texts.table.title }));

/** The body rows of the port table as their cell texts. */
const portRows = (): (string | null)[][] =>
  portTable()
    .getAllByRole('row')
    .slice(1)
    .map((row) => Array.from(row.children, (cell) => cell.textContent));

describe('PortsCheatSheet', () => {
  it('lists the whole catalogue with a note for every port', () => {
    render(<PortsCheatSheet locale="en" />);

    const rows = portRows();
    expect(rows).toHaveLength(commonPorts.length);
    expect(rows[2]).toEqual(['22', 'TCP', 'SSH', texts.notes.ssh]);
    expect(rows.every((cells) => (cells[3] ?? '') !== '')).toBe(true);
  });

  it.each([
    { search: '443', ports: ['443'] },
    { search: 'SQL', ports: ['1433', '3306', '5432'] },
    { search: '  dhcpv6 ', ports: ['546', '547'] },
  ])('filters the table by "$search" while typing', ({ search, ports }) => {
    render(<PortsCheatSheet locale="en" />);

    fireEvent.change(input(), { target: { value: search } });

    expect(portRows().map(([port]) => port)).toEqual(ports);
  });

  it('shows both protocols and the IANA mark', () => {
    openWith('wireguard');

    expect(portRows()).toEqual([
      ['51820', 'UDP', 'WireGuard', `${texts.notes.wireguard}${texts.ianaMismatch.unassigned}`],
    ]);

    fireEvent.change(input(), { target: { value: '53' } });
    expect(portRows()[0]?.[1]).toBe('TCP, UDP');
  });

  it('shows a message instead of the table when nothing matches', () => {
    render(<PortsCheatSheet locale="en" />);

    fireEvent.change(input(), { target: { value: ' gopher ' } });

    expect(screen.getByRole('status').textContent).toBe(texts.noMatch({ query: 'gopher' }));
    expect(screen.queryByRole('region', { name: texts.table.title })).toBeNull();
    expect(screen.getByRole('region', { name: texts.layers.title })).toBeDefined();
  });

  it('restores the search from the URL', () => {
    openWith('ssh');

    expect(screen.getByDisplayValue('ssh')).toBe(input());
    expect(portRows().map(([port]) => port)).toEqual(['22']);
  });

  it('writes the search to the URL without adding history entries', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<PortsCheatSheet locale="en" />);

    fireEvent.change(input(), { target: { value: 'dns' } });
    expect(new URLSearchParams(window.location.search).get('search')).toBe('dns');
    expect(new URLSearchParams(window.location.search).get('other')).toBe('1');

    fireEvent.change(input(), { target: { value: '' } });
    expect(window.location.search).toBe('?other=1');
    expect(window.history.length).toBe(entries);
  });

  it('maps the OSI layers to the TCP/IP layers in Slovak', () => {
    render(<PortsCheatSheet locale="sk" />);

    const layers = within(screen.getByRole('region', { name: 'Vrstvy OSI a TCP/IP' }));
    const spans = layers
      .getAllByRole('cell')
      .filter((cell) => cell.hasAttribute('rowspan'))
      .map((cell) => [cell.textContent, cell.getAttribute('rowspan')]);
    expect(spans).toEqual([
      ['Aplikačná', '3'],
      ['Transportná', '1'],
      ['Internetová', '1'],
      ['Sieťového rozhrania', '2'],
    ]);
    expect(layers.getByRole('rowheader', { name: '3 Sieťová' })).toBeDefined();
  });
});

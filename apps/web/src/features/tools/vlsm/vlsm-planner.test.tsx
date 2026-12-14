// @vitest-environment jsdom
import { getDictionary } from '@projectu/core-i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VlsmPlanner } from './vlsm-planner.tsx';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const pagePath = '/tools/vlsm';
const { subnet: subnetTexts, vlsm: texts } = getDictionary('en').tools;

beforeEach(() => {
  window.history.replaceState(null, '', pagePath);
});

afterEach(cleanup);

type Network = readonly [name: string, hosts: string];

const openWith = (base: string, networks: readonly Network[]): void => {
  const params = new URLSearchParams({ base });
  for (const [name, hosts] of networks) {
    params.append('name', name);
    params.append('hosts', hosts);
  }
  window.history.replaceState(null, '', `${pagePath}?${params.toString()}`);
  render(<VlsmPlanner locale="en" />);
};

const baseInput = (): HTMLElement => screen.getByRole('textbox', { name: texts.baseLabel });

const row = (number: number) =>
  within(screen.getByRole('group', { name: texts.networks.rowTitle({ number }) }));

const hostsInput = (number: number): HTMLElement =>
  row(number).getByRole('textbox', { name: texts.networks.hosts });

const fillRow = (number: number, [name, hosts]: Network): void => {
  fireEvent.change(row(number).getByRole('textbox', { name: texts.networks.name }), {
    target: { value: name },
  });
  fireEvent.change(hostsInput(number), { target: { value: hosts } });
};

const addRow = (): void => {
  fireEvent.click(screen.getByRole('button', { name: texts.networks.add }));
};

/** Cells of the result table without its header, row by row. */
const tableRows = (): (string | null)[][] =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((tableRow) => Array.from(tableRow.children, (cell) => cell.textContent));

const plannedNames = (): (string | null | undefined)[] => tableRows().map(([name]) => name);

describe('VlsmPlanner', () => {
  it('plans a textbook example while typing, largest network first', () => {
    render(<VlsmPlanner locale="en" />);

    fireEvent.change(baseInput(), { target: { value: '192.168.1.0/24' } });
    fillRow(1, ['Link', '2']);
    addRow();
    fillRow(2, ['Sales', '50']);
    addRow();
    fillRow(3, ['LAN', '100']);

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Name',
      'Needed',
      'Size',
      'Network',
      'Host range',
      'Broadcast',
      'Unused',
    ]);
    expect(tableRows()).toEqual([
      ['LAN', '100', '128', '192.168.1.0/25', '192.168.1.1 – 192.168.1.126', '192.168.1.127', '26'],
      [
        'Sales',
        '50',
        '64',
        '192.168.1.128/26',
        '192.168.1.129 – 192.168.1.190',
        '192.168.1.191',
        '12',
      ],
      ['Link', '2', '4', '192.168.1.192/30', '192.168.1.193 – 192.168.1.194', '192.168.1.195', '0'],
    ]);
  });

  it('starts with an empty row and no error', () => {
    render(<VlsmPlanner locale="en" />);

    expect(screen.getByText(texts.baseHint)).toBeDefined();
    expect(baseInput().getAttribute('aria-invalid')).toBe('false');
    expect(hostsInput(1).getAttribute('aria-invalid')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('explains an invalid base network with the message of the subnet calculator', () => {
    openWith('192.168.1.0/24', [['LAN', '10']]);

    fireEvent.change(baseInput(), { target: { value: '192.168.1.0/33' } });

    const error = screen.getByText(subnetTexts.errors.invalidMask);
    expect(baseInput().getAttribute('aria-invalid')).toBe('true');
    expect(baseInput().getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each(['', '0', '-5', '1.5', 'ten'])(
    'shows needed hosts "%s" as invalid at its row',
    (hosts) => {
      openWith('192.168.1.0/24', [
        ['LAN', '10'],
        ['', ''],
        ['Wi-Fi', hosts],
      ]);

      const error = row(3).getByText(texts.problems.invalidHostsNeeded);
      expect(hostsInput(3).getAttribute('aria-describedby')).toBe(error.id);
      expect([1, 2, 3].map((number) => hostsInput(number).getAttribute('aria-invalid'))).toEqual([
        'false',
        'false',
        'true',
      ]);
      expect(screen.queryByRole('table')).toBeNull();
    },
  );

  it('says how many addresses a plan that does not fit needs', () => {
    openWith('192.168.1.0/24', [
      ['A', '200'],
      ['B', '100'],
    ]);

    expect(screen.getByRole('status').textContent).toBe(
      'The plan does not fit: it needs 384 addresses, but the base network has 256 addresses.',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('asks for a network when all rows are blank', () => {
    openWith('192.168.1.0/24', [
      ['', ''],
      [' ', ''],
    ]);

    expect(screen.getByRole('status').textContent).toBe(texts.problems.noRequirements);
  });

  it('names an unnamed network after its row', () => {
    openWith('192.168.1.0/24', [
      ['LAN', '10'],
      ['', '100'],
    ]);

    expect(plannedNames()).toEqual(['Network 2', 'LAN']);
  });

  it('adds and removes rows', () => {
    openWith('192.168.1.0/24', [['A', '50']]);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();

    addRow();
    fillRow(2, ['B', '20']);
    addRow();
    fillRow(3, ['C', '10']);
    expect(plannedNames()).toEqual(['A', 'B', 'C']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove network 2' }));

    expect(plannedNames()).toEqual(['A', 'C']);
    expect(row(2).getByDisplayValue('C')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: texts.networks.add }));
    expect(new URLSearchParams(window.location.search).getAll('name')).toEqual(['A', 'C']);
  });

  it('writes the plan to the URL without adding history entries and reads it back', () => {
    window.history.replaceState(null, '', `${pagePath}?other=1`);
    const entries = window.history.length;
    render(<VlsmPlanner locale="en" />);

    fireEvent.change(baseInput(), { target: { value: '10.0.0.0/8' } });
    fillRow(1, ['Učebňa & lab, 1', '30']);
    addRow();

    expect(window.location.pathname).toBe(pagePath);
    expect(new URLSearchParams(window.location.search).get('other')).toBe('1');
    expect(window.history.length).toBe(entries);

    cleanup();
    render(<VlsmPlanner locale="en" />);

    expect(screen.getByDisplayValue('10.0.0.0/8')).toBe(baseInput());
    expect(plannedNames()).toEqual(['Učebňa & lab, 1']);
    expect(hostsInput(2)).toBeDefined();
  });

  it('localises the messages', () => {
    window.history.replaceState(null, '', `${pagePath}?base=10.0.0.0/30&name=A&hosts=3`);
    render(<VlsmPlanner locale="sk" />);

    expect(screen.getByRole('status').textContent).toBe(
      'Plán sa nezmestí: potrebuje 8 adries, ale základná sieť má 4 adresy.',
    );
  });
});

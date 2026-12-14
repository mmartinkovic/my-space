import { describe, expect, it } from 'vitest';
import { commonPorts, searchPorts } from './ports.ts';

const idsFor = (query: string): string[] => searchPorts(query).map(({ id }) => id);

describe('commonPorts', () => {
  it('has unique ids', () => {
    const ids = commonPorts.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is sorted by port, each port once', () => {
    const ports = commonPorts.map(({ port }) => port);
    expect(ports).toEqual([...new Set(ports)].sort((a, b) => a - b));
  });

  it.each(commonPorts)('$id has a valid port and distinct protocols', ({ port, protocols }) => {
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThanOrEqual(1);
    expect(port).toBeLessThanOrEqual(65_535);
    expect(protocols.length).toBeGreaterThanOrEqual(1);
    expect(new Set(protocols).size).toBe(protocols.length);
  });

  it('marks the ports whose common use differs from the IANA registry', () => {
    const marked = searchPorts('')
      .filter(({ ianaMismatch }) => ianaMismatch !== undefined)
      .map(({ port, ianaMismatch }) => [port, ianaMismatch]);
    expect(marked).toEqual([
      [1521, 'otherService'],
      [6443, 'otherService'],
      [8443, 'otherService'],
      [51820, 'unassigned'],
    ]);
  });
});

describe('searchPorts', () => {
  it.each([
    ['an exact port number', '443', ['https']],
    ['a port number, not a part of it', '80', ['http']],
    ['a service name', 'Telnet', ['telnet']],
    ['a part of service names', 'sql', ['msSql', 'mysql', 'postgresql']],
    ['a name in another case', 'wIrEgUaRd', ['wireguard']],
    ['surrounding whitespace', '  ssh\t', ['ssh']],
    ['a port number with whitespace', ' 22 ', ['ssh']],
    ['a digit in service names', 'pop3', ['pop3', 'pop3s']],
  ])('matches %s', (_, query, ids) => {
    expect(idsFor(query)).toEqual(ids);
  });

  it.each(['', '   '])('returns the whole catalogue for the empty query "%s"', (query) => {
    expect(searchPorts(query)).toEqual(commonPorts);
  });

  it.each(['gopher', '65536', '-22', 'ssh telnet'])('finds nothing for "%s"', (query) => {
    expect(searchPorts(query)).toEqual([]);
  });
});

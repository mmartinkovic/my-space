import { describe, expect, it } from 'vitest';
import { ipv4ReverseName, parseDnsName, toDnsQueryName } from './name.ts';

const label63 = 'a'.repeat(63);
const name253 = [label63, label63, label63, 'a'.repeat(61)].join('.');

describe('parseDnsName', () => {
  it.each([
    ['example.com', 'example.com'],
    ['  example.com\n', 'example.com'],
    ['example.com.', 'example.com'],
    ['Example.COM', 'Example.COM'],
    ['localhost', 'localhost'],
    ['_xmpp-client._tcp.example.com', '_xmpp-client._tcp.example.com'],
    ['xn--lt-kma1l.example', 'xn--lt-kma1l.example'],
    ['.', '.'],
    [`${label63}.com`, `${label63}.com`],
    [name253, name253],
    [`${name253}.`, name253],
  ])('accepts %j', (text, value) => {
    expect(parseDnsName(text)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['žltý.example', 'nonAscii'],
    ['пример.example', 'nonAscii'],
    ['exa mple.com', 'invalidCharacter'],
    ['https://example.com', 'invalidCharacter'],
    ['example.com&type=MX', 'invalidCharacter'],
    ['user@example.com', 'invalidCharacter'],
    ['2001:db8::1', 'invalidCharacter'],
    ['.example.com', 'invalidLabel'],
    ['example..com', 'invalidLabel'],
    ['example.com..', 'invalidLabel'],
    ['..', 'invalidLabel'],
    [`a${label63}.com`, 'invalidLabel'],
    [`a${name253}`, 'invalidLabel'],
    [`${name253}a`, 'tooLong'],
  ])('rejects %j as %s', (text, error) => {
    expect(parseDnsName(text)).toEqual({ ok: false, error });
  });
});

describe('ipv4ReverseName', () => {
  it.each([
    [0x01_02_03_04, '4.3.2.1.in-addr.arpa'],
    [0x08_08_08_08, '8.8.8.8.in-addr.arpa'],
    [0xc0_00_02_0a, '10.2.0.192.in-addr.arpa'],
    [0, '0.0.0.0.in-addr.arpa'],
    [0xff_ff_ff_ff, '255.255.255.255.in-addr.arpa'],
  ])('reverses %i', (address, name) => {
    expect(ipv4ReverseName(address)).toBe(name);
  });
});

describe('toDnsQueryName', () => {
  it.each([
    ['PTR', '192.0.2.10', '10.2.0.192.in-addr.arpa'],
    ['PTR', ' 192.0.2.10 ', '10.2.0.192.in-addr.arpa'],
    ['PTR', '10.2.0.192.in-addr.arpa', '10.2.0.192.in-addr.arpa'],
    ['A', '192.0.2.10', '192.0.2.10'],
  ] as const)('%s lookup of %j asks for %s', (type, name, value) => {
    expect(toDnsQueryName({ name, type })).toEqual({ ok: true, value });
  });

  it('checks the name', () => {
    expect(toDnsQueryName({ name: 'example..com', type: 'PTR' })).toEqual({
      ok: false,
      error: 'invalidLabel',
    });
  });
});

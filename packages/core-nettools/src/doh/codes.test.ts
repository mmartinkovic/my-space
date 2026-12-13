import { describe, expect, it } from 'vitest';
import { dnsRecordTypeCodes, dnsRecordTypeName, dnsRecordTypes, dnsStatusName } from './codes.ts';

describe('dnsRecordTypeName', () => {
  it.each(dnsRecordTypes)('names the code of %s', (type) => {
    expect(dnsRecordTypeName(dnsRecordTypeCodes[type])).toBe(type);
  });

  it('uses the generic form for a type outside the list', () => {
    expect(dnsRecordTypeName(39)).toBe('TYPE39');
  });
});

describe('dnsStatusName', () => {
  it.each([
    [0, 'NOERROR'],
    [1, 'FORMERR'],
    [2, 'SERVFAIL'],
    [3, 'NXDOMAIN'],
    [5, 'REFUSED'],
    [23, 'RCODE23'],
  ])('%i is %s', (code, name) => {
    expect(dnsStatusName(code)).toBe(name);
  });
});

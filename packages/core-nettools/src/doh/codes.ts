/** Record types the DNS lookup offers. */
export const dnsRecordTypes = [
  'A',
  'AAAA',
  'CNAME',
  'MX',
  'TXT',
  'NS',
  'SOA',
  'CAA',
  'PTR',
  'SRV',
] as const;

export type DnsRecordType = (typeof dnsRecordTypes)[number];

/** Numeric codes of the record types (IANA "DNS Parameters", Resource Record TYPEs). */
export const dnsRecordTypeCodes = {
  A: 1,
  AAAA: 28,
  CNAME: 5,
  MX: 15,
  TXT: 16,
  NS: 2,
  SOA: 6,
  CAA: 257,
  PTR: 12,
  SRV: 33,
} as const satisfies Record<DnsRecordType, number>;

const recordTypeByCode: ReadonlyMap<number, DnsRecordType> = new Map(
  dnsRecordTypes.map((type) => [dnsRecordTypeCodes[type], type]),
);

/**
 * Name of a numeric record type. An answer may hold other types than the requested one, so
 * a type outside `dnsRecordTypes` gets its RFC 3597 form (`TYPE39`).
 */
export const dnsRecordTypeName = (code: number): string =>
  recordTypeByCode.get(code) ?? `TYPE${String(code)}`;

/** IANA "DNS Parameters", RCODEs. */
const statusNames: ReadonlyMap<number, string> = new Map([
  [0, 'NOERROR'],
  [1, 'FORMERR'],
  [2, 'SERVFAIL'],
  [3, 'NXDOMAIN'],
  [4, 'NOTIMP'],
  [5, 'REFUSED'],
  [6, 'YXDOMAIN'],
  [7, 'YXRRSET'],
  [8, 'NXRRSET'],
  [9, 'NOTAUTH'],
  [10, 'NOTZONE'],
  [11, 'DSOTYPENI'],
]);

/** Name of a DNS response code (the `Status` field), `RCODE<n>` for a rare or unassigned one. */
export const dnsStatusName = (code: number): string =>
  statusNames.get(code) ?? `RCODE${String(code)}`;

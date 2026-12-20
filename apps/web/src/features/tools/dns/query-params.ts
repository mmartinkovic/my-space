import { dnsRecordTypes, type DnsRecordType } from '@projectu/core-nettools';

/** What the form asks: the name as typed, the record type and whether to compare both resolvers. */
export type DnsQuery = {
  readonly name: string;
  readonly type: DnsRecordType;
  readonly compare: boolean;
};

const nameParam = 'name';
const typeParam = 'type';
const compareParam = 'compare';
const defaultType: DnsRecordType = 'A';

/** The query kept in the URL; a missing or unknown record type falls back to `A`. */
export const readDnsQuery = (params: Pick<URLSearchParams, 'get'>): DnsQuery => {
  const type = params.get(typeParam);
  return {
    name: params.get(nameParam) ?? '',
    type: dnsRecordTypes.find((recordType) => recordType === type) ?? defaultType,
    compare: params.get(compareParam) === '1',
  };
};

/** Writes the query to the URL params and keeps the others. */
export const writeDnsQuery = (params: URLSearchParams, { name, type, compare }: DnsQuery): void => {
  if (name === '') {
    params.delete(nameParam);
  } else {
    params.set(nameParam, name);
  }
  params.set(typeParam, type);
  if (compare) {
    params.set(compareParam, '1');
  } else {
    params.delete(compareParam);
  }
};

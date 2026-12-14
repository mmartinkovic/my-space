export { osiLayers, tcpIpLayers } from './consts/layers.ts';
export type { OsiLayer, OsiLayerId, TcpIpLayer } from './consts/layers.ts';
export { commonPorts, searchPorts } from './consts/ports.ts';
export type { CommonPort, CommonPortId, PortProtocol } from './consts/ports.ts';
export {
  dnsRecordTypeCodes,
  dnsRecordTypeName,
  dnsRecordTypes,
  dnsStatusName,
} from './doh/codes.ts';
export type { DnsRecordType } from './doh/codes.ts';
export { dnsResolvers, lookupDns, lookupDnsOnResolver } from './doh/lookup.ts';
export type {
  DnsLookupError,
  DnsLookupOptions,
  DnsLookupResult,
  DnsResolver,
  DohFetch,
} from './doh/lookup.ts';
export { ipv4ReverseName, parseDnsName } from './doh/name.ts';
export type { DnsNameError, DnsNameResult } from './doh/name.ts';
export type { DohAnswer, DohResponse } from './doh/response.ts';
export { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from './encoding/bytes.ts';
export type { Base64Variant } from './encoding/bytes.ts';
export type { EncodingError, EncodingResult } from './encoding/result.ts';
export { decodeText, encodeText, textEncodings } from './encoding/text.ts';
export type { TextEncoding } from './encoding/text.ts';
export {
  formatIpv4Address,
  formatIpv4Binary,
  isIpv4Address,
  parseIpv4Address,
  parseIpv4Prefix,
  prefixToMask,
} from './ipv4/address.ts';
export type { Ipv4ParseError, Ipv4ParseResult } from './ipv4/address.ts';
export {
  classifyIpv4Address,
  describeIpv4Subnet,
  ipv4AddressClassOf,
  ipv4AddressTypes,
  parseIpv4Subnet,
} from './ipv4/subnet.ts';
export type {
  Ipv4AddressClass,
  Ipv4AddressType,
  Ipv4Subnet,
  Ipv4SubnetDetails,
} from './ipv4/subnet.ts';
export { planVlsm } from './vlsm/plan.ts';
export type { VlsmAllocation, VlsmError, VlsmRequirement, VlsmResult } from './vlsm/plan.ts';
export {
  formatIpv6Compressed,
  formatIpv6Full,
  ipv6PrefixToMask,
  ipv6ReverseName,
  parseIpv6Address,
  parseIpv6Prefix,
} from './ipv6/address.ts';
export type { Ipv6ParseError, Ipv6ParseResult } from './ipv6/address.ts';
export {
  classifyIpv6Address,
  describeIpv6Subnet,
  ipv6AddressTypes,
  parseIpv6Subnet,
} from './ipv6/subnet.ts';
export type { Ipv6AddressType, Ipv6Subnet, Ipv6SubnetDetails } from './ipv6/subnet.ts';

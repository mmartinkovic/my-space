export type PortProtocol = 'tcp' | 'udp';

type PortDefinition = {
  id: string;
  port: number;
  /** Transport protocols the service really uses; IANA often registers both. */
  protocols: readonly [PortProtocol, ...PortProtocol[]];
  service: string;
  /**
   * Set when the common use is not what IANA registers: the port belongs to another service
   * there, or to none.
   */
  ianaMismatch?: 'otherService' | 'unassigned';
};

/**
 * Common ports in ascending order, checked on 2026-12-14 against the IANA Service Name and
 * Transport Protocol Port Number Registry
 * (https://www.iana.org/assignments/service-names-port-numbers). Notes for the user are UI
 * texts keyed by `id`.
 */
export const commonPorts = [
  { id: 'ftpData', port: 20, protocols: ['tcp'], service: 'FTP data' },
  { id: 'ftp', port: 21, protocols: ['tcp'], service: 'FTP' },
  { id: 'ssh', port: 22, protocols: ['tcp'], service: 'SSH' },
  { id: 'telnet', port: 23, protocols: ['tcp'], service: 'Telnet' },
  { id: 'smtp', port: 25, protocols: ['tcp'], service: 'SMTP' },
  { id: 'tacacs', port: 49, protocols: ['tcp'], service: 'TACACS+' },
  { id: 'dns', port: 53, protocols: ['tcp', 'udp'], service: 'DNS' },
  { id: 'dhcpServer', port: 67, protocols: ['udp'], service: 'DHCP server' },
  { id: 'dhcpClient', port: 68, protocols: ['udp'], service: 'DHCP client' },
  { id: 'tftp', port: 69, protocols: ['udp'], service: 'TFTP' },
  { id: 'http', port: 80, protocols: ['tcp'], service: 'HTTP' },
  { id: 'kerberos', port: 88, protocols: ['tcp', 'udp'], service: 'Kerberos' },
  { id: 'pop3', port: 110, protocols: ['tcp'], service: 'POP3' },
  { id: 'rpcbind', port: 111, protocols: ['tcp', 'udp'], service: 'rpcbind (portmapper)' },
  { id: 'ntp', port: 123, protocols: ['udp'], service: 'NTP' },
  { id: 'msRpc', port: 135, protocols: ['tcp'], service: 'Microsoft RPC endpoint mapper' },
  { id: 'netbiosName', port: 137, protocols: ['udp'], service: 'NetBIOS name service' },
  { id: 'netbiosDatagram', port: 138, protocols: ['udp'], service: 'NetBIOS datagram service' },
  { id: 'netbiosSession', port: 139, protocols: ['tcp'], service: 'NetBIOS session service' },
  { id: 'imap', port: 143, protocols: ['tcp'], service: 'IMAP' },
  { id: 'snmp', port: 161, protocols: ['udp'], service: 'SNMP' },
  { id: 'snmpTrap', port: 162, protocols: ['udp'], service: 'SNMP trap' },
  { id: 'bgp', port: 179, protocols: ['tcp'], service: 'BGP' },
  { id: 'ldap', port: 389, protocols: ['tcp', 'udp'], service: 'LDAP' },
  { id: 'https', port: 443, protocols: ['tcp', 'udp'], service: 'HTTPS' },
  { id: 'smb', port: 445, protocols: ['tcp'], service: 'SMB' },
  { id: 'smtps', port: 465, protocols: ['tcp'], service: 'SMTPS (submission over TLS)' },
  { id: 'ike', port: 500, protocols: ['udp'], service: 'IKE (IPsec)' },
  { id: 'syslog', port: 514, protocols: ['udp'], service: 'Syslog' },
  { id: 'rip', port: 520, protocols: ['udp'], service: 'RIP' },
  { id: 'dhcpv6Client', port: 546, protocols: ['udp'], service: 'DHCPv6 client' },
  { id: 'dhcpv6Server', port: 547, protocols: ['udp'], service: 'DHCPv6 server' },
  { id: 'smtpSubmission', port: 587, protocols: ['tcp'], service: 'SMTP submission' },
  { id: 'ipp', port: 631, protocols: ['tcp'], service: 'IPP (printing)' },
  { id: 'ldaps', port: 636, protocols: ['tcp'], service: 'LDAPS' },
  { id: 'dnsOverTls', port: 853, protocols: ['tcp', 'udp'], service: 'DNS over TLS / QUIC' },
  { id: 'rsync', port: 873, protocols: ['tcp'], service: 'rsync' },
  { id: 'imaps', port: 993, protocols: ['tcp'], service: 'IMAPS' },
  { id: 'pop3s', port: 995, protocols: ['tcp'], service: 'POP3S' },
  { id: 'openvpn', port: 1194, protocols: ['tcp', 'udp'], service: 'OpenVPN' },
  { id: 'msSql', port: 1433, protocols: ['tcp'], service: 'Microsoft SQL Server' },
  {
    id: 'oracle',
    port: 1521,
    protocols: ['tcp'],
    service: 'Oracle Database',
    ianaMismatch: 'otherService',
  },
  { id: 'l2tp', port: 1701, protocols: ['udp'], service: 'L2TP' },
  { id: 'pptp', port: 1723, protocols: ['tcp'], service: 'PPTP' },
  { id: 'radius', port: 1812, protocols: ['udp'], service: 'RADIUS authentication' },
  { id: 'radiusAccounting', port: 1813, protocols: ['udp'], service: 'RADIUS accounting' },
  { id: 'mqtt', port: 1883, protocols: ['tcp'], service: 'MQTT' },
  { id: 'nfs', port: 2049, protocols: ['tcp', 'udp'], service: 'NFS' },
  { id: 'mysql', port: 3306, protocols: ['tcp'], service: 'MySQL / MariaDB' },
  { id: 'rdp', port: 3389, protocols: ['tcp', 'udp'], service: 'RDP (Remote Desktop)' },
  { id: 'stun', port: 3478, protocols: ['tcp', 'udp'], service: 'STUN / TURN' },
  { id: 'ipsecNatT', port: 4500, protocols: ['udp'], service: 'IPsec NAT traversal' },
  { id: 'vxlan', port: 4789, protocols: ['udp'], service: 'VXLAN' },
  { id: 'sip', port: 5060, protocols: ['tcp', 'udp'], service: 'SIP' },
  { id: 'sips', port: 5061, protocols: ['tcp'], service: 'SIP over TLS' },
  { id: 'mdns', port: 5353, protocols: ['udp'], service: 'mDNS' },
  { id: 'postgresql', port: 5432, protocols: ['tcp'], service: 'PostgreSQL' },
  { id: 'vnc', port: 5900, protocols: ['tcp'], service: 'VNC' },
  { id: 'redis', port: 6379, protocols: ['tcp'], service: 'Redis' },
  {
    id: 'kubernetesApi',
    port: 6443,
    protocols: ['tcp'],
    service: 'Kubernetes API server',
    ianaMismatch: 'otherService',
  },
  { id: 'httpAlternate', port: 8080, protocols: ['tcp'], service: 'HTTP alternate' },
  {
    id: 'httpsAlternate',
    port: 8443,
    protocols: ['tcp'],
    service: 'HTTPS alternate',
    ianaMismatch: 'otherService',
  },
  { id: 'mongodb', port: 27017, protocols: ['tcp'], service: 'MongoDB' },
  {
    id: 'wireguard',
    port: 51820,
    protocols: ['udp'],
    service: 'WireGuard',
    ianaMismatch: 'unassigned',
  },
] as const satisfies readonly PortDefinition[];

export type CommonPortId = (typeof commonPorts)[number]['id'];

export type CommonPort = PortDefinition & { id: CommonPortId };

/**
 * Entries whose port number equals the query or whose service name contains it, regardless of
 * case. An empty query returns the whole catalogue.
 */
export const searchPorts = (query: string): readonly CommonPort[] => {
  const needle = query.trim().toLowerCase();
  return commonPorts.filter(
    ({ port, service }) => String(port) === needle || service.toLowerCase().includes(needle),
  );
};

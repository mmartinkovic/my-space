/** Layers of the TCP/IP model (RFC 1122), top to bottom. */
export const tcpIpLayers = ['application', 'transport', 'internet', 'link'] as const;

export type TcpIpLayer = (typeof tcpIpLayers)[number];

type OsiLayerDefinition = {
  id: string;
  number: number;
  tcpIpLayer: TcpIpLayer;
  /** Protocols and standards usually placed on the layer. */
  examples: readonly [string, ...string[]];
};

/** Layers of the OSI model, top to bottom, with the TCP/IP layer that covers each. */
export const osiLayers = [
  {
    id: 'application',
    number: 7,
    tcpIpLayer: 'application',
    examples: ['HTTP', 'DNS', 'SMTP', 'SSH', 'DHCP'],
  },
  {
    id: 'presentation',
    number: 6,
    tcpIpLayer: 'application',
    examples: ['TLS', 'MIME', 'XDR'],
  },
  { id: 'session', number: 5, tcpIpLayer: 'application', examples: ['NetBIOS', 'RPC'] },
  { id: 'transport', number: 4, tcpIpLayer: 'transport', examples: ['TCP', 'UDP', 'SCTP'] },
  {
    id: 'network',
    number: 3,
    tcpIpLayer: 'internet',
    examples: ['IPv4', 'IPv6', 'ICMP', 'IPsec', 'OSPF'],
  },
  {
    id: 'dataLink',
    number: 2,
    tcpIpLayer: 'link',
    examples: ['Ethernet', 'Wi-Fi (802.11)', 'VLAN (802.1Q)', 'PPP', 'ARP'],
  },
  { id: 'physical', number: 1, tcpIpLayer: 'link', examples: ['1000BASE-T', 'DSL', 'RS-232'] },
] as const satisfies readonly OsiLayerDefinition[];

export type OsiLayerId = (typeof osiLayers)[number]['id'];

export type OsiLayer = OsiLayerDefinition & { id: OsiLayerId };

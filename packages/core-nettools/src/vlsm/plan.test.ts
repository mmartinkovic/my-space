import { describe, expect, it } from 'vitest';
import { parseIpv4Address } from '../ipv4/address.ts';
import { parseIpv4Subnet } from '../ipv4/subnet.ts';
import type { Ipv4Subnet } from '../ipv4/subnet.ts';
import { planVlsm } from './plan.ts';
import type { VlsmAllocation, VlsmRequirement, VlsmResult } from './plan.ts';

const subnetOf = (text: string): Ipv4Subnet => {
  const parsed = parseIpv4Subnet(text);
  if (!parsed.ok) {
    throw new Error(`Test input did not parse: ${text} (${parsed.error})`);
  }
  return parsed.value;
};

const addressOf = (text: string): number => {
  const parsed = parseIpv4Address(text);
  if (!parsed.ok) {
    throw new Error(`Test address did not parse: ${text} (${parsed.error})`);
  }
  return parsed.value;
};

const needs = (...hosts: number[]): VlsmRequirement[] =>
  hosts.map((hostsNeeded, index) => ({ name: `net${String(index)}`, hostsNeeded }));

const plan = (base: string, requirements: VlsmRequirement[]): VlsmResult =>
  planVlsm({ base: subnetOf(base), requirements });

const allocate = (base: string, requirements: VlsmRequirement[]): VlsmAllocation[] => {
  const result = plan(base, requirements);
  if (!result.ok) {
    throw new Error(`Plan failed: ${result.error.code}`);
  }
  return result.value;
};

const cidrOf = ({ subnet }: VlsmAllocation): string => `${subnet.network}/${String(subnet.prefix)}`;

describe('planVlsm', () => {
  it('solves the Cisco "IP Addressing and Subnetting" VLSM example', () => {
    const allocations = allocate('204.15.5.0/24', [
      { name: 'netA', hostsNeeded: 14 },
      { name: 'netB', hostsNeeded: 28 },
      { name: 'netC', hostsNeeded: 2 },
      { name: 'netD', hostsNeeded: 7 },
      { name: 'netE', hostsNeeded: 28 },
    ]);

    expect(allocations.map((allocation) => [allocation.name, cidrOf(allocation)])).toEqual([
      ['netB', '204.15.5.0/27'],
      ['netE', '204.15.5.32/27'],
      ['netA', '204.15.5.64/28'],
      ['netD', '204.15.5.80/28'],
      ['netC', '204.15.5.96/30'],
    ]);
  });

  it('reports size, range, broadcast and waste of each subnet', () => {
    const [lan, link] = allocate('192.168.1.0/24', [
      { name: 'Link', hostsNeeded: 2 },
      { name: 'LAN', hostsNeeded: 100 },
    ]);

    expect(lan).toMatchObject({
      name: 'LAN',
      hostsNeeded: 100,
      wastedHosts: 26,
      subnet: {
        network: '192.168.1.0',
        prefix: 25,
        firstHost: '192.168.1.1',
        lastHost: '192.168.1.126',
        broadcast: '192.168.1.127',
        addressCount: 128,
        hostCount: 126,
      },
    });
    expect(link).toMatchObject({
      name: 'Link',
      hostsNeeded: 2,
      wastedHosts: 0,
      subnet: {
        network: '192.168.1.128',
        prefix: 30,
        firstHost: '192.168.1.129',
        lastHost: '192.168.1.130',
        broadcast: '192.168.1.131',
        addressCount: 4,
      },
    });
  });

  it.each([
    [1, 30],
    [2, 30],
    [3, 29],
    [6, 29],
    [7, 28],
    [14, 28],
    [15, 27],
    [126, 25],
    [127, 24],
    [254, 24],
    [255, 23],
    [65_534, 16],
    [65_535, 15],
  ])('gives %i hosts a /%i', (hostsNeeded, prefix) => {
    expect(allocate('10.0.0.0/8', needs(hostsNeeded))[0]?.subnet.prefix).toBe(prefix);
  });

  it.each([
    ['192.168.1.0/24', [254]],
    ['192.168.1.0/24', [126, 126]],
    ['192.168.1.0/24', [2, 2, 6, 14, 30, 62, 126]],
    ['10.0.0.4/30', [2]],
    ['0.0.0.0/0', [4_294_967_294]],
    ['0.0.0.0/0', [2_147_483_646, 2_147_483_646]],
  ])('fills %s exactly with %j', (base, hosts) => {
    const allocations = allocate(base, needs(...hosts));

    expect(allocations).toHaveLength(hosts.length);
    expect(allocations.every(({ wastedHosts }) => wastedHosts === 0)).toBe(true);
  });

  it.each([
    ['one subnet too many', '192.168.1.0/24', [126, 62, 30, 14, 6, 2, 2, 1], 260, 256],
    ['one host too many', '192.168.1.0/24', [255], 512, 256],
    ['hosts fit but their blocks do not', '192.168.1.0/24', [100, 65, 10], 272, 256],
    ['base /31', '10.0.0.0/31', [2], 4, 2],
    ['base /32', '10.0.0.0/32', [1], 4, 1],
    ['more than all of IPv4', '0.0.0.0/0', [4_294_967_295], 8_589_934_592, 4_294_967_296],
  ])('reports overflow: %s', (_description, base, hosts, requiredAddresses, availableAddresses) => {
    expect(plan(base, needs(...hosts))).toEqual({
      ok: false,
      error: { code: 'doesNotFit', requiredAddresses, availableAddresses },
    });
  });

  it('rejects an empty list', () => {
    expect(plan('10.0.0.0/8', [])).toEqual({ ok: false, error: { code: 'noRequirements' } });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %d needed hosts and names the row',
    (hostsNeeded) => {
      expect(plan('10.0.0.0/8', needs(10, hostsNeeded))).toEqual({
        ok: false,
        error: { code: 'invalidHostsNeeded', index: 1 },
      });
    },
  );

  it('ignores host bits set in the base address', () => {
    expect(allocate('192.168.1.77/24', needs(10)).map(cidrOf)).toEqual(['192.168.1.0/28']);
  });

  it('keeps the input order of equal requirements and does not reorder the input', () => {
    const requirements: VlsmRequirement[] = [
      { name: 'small', hostsNeeded: 5 },
      { name: 'first', hostsNeeded: 20 },
      { name: 'second', hostsNeeded: 20 },
    ];

    const names = allocate('10.0.0.0/24', requirements).map(({ name }) => name);

    expect(names).toEqual(['first', 'second', 'small']);
    expect(requirements.map(({ name }) => name)).toEqual(['small', 'first', 'second']);
  });

  it.each([
    ['10.1.0.0/16', [500, 3, 1000, 60, 2, 2, 129, 12]],
    ['172.16.32.0/20', [1, 1, 1, 700, 255, 31, 30]],
    ['255.255.255.0/24', [60, 60, 60, 60]],
  ])('allocates aligned, adjacent subnets inside %s for %j', (baseText, hosts) => {
    const allocations = allocate(baseText, needs(...hosts));

    let expectedNetwork = subnetOf(baseText).address;
    for (const { subnet, hostsNeeded } of allocations) {
      const network = addressOf(subnet.network);
      expect(network).toBe(expectedNetwork);
      expect(network % subnet.addressCount).toBe(0);
      expect(subnet.hostCount).toBeGreaterThanOrEqual(hostsNeeded);
      expectedNetwork += subnet.addressCount;
    }
  });

  it.each([
    { address: -1, prefix: 24 },
    { address: 0, prefix: 33 },
  ])('throws for an out-of-range base %j', (base) => {
    expect(() => planVlsm({ base, requirements: needs(1) })).toThrow(RangeError);
  });
});

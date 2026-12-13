import { prefixToMask } from '../ipv4/address.ts';
import { describeIpv4Subnet } from '../ipv4/subnet.ts';
import type { Ipv4Subnet, Ipv4SubnetDetails } from '../ipv4/subnet.ts';

export type VlsmRequirement = { name: string; hostsNeeded: number };

export type VlsmAllocation = {
  name: string;
  hostsNeeded: number;
  subnet: Ipv4SubnetDetails;
  /** Usable addresses of the subnet left over after `hostsNeeded`. */
  wastedHosts: number;
};

/** Why a plan is impossible; the UI maps each code to a localised message. */
export type VlsmError =
  | { code: 'noRequirements' }
  /** `index` is the position of the rejected requirement in the input list. */
  | { code: 'invalidHostsNeeded'; index: number }
  | { code: 'doesNotFit'; requiredAddresses: number; availableAddresses: number };

export type VlsmResult = { ok: true; value: VlsmAllocation[] } | { ok: false; error: VlsmError };

/** The planner never goes below /30: every subnet keeps a network and a broadcast address. */
const smallestBlockPrefix = 30;
const reservedAddresses = 2;

type Block = { prefix: number; size: number };

/** The smallest block for the hosts; its prefix is negative when not even IPv4 as a whole fits. */
const blockFor = (hostsNeeded: number): Block => {
  let prefix = smallestBlockPrefix;
  let size = 4;
  while (size - reservedAddresses < hostsNeeded) {
    prefix -= 1;
    size *= 2;
  }
  return { prefix, size };
};

const isValidHostsNeeded = (hostsNeeded: number): boolean =>
  Number.isSafeInteger(hostsNeeded) && hostsNeeded >= 1;

/**
 * Splits the base network into one subnet per requirement, largest first (requirements of the
 * same size keep their input order), and returns them in address order. Host bits set in the
 * base address are ignored.
 *
 * @throws RangeError when the base address is not an unsigned 32-bit integer or its prefix is
 * not an integer from 0 to 32.
 */
export const planVlsm = ({
  base,
  requirements,
}: {
  base: Ipv4Subnet;
  requirements: readonly VlsmRequirement[];
}): VlsmResult => {
  const { addressCount: availableAddresses } = describeIpv4Subnet(base);
  if (requirements.length === 0) {
    return { ok: false, error: { code: 'noRequirements' } };
  }
  const invalidIndex = requirements.findIndex(
    ({ hostsNeeded }) => !isValidHostsNeeded(hostsNeeded),
  );
  if (invalidIndex !== -1) {
    return { ok: false, error: { code: 'invalidHostsNeeded', index: invalidIndex } };
  }

  const blocks = requirements
    .map(({ name, hostsNeeded }) => ({ name, hostsNeeded, ...blockFor(hostsNeeded) }))
    .sort((a, b) => b.hostsNeeded - a.hostsNeeded);
  const requiredAddresses = blocks.reduce((total, { size }) => total + size, 0);
  if (requiredAddresses > availableAddresses) {
    return { ok: false, error: { code: 'doesNotFit', requiredAddresses, availableAddresses } };
  }

  // Block sizes are powers of two in descending order, so each block starts aligned right after
  // the previous one and the plan has no gaps.
  let nextAddress = (base.address & prefixToMask(base.prefix)) >>> 0;
  const allocations = blocks.map(({ name, hostsNeeded, prefix, size }): VlsmAllocation => {
    const subnet = describeIpv4Subnet({ address: nextAddress, prefix });
    nextAddress += size;
    return { name, hostsNeeded, subnet, wastedHosts: subnet.hostCount - hostsNeeded };
  });
  return { ok: true, value: allocations };
};

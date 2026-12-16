/** One network of the plan, both fields as typed. */
export type NetworkInput = { readonly name: string; readonly hosts: string };

export type PlanInput = { readonly base: string; readonly networks: readonly NetworkInput[] };

const baseParam = 'base';
const nameParam = 'name';
const hostsParam = 'hosts';

export const emptyNetwork: NetworkInput = { name: '', hosts: '' };

/** A row nobody has filled in yet; it takes no part in the plan. */
export const isBlankNetwork = ({ name, hosts }: NetworkInput): boolean =>
  name.trim() === '' && hosts.trim() === '';

/** The number of a "needed hosts" field, `NaN` (which the planner rejects) for anything else. */
export const parseHostsNeeded = (text: string): number => {
  const digits = text.trim();
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
};

/**
 * Reads the plan from the URL params. A network is one `name` and one `hosts` param, paired by
 * their order. When their counts differ the pairs are unknown, so no network is taken over.
 * There is always at least one row to type in.
 */
export const readPlanInput = (params: Pick<URLSearchParams, 'get' | 'getAll'>): PlanInput => {
  const names = params.getAll(nameParam);
  const hosts = params.getAll(hostsParam);
  const networks =
    names.length === hosts.length
      ? names.map((name, index) => ({ name, hosts: hosts[index] ?? '' }))
      : [];
  return {
    base: params.get(baseParam) ?? '',
    networks: networks.length === 0 ? [emptyNetwork] : networks,
  };
};

const isOnlyTheStartingRow = ([first, ...others]: readonly NetworkInput[]): boolean =>
  first !== undefined && others.length === 0 && first.name === '' && first.hosts === '';

/** Writes the plan into the URL params in place; params of others are kept. */
export const writePlanInput = (params: URLSearchParams, { base, networks }: PlanInput): void => {
  for (const param of [baseParam, nameParam, hostsParam]) {
    params.delete(param);
  }
  if (base !== '') {
    params.set(baseParam, base);
  }
  if (isOnlyTheStartingRow(networks)) return;
  for (const { name, hosts } of networks) {
    params.append(nameParam, name);
    params.append(hostsParam, hosts);
  }
};

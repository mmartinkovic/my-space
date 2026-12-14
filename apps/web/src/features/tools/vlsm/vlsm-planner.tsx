'use client';

import { getDictionary } from '@projectu/core-i18n';
import { parseIpv4Subnet, planVlsm, type VlsmResult } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { secondaryButtonClassName } from '../../auth/guarded-change.tsx';
import { TextField } from '../../auth/text-field.tsx';
import { AllocationTable } from './allocation-table.tsx';
import { NetworkRow } from './network-row.tsx';
import {
  emptyNetwork,
  isBlankNetwork,
  parseHostsNeeded,
  readPlanInput,
  writePlanInput,
  type NetworkInput,
} from './plan-input.ts';

/** `id` keeps a row's fields in place when a row above it is removed. */
type Row = { readonly id: number; readonly network: NetworkInput };

type FormState = { readonly base: string; readonly rows: readonly Row[] };

const initialState = (params: Pick<URLSearchParams, 'get' | 'getAll'>): FormState => {
  const { base, networks } = readPlanInput(params);
  return { base, rows: networks.map((network, id) => ({ id, network })) };
};

/**
 * Keeps the plan in the URL, so that the page can be bookmarked and reloaded. The native History
 * API (which Next.js keeps in sync with its router) replaces the address without a server request.
 */
const storeInUrl = ({ base, rows }: FormState): void => {
  const url = new URL(window.location.href);
  writePlanInput(url.searchParams, { base, networks: rows.map(({ network }) => network) });
  window.history.replaceState(null, '', url);
};

/** A requirement remembers its row, because blank rows are left out of the plan. */
type RowRequirement = { rowId: number; name: string; hostsNeeded: number };

type PlanStatusProps = { readonly locale: Locale; readonly plan: VlsmResult | null };

/** What stands in the way of the plan as a whole; a problem of one row is shown at that row. */
const PlanStatus = ({ locale, plan }: PlanStatusProps) => {
  const { problems } = getDictionary(locale).tools.vlsm;
  const error = plan === null || plan.ok ? null : plan.error;
  return (
    <div role="status">
      {error?.code === 'noRequirements' && <p className="text-muted">{problems.noRequirements}</p>}
      {error?.code === 'doesNotFit' && (
        <p className="text-accent">
          {problems.doesNotFit({
            required: error.requiredAddresses,
            available: error.availableAddresses,
          })}
        </p>
      )}
    </div>
  );
};

type VlsmPlannerProps = { readonly locale: Locale };

/** VLSM planner (features/network-tools.md), planned again while typing. */
export const VlsmPlanner = ({ locale }: VlsmPlannerProps) => {
  const searchParams = useSearchParams();
  const [form, setForm] = useState(() => initialState(searchParams));
  const addButton = useRef<HTMLButtonElement>(null);
  const { subnet: subnetTexts, vlsm: texts } = getDictionary(locale).tools;
  const { base, rows } = form;

  const subnet = parseIpv4Subnet(base);
  const requirements = rows.flatMap(({ id, network }, index): RowRequirement[] =>
    isBlankNetwork(network)
      ? []
      : [
          {
            rowId: id,
            name: network.name.trim() || texts.networks.rowTitle({ number: index + 1 }),
            hostsNeeded: parseHostsNeeded(network.hosts),
          },
        ],
  );
  const plan = subnet.ok ? planVlsm({ base: subnet.value, requirements }) : null;
  const invalidRowId =
    plan !== null && !plan.ok && plan.error.code === 'invalidHostsNeeded'
      ? requirements[plan.error.index]?.rowId
      : undefined;

  const update = (next: FormState): void => {
    setForm(next);
    storeInUrl(next);
  };
  const addRow = (): void => {
    const id = Math.max(...rows.map((row) => row.id)) + 1;
    update({ base, rows: [...rows, { id, network: emptyNetwork }] });
  };
  const changeRow = (id: number, network: NetworkInput): void => {
    update({ base, rows: rows.map((row) => (row.id === id ? { id, network } : row)) });
  };
  const removeRow = (id: number): void => {
    update({ base, rows: rows.filter((row) => row.id !== id) });
    // The pressed button is gone; without this the keyboard focus would jump to the page start.
    addButton.current?.focus();
  };

  return (
    <>
      <TextField
        label={texts.baseLabel}
        hint={texts.baseHint}
        value={base}
        error={subnet.ok || subnet.error === 'empty' ? null : subnetTexts.errors[subnet.error]}
        verbatim
        onChange={(value) => {
          update({ base: value, rows });
        }}
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{texts.networks.title}</h2>
        <ul className="flex flex-col gap-6">
          {rows.map(({ id, network }, index) => (
            <li key={id}>
              <NetworkRow
                locale={locale}
                number={index + 1}
                network={network}
                hostsError={id === invalidRowId ? texts.problems.invalidHostsNeeded : null}
                onRemove={
                  rows.length === 1
                    ? null
                    : () => {
                        removeRow(id);
                      }
                }
                onChange={(changed) => {
                  changeRow(id, changed);
                }}
              />
            </li>
          ))}
        </ul>
        <button
          ref={addButton}
          type="button"
          onClick={addRow}
          className={`${secondaryButtonClassName} self-start`}
        >
          {texts.networks.add}
        </button>
        <PlanStatus locale={locale} plan={plan} />
      </section>
      {plan?.ok === true && <AllocationTable locale={locale} allocations={plan.value} />}
    </>
  );
};

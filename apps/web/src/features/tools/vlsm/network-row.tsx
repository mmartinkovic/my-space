import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';
import { secondaryButtonClassName } from '../../auth/guarded-change.tsx';
import type { NetworkInput } from './plan-input.ts';

const inputClassName = 'min-h-11 w-full rounded-md border border-border bg-surface px-3 text-text';

type NetworkRowProps = {
  readonly locale: Locale;
  /** Position in the list, counted from 1. */
  readonly number: number;
  readonly network: NetworkInput;
  readonly hostsError: string | null;
  /** `null` when the row cannot be removed, because it is the only one. */
  readonly onRemove: (() => void) | null;
  readonly onChange: (network: NetworkInput) => void;
};

/** One network of the plan: its name and the number of hosts it needs. */
export const NetworkRow = ({
  locale,
  number,
  network,
  hostsError,
  onRemove,
  onChange,
}: NetworkRowProps) => {
  const id = useId();
  const titleId = `${id}-title`;
  const nameId = `${id}-name`;
  const hostsId = `${id}-hosts`;
  const errorId = `${id}-error`;
  const texts = getDictionary(locale).tools.vlsm.networks;
  return (
    <div role="group" aria-labelledby={titleId} className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-4">
        <h3 id={titleId} className="font-semibold">
          {texts.rowTitle({ number })}
        </h3>
        {onRemove !== null && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={texts.removeLabel({ number })}
            className={secondaryButtonClassName}
          >
            {texts.remove}
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-muted">
            {texts.name}
          </label>
          <input
            id={nameId}
            value={network.name}
            onChange={(event) => {
              onChange({ ...network, name: event.target.value });
            }}
            autoComplete="off"
            className={inputClassName}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={hostsId} className="text-muted">
            {texts.hosts}
          </label>
          <input
            id={hostsId}
            value={network.hosts}
            onChange={(event) => {
              onChange({ ...network, hosts: event.target.value });
            }}
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={hostsError !== null}
            aria-describedby={hostsError === null ? undefined : errorId}
            className={`${inputClassName} tabular-nums`}
          />
        </div>
      </div>
      {hostsError !== null && (
        <p id={errorId} className="text-sm text-accent">
          {hostsError}
        </p>
      )}
    </div>
  );
};

import { formatNumber, getDictionary } from '@projectu/core-i18n';
import type { VlsmAllocation } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';

const cellClassName = 'py-2 pr-4 text-left font-normal last:pr-0';
const numberCellClassName = 'py-2 pr-4 text-right font-normal tabular-nums last:pr-0';

type AllocationTableProps = {
  readonly locale: Locale;
  readonly allocations: readonly VlsmAllocation[];
};

/** The finished plan in address order. Only the table scrolls sideways, never the page. */
export const AllocationTable = ({ locale, allocations }: AllocationTableProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.vlsm.results;
  const count = (value: number): string => formatNumber({ value, locale });
  return (
    <section className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.title}
      </h2>
      {/* Focusable, so that the table can also be scrolled with the keyboard. */}
      <div role="region" aria-labelledby={headingId} tabIndex={0} className="overflow-x-auto">
        <table className="w-full whitespace-nowrap">
          <thead>
            <tr className="text-muted">
              <th scope="col" className={cellClassName}>
                {texts.name}
              </th>
              <th scope="col" className={numberCellClassName}>
                {texts.hostsNeeded}
              </th>
              <th scope="col" className={numberCellClassName}>
                {texts.size}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.network}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.range}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.broadcast}
              </th>
              <th scope="col" className={numberCellClassName}>
                {texts.waste}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-y border-border">
            {allocations.map(({ name, hostsNeeded, wastedHosts, subnet }) => (
              <tr key={subnet.network}>
                <th scope="row" className={`${cellClassName} max-w-48 truncate`}>
                  {name}
                </th>
                <td className={numberCellClassName}>{count(hostsNeeded)}</td>
                <td className={numberCellClassName}>{count(subnet.addressCount)}</td>
                <td className={`${cellClassName} tabular-nums`}>
                  {`${subnet.network}/${String(subnet.prefix)}`}
                </td>
                <td className={`${cellClassName} tabular-nums`}>
                  {`${subnet.firstHost} – ${subnet.lastHost}`}
                </td>
                <td className={`${cellClassName} tabular-nums`}>{subnet.broadcast}</td>
                <td className={numberCellClassName}>{count(wastedHosts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

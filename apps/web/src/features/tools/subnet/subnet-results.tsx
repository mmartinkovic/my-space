import { formatNumber, getDictionary } from '@projectu/core-i18n';
import type { Ipv4SubnetDetails } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';
import { BinaryView } from './binary-view.tsx';

type SubnetResultsProps = { readonly locale: Locale; readonly details: Ipv4SubnetDetails };

/** Everything the calculator knows about a valid subnet: the values and the binary view. */
export const SubnetResults = ({ locale, details }: SubnetResultsProps) => {
  const headingId = useId();
  const { results: labels, addressClasses, addressTypes } = getDictionary(locale).tools.subnet;
  const rows: readonly (readonly [label: string, value: string])[] = [
    [labels.network, `${details.network}/${String(details.prefix)}`],
    [labels.broadcast, details.broadcast ?? labels.noBroadcast],
    [labels.firstHost, details.firstHost],
    [labels.lastHost, details.lastHost],
    [labels.hostCount, formatNumber({ value: details.hostCount, locale })],
    [labels.addressCount, formatNumber({ value: details.addressCount, locale })],
    [labels.mask, details.mask],
    [labels.wildcard, details.wildcard],
    [labels.addressClass, addressClasses[details.addressClass]],
    [labels.addressType, addressTypes[details.addressType]],
  ];

  return (
    <>
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          {labels.title}
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="tabular-nums wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <BinaryView locale={locale} details={details} />
    </>
  );
};

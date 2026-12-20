'use client';

import { formatNumber, getDictionary } from '@projectu/core-i18n';
import {
  describeIpv6Subnet,
  parseIpv6Subnet,
  type Ipv6ParseError,
  type Ipv6SubnetDetails,
} from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { TextField } from '../../auth/text-field.tsx';

const subnetParam = 'subnet';

/**
 * Keeps the input in the URL, so that the page can be bookmarked and reloaded. The native History
 * API (which Next.js keeps in sync with its router) replaces the address without a server request.
 */
const storeInUrl = (text: string): void => {
  const url = new URL(window.location.href);
  if (text === '') {
    url.searchParams.delete(subnetParam);
  } else {
    url.searchParams.set(subnetParam, text);
  }
  window.history.replaceState(null, '', url);
};

/** Message of a rejected input; an empty field is not a mistake, its hint says what to enter. */
const errorMessage = (error: Ipv6ParseError, locale: Locale): string | null =>
  error === 'empty' ? null : getDictionary(locale).tools.ipv6.errors[error];

type Ipv6ResultsProps = { readonly locale: Locale; readonly details: Ipv6SubnetDetails };

/** Everything the calculator knows about a valid address and prefix. */
const Ipv6Results = ({ locale, details }: Ipv6ResultsProps) => {
  const headingId = useId();
  const { results: labels, addressTypes } = getDictionary(locale).tools.ipv6;
  const rows: readonly (readonly [label: string, value: string])[] = [
    [labels.compressed, `${details.addressCompressed}/${String(details.prefix)}`],
    [labels.full, `${details.addressFull}/${String(details.prefix)}`],
    [labels.network, details.networkPrefix],
    [labels.firstAddress, details.firstAddress],
    [labels.lastAddress, details.lastAddress],
    [labels.subnet64Count, formatNumber({ value: details.subnet64Count, locale })],
    [labels.addressType, addressTypes[details.addressType]],
  ];

  return (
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
  );
};

type Ipv6CalculatorProps = { readonly locale: Locale };

/** IPv6 calculator (features/network-tools.md), recalculated while typing. */
export const Ipv6Calculator = ({ locale }: Ipv6CalculatorProps) => {
  const searchParams = useSearchParams();
  const [text, setText] = useState(() => searchParams.get(subnetParam) ?? '');
  const texts = getDictionary(locale).tools.ipv6;
  const subnet = parseIpv6Subnet(text);

  return (
    <>
      <TextField
        label={texts.inputLabel}
        hint={texts.inputHint}
        value={text}
        error={subnet.ok ? null : errorMessage(subnet.error, locale)}
        verbatim
        onChange={(value) => {
          setText(value);
          storeInUrl(value);
        }}
      />
      {subnet.ok && <Ipv6Results locale={locale} details={describeIpv6Subnet(subnet.value)} />}
    </>
  );
};

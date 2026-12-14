'use client';

import { getDictionary } from '@projectu/core-i18n';
import { describeIpv4Subnet, parseIpv4Subnet, type Ipv4ParseError } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { TextField } from '../../auth/text-field.tsx';
import { SubnetResults } from './subnet-results.tsx';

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
const errorMessage = (error: Ipv4ParseError, locale: Locale): string | null =>
  error === 'empty' ? null : getDictionary(locale).tools.subnet.errors[error];

type SubnetCalculatorProps = { readonly locale: Locale };

/** IPv4 subnet calculator (features/network-tools.md), recalculated while typing. */
export const SubnetCalculator = ({ locale }: SubnetCalculatorProps) => {
  const searchParams = useSearchParams();
  const [text, setText] = useState(() => searchParams.get(subnetParam) ?? '');
  const texts = getDictionary(locale).tools.subnet;
  const subnet = parseIpv4Subnet(text);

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
      {subnet.ok && <SubnetResults locale={locale} details={describeIpv4Subnet(subnet.value)} />}
    </>
  );
};

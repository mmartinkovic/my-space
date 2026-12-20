'use client';

import { getDictionary } from '@projectu/core-i18n';
import { searchPorts } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { TextField } from '../../auth/text-field.tsx';
import { LayerReference } from './layer-reference.tsx';
import { PortTable } from './port-table.tsx';

const searchParam = 'search';

/**
 * Keeps the search in the URL, so that the page can be bookmarked and reloaded. The native History
 * API (which Next.js keeps in sync with its router) replaces the address without a server request.
 */
const storeInUrl = (text: string): void => {
  const url = new URL(window.location.href);
  if (text === '') {
    url.searchParams.delete(searchParam);
  } else {
    url.searchParams.set(searchParam, text);
  }
  window.history.replaceState(null, '', url);
};

type PortsCheatSheetProps = { readonly locale: Locale };

/** Ports & protocols cheat sheet (features/network-tools.md), filtered while typing. */
export const PortsCheatSheet = ({ locale }: PortsCheatSheetProps) => {
  const searchParams = useSearchParams();
  const [text, setText] = useState(() => searchParams.get(searchParam) ?? '');
  const texts = getDictionary(locale).tools.ports;
  const ports = searchPorts(text);

  return (
    <>
      <TextField
        label={texts.searchLabel}
        hint={texts.searchHint}
        value={text}
        error={null}
        verbatim
        onChange={(value) => {
          setText(value);
          storeInUrl(value);
        }}
      />
      {ports.length === 0 ? (
        <p role="status">{texts.noMatch({ query: text.trim() })}</p>
      ) : (
        <PortTable locale={locale} ports={ports} />
      )}
      <LayerReference locale={locale} />
    </>
  );
};

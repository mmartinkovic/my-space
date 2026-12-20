'use client';

import { getDictionary } from '@projectu/core-i18n';
import { dnsRecordTypes, type DnsLookupResult, type DnsNameError } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useId, useState, type SyntheticEvent } from 'react';
import { primaryButtonClassName } from '../../auth/guarded-change.tsx';
import { TextField } from '../../auth/text-field.tsx';
import { readDnsQuery, writeDnsQuery, type DnsQuery } from './query-params.ts';
import { ResolverResult, type ResolverOutcome } from './resolver-result.tsx';
import { runDnsQuery } from './run-query.ts';

type Lookup =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'nameRejected'; readonly reason: DnsNameError }
  | {
      readonly status: 'done';
      readonly compare: boolean;
      readonly outcomes: readonly ResolverOutcome[];
    };

/** A rejected name is the same for every resolver, so one rejection rejects the whole lookup. */
const toLookup = (results: readonly DnsLookupResult[], compare: boolean): Lookup => {
  const outcomes: ResolverOutcome[] = [];
  for (const result of results) {
    if (result.ok) {
      outcomes.push(result);
    } else if (result.error.kind === 'invalid-name') {
      return { status: 'nameRejected', reason: result.error.reason };
    } else {
      outcomes.push({ ok: false, error: result.error });
    }
  }
  return { status: 'done', compare, outcomes };
};

/**
 * Keeps the query in the URL, so that the page can be bookmarked and reloaded. The native History
 * API (which Next.js keeps in sync with its router) replaces the address without a server request.
 */
const storeInUrl = (query: DnsQuery): void => {
  const url = new URL(window.location.href);
  writeDnsQuery(url.searchParams, query);
  window.history.replaceState(null, '', url);
};

const resolverOf = (outcome: ResolverOutcome) =>
  outcome.ok ? outcome.resolver : outcome.error.resolver;

type DnsLookupProps = { readonly locale: Locale };

/** DNS lookup over DoH from the browser (features/network-tools.md). */
export const DnsLookup = ({ locale }: DnsLookupProps) => {
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(() => readDnsQuery(searchParams));
  const [lookup, setLookup] = useState<Lookup>({ status: 'idle' });
  const typeId = useId();
  const texts = getDictionary(locale).tools.dns;

  const submit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    storeInUrl(query);
    setLookup({ status: 'pending' });
    setLookup(toLookup(await runDnsQuery(query), query.compare));
  };

  return (
    <>
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <TextField
          label={texts.nameLabel}
          hint={texts.nameHint}
          value={query.name}
          error={lookup.status === 'nameRejected' ? texts.errors[lookup.reason] : null}
          verbatim
          onChange={(name) => {
            setQuery({ ...query, name });
            if (lookup.status === 'nameRejected') setLookup({ status: 'idle' });
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={typeId} className="font-semibold">
            {texts.typeLabel}
          </label>
          <select
            id={typeId}
            value={query.type}
            onChange={(event) => {
              const type = dnsRecordTypes.find((recordType) => recordType === event.target.value);
              if (type !== undefined) setQuery({ ...query, type });
            }}
            className="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
          >
            {dnsRecordTypes.map((recordType) => (
              <option key={recordType} value={recordType}>
                {recordType}
              </option>
            ))}
          </select>
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={query.compare}
            onChange={(event) => {
              setQuery({ ...query, compare: event.target.checked });
            }}
            className="size-5 accent-accent"
          />
          {texts.compare}
        </label>
        <button
          type="submit"
          disabled={lookup.status === 'pending'}
          className={`${primaryButtonClassName} self-start`}
        >
          {lookup.status === 'pending' ? texts.pending : texts.submit}
        </button>
      </form>
      {lookup.status === 'done' && (
        <div className={lookup.compare ? 'grid gap-8 md:grid-cols-2' : 'flex flex-col'}>
          {lookup.outcomes.map((outcome) => {
            const resolver = resolverOf(outcome);
            return (
              <ResolverResult
                key={resolver}
                locale={locale}
                title={lookup.compare ? texts.resolvers[resolver] : texts.result.title}
                result={outcome}
                fallback={!lookup.compare && resolver !== 'cloudflare'}
              />
            );
          })}
        </div>
      )}
    </>
  );
};

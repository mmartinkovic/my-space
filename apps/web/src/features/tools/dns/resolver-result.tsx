import { getDictionary } from '@projectu/core-i18n';
import {
  dnsRecordTypeName,
  dnsStatusName,
  type DnsLookupError,
  type DnsLookupResult,
  type DohResponse,
} from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';

const cellClassName = 'py-2 pr-4 text-left align-top font-normal whitespace-nowrap last:pr-0';

/** Why a resolver gave no answer; a rejected name never reaches one and is shown at the field. */
type ResolverFailure = Exclude<DnsLookupError, { kind: 'invalid-name' }>;

/** A lookup that went to a resolver. */
export type ResolverOutcome =
  Extract<DnsLookupResult, { ok: true }> | { readonly ok: false; readonly error: ResolverFailure };

const failureMessage = (failure: ResolverFailure, locale: Locale): string => {
  const { failures, resolvers } = getDictionary(locale).tools.dns;
  const resolver = resolvers[failure.resolver];
  switch (failure.kind) {
    case 'network':
      return failures.network({ resolver });
    case 'http':
      return failures.http({ resolver, status: failure.status });
    case 'invalid-response':
      return failures.invalidResponse({ resolver });
  }
};

type AnswersProps = { readonly locale: Locale; readonly response: DohResponse };

const Answers = ({ locale, response }: AnswersProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.dns.result;
  const answers = response.Answer ?? [];
  return (
    <div className="flex flex-col gap-2">
      <h4 id={headingId} className="font-semibold">
        {texts.answers}
      </h4>
      {answers.length === 0 ? (
        <p className="text-muted">{texts.noAnswers}</p>
      ) : (
        // Focusable, so that the table can also be scrolled with the keyboard.
        <div role="region" aria-labelledby={headingId} tabIndex={0} className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-muted">
                <th scope="col" className={cellClassName}>
                  {texts.name}
                </th>
                <th scope="col" className={cellClassName}>
                  {texts.type}
                </th>
                <th scope="col" className={`${cellClassName} text-right`}>
                  {texts.ttl}
                </th>
                <th scope="col" className={cellClassName}>
                  {texts.data}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-y border-border">
              {answers.map(({ name, type, TTL, data }, index) => (
                // Answers have no id and may repeat; the list is only ever replaced as a whole.
                <tr key={index}>
                  <td className={cellClassName}>{name}</td>
                  <td className={cellClassName}>{dnsRecordTypeName(type)}</td>
                  <td className={`${cellClassName} text-right tabular-nums`}>{String(TTL)}</td>
                  <td className={`${cellClassName} break-all whitespace-normal`}>{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

type ResolverResultProps = {
  readonly locale: Locale;
  readonly title: string;
  readonly result: ResolverOutcome;
  /** Google answered because Cloudflare was unreachable or failed. */
  readonly fallback: boolean;
};

/** What one resolver answered: status, DNSSEC flag and records, or why there is no answer. */
export const ResolverResult = ({ locale, title, result, fallback }: ResolverResultProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.dns;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
      <h3 id={headingId} className="text-lg font-semibold">
        {title}
      </h3>
      {result.ok ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">{texts.result.resolver}</dt>
            <dd>
              {fallback
                ? texts.result.fallbackResolver({ resolver: texts.resolvers[result.resolver] })
                : texts.resolvers[result.resolver]}
            </dd>
            <dt className="text-muted">{texts.result.status}</dt>
            <dd>{dnsStatusName(result.response.Status)}</dd>
            <dt className="text-muted">{texts.result.dnssec}</dt>
            <dd>{result.response.AD ? texts.result.validated : texts.result.notValidated}</dd>
          </dl>
          <Answers locale={locale} response={result.response} />
        </>
      ) : (
        <p className="text-accent">{failureMessage(result.error, locale)}</p>
      )}
    </section>
  );
};

'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import type { Locale, RequestHeader, WhoamiResponse } from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { unwrap } from '../../../lib/unwrap.ts';
import { loadErrorMessage } from '../../auth/auth-error.ts';
import { secondaryButtonClassName } from '../../auth/guarded-change.tsx';
import { whoamiSource, type WhoamiSource } from './whoami.ts';

export const whoamiQueryKey = ['tools', 'whoami'] as const;

const cellClassName = 'py-2 pr-4 text-left align-top last:pr-0';

type AddressProps = { readonly locale: Locale; readonly whoami: WhoamiResponse };

const Address = ({ locale, whoami: { ip, ipVersion } }: AddressProps) => {
  const texts = getDictionary(locale).tools.whoami;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="text-muted">{texts.address}</dt>
      <dd className="font-mono wrap-anywhere">{ip}</dd>
      <dt className="text-muted">{texts.version}</dt>
      <dd>{texts.ipVersions[ipVersion]}</dd>
    </dl>
  );
};

type HeadersProps = { readonly locale: Locale; readonly headers: readonly RequestHeader[] };

/** The request headers in the order the server sorted them; long values wrap. */
const Headers = ({ locale, headers }: HeadersProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.whoami.headers;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {headers.length === 0 ? (
        <p className="text-muted">{texts.empty}</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr className="text-muted">
              <th scope="col" className={`${cellClassName} w-2/5 font-normal`}>
                {texts.name}
              </th>
              <th scope="col" className={`${cellClassName} font-normal`}>
                {texts.value}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-y border-border">
            {headers.map(({ name, value }) => (
              <tr key={name}>
                <th scope="row" className={`${cellClassName} font-mono font-normal wrap-anywhere`}>
                  {name}
                </th>
                <td className={`${cellClassName} font-mono wrap-anywhere`}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
};

type WhoamiViewProps = {
  readonly locale: Locale;
  /** Whoami API call; tests pass a fake, the page uses the browser's. */
  readonly source?: WhoamiSource;
};

/**
 * The "My IP & request headers" tool: the client address and the request headers as the server
 * received them (features/network-tools.md). Read-only.
 */
export const WhoamiView = ({ locale, source = whoamiSource }: WhoamiViewProps) => {
  const texts = getDictionary(locale).tools.whoami;
  const whoami = useQuery({
    queryKey: whoamiQueryKey,
    queryFn: () => unwrap(source.load()),
  });

  switch (whoami.status) {
    case 'pending':
      return (
        <p role="status" className="text-muted">
          {texts.loading}
        </p>
      );
    case 'error':
      return (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(whoami.error, locale)}
          </p>
          <button
            type="button"
            onClick={() => void whoami.refetch()}
            disabled={whoami.isFetching}
            className={secondaryButtonClassName}
          >
            {whoami.isFetching ? texts.loading : texts.retry}
          </button>
        </div>
      );
    case 'success':
      return (
        <>
          <Address locale={locale} whoami={whoami.data} />
          <Headers locale={locale} headers={whoami.data.headers} />
        </>
      );
    default:
      return assertNever(whoami);
  }
};

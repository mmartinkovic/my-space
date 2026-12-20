import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';
import type { HashDigest } from './compute-hashes.ts';

type HashResultsProps = {
  readonly locale: Locale;
  readonly digests: readonly HashDigest[];
  /** The digests still belong to the previous input. */
  readonly isOutdated: boolean;
};

/** Every digest in hex and Base64; long values wrap. */
export const HashResults = ({ locale, digests, isOutdated }: HashResultsProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.hashes.results;
  return (
    <section
      aria-labelledby={headingId}
      aria-busy={isOutdated}
      className="flex flex-col gap-4 aria-busy:opacity-60"
    >
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.title}
      </h2>
      {digests.map(({ algorithm, hex, base64 }) => (
        <div key={algorithm} className="flex flex-col gap-1">
          <h3 className="font-semibold">{algorithm}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">{texts.hex}</dt>
            <dd className="font-mono wrap-anywhere">{hex}</dd>
            <dt className="text-muted">{texts.base64}</dt>
            <dd className="font-mono wrap-anywhere">{base64}</dd>
          </dl>
        </div>
      ))}
    </section>
  );
};

import { getDictionary } from '@projectu/core-i18n';
import type { Ipv4SubnetDetails } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';

const addressBits = 32;

/** Network bits are bold and underlined, so they differ from the host bits by more than colour. */
const networkStyle = 'font-bold underline decoration-2 underline-offset-4';
const hostStyle = 'text-muted';

type BitsProps = { readonly binary: string; readonly hostBitsStart: number };

const Bits = ({ binary, hostBitsStart }: BitsProps) => (
  <code className="font-mono text-sm wrap-anywhere">
    {hostBitsStart > 0 && <span className={networkStyle}>{binary.slice(0, hostBitsStart)}</span>}
    {hostBitsStart < binary.length && (
      <span className={hostStyle}>{binary.slice(hostBitsStart)}</span>
    )}
  </code>
);

type BinaryViewProps = { readonly locale: Locale; readonly details: Ipv4SubnetDetails };

/** Address and mask in binary, split at the prefix length, with a legend in the same styles. */
export const BinaryView = ({ locale, details }: BinaryViewProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.subnet.binary;
  const { prefix, hostBitsStart } = details;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.title}
      </h2>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className={networkStyle}>{texts.networkBits({ count: prefix })}</span>
        <span className={hostStyle}>{texts.hostBits({ count: addressBits - prefix })}</span>
      </p>
      <dl className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <dt className="text-muted">{texts.address}</dt>
          <dd>
            <Bits binary={details.addressBinary} hostBitsStart={hostBitsStart} />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-muted">{texts.mask}</dt>
          <dd>
            <Bits binary={details.maskBinary} hostBitsStart={hostBitsStart} />
          </dd>
        </div>
      </dl>
    </section>
  );
};

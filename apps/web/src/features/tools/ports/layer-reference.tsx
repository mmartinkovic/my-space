import { getDictionary } from '@projectu/core-i18n';
import { osiLayers } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';

const cellClassName = 'py-2 pr-4 text-left align-top font-normal last:pr-0';

/** How many OSI rows the TCP/IP layer of a row spans; 0 when the row above already shows it. */
const tcpIpRowSpan = (index: number): number => {
  const layer = osiLayers[index]?.tcpIpLayer;
  if (osiLayers[index - 1]?.tcpIpLayer === layer) return 0;
  const rest = osiLayers.slice(index);
  const end = rest.findIndex(({ tcpIpLayer }) => tcpIpLayer !== layer);
  return end === -1 ? rest.length : end;
};

type LayerReferenceProps = { readonly locale: Locale };

/** The OSI layers from 7 to 1 beside the TCP/IP layers that cover them, with example protocols. */
export const LayerReference = ({ locale }: LayerReferenceProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.ports.layers;
  return (
    <section className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.title}
      </h2>
      {/* Focusable, so that the table can also be scrolled with the keyboard. */}
      <div role="region" aria-labelledby={headingId} tabIndex={0} className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="text-muted">
              <th scope="col" className={cellClassName}>
                {texts.osi}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.tcpIp}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.examples}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-y border-border">
            {osiLayers.map(({ id, number, tcpIpLayer, examples }, index) => {
              const rowSpan = tcpIpRowSpan(index);
              return (
                <tr key={id}>
                  <th scope="row" className={`${cellClassName} whitespace-nowrap font-semibold`}>
                    {`${String(number)} ${texts.osiNames[id]}`}
                  </th>
                  {rowSpan > 0 && (
                    <td
                      rowSpan={rowSpan}
                      className={`${cellClassName} border-x border-border pl-4`}
                    >
                      {texts.tcpIpNames[tcpIpLayer]}
                    </td>
                  )}
                  <td className={cellClassName}>{examples.join(', ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

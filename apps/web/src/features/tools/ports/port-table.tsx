import { getDictionary } from '@projectu/core-i18n';
import type { CommonPort, CommonPortId } from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';

const cellClassName = 'py-2 pr-4 text-left align-top font-normal last:pr-0';

type PortTableProps = {
  readonly locale: Locale;
  readonly ports: readonly CommonPort[];
};

/** The matching catalogue entries. Only the table scrolls sideways, never the page. */
export const PortTable = ({ locale, ports }: PortTableProps) => {
  const headingId = useId();
  const texts = getDictionary(locale).tools.ports;
  // Typed by the catalogue ids, so a port without a note fails the typecheck.
  const notes: Readonly<Record<CommonPortId, string>> = texts.notes;
  return (
    <section className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold">
        {texts.table.title}
      </h2>
      {/* Focusable, so that the table can also be scrolled with the keyboard. */}
      <div role="region" aria-labelledby={headingId} tabIndex={0} className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="text-muted">
              <th scope="col" className={`${cellClassName} text-right`}>
                {texts.table.port}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.table.protocols}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.table.service}
              </th>
              <th scope="col" className={cellClassName}>
                {texts.table.note}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border border-y border-border">
            {ports.map(({ id, port, protocols, service, ianaMismatch }) => (
              <tr key={id}>
                <th
                  scope="row"
                  className={`${cellClassName} text-right font-semibold tabular-nums`}
                >
                  {String(port)}
                </th>
                <td className={`${cellClassName} whitespace-nowrap`}>
                  {protocols.map((protocol) => texts.protocolNames[protocol]).join(', ')}
                </td>
                <td className={`${cellClassName} min-w-32`}>{service}</td>
                <td className={`${cellClassName} min-w-48`}>
                  {notes[id]}
                  {ianaMismatch !== undefined && (
                    <span className="block text-sm text-muted">
                      {texts.ianaMismatch[ianaMismatch]}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

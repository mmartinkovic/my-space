'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useId, useState } from 'react';
import { appName } from '../../lib/app-name.ts';

type RecoveryCodesProps = {
  readonly locale: Locale;
  /** The batch in display form, exactly as the API returned it. */
  readonly codes: readonly string[];
  /** Runs once the owner confirms the codes are saved. */
  readonly onDone: () => void;
};

type CopyState = 'idle' | 'copied' | 'copyFailed';

export const recoveryCodesFileName = 'my-space-recovery-codes.txt';

const downloadHref = (content: string): string =>
  `data:text/plain;charset=utf-8,${encodeURIComponent(content)}`;

/**
 * A batch of recovery codes, shown once (setup and regeneration): copy to the clipboard, download
 * as `.txt`, and a confirmation that they are saved before `onDone` can run.
 */
export const RecoveryCodes = ({ locale, codes, onDone }: RecoveryCodesProps) => {
  const texts = getDictionary(locale).auth.recoveryCodes;
  const [copy, setCopy] = useState<CopyState>('idle');
  const [saved, setSaved] = useState(false);
  const titleId = useId();
  const fileContent = `${appName} – ${texts.fileHeading}\n\n${codes.join('\n')}\n`;

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopy('copied');
    } catch {
      // Not silent: the owner sees that copying failed (permission denied, or no clipboard
      // outside a secure context) and is pointed to the download instead.
      setCopy('copyFailed');
    }
  };

  return (
    <section className="flex flex-col gap-4" aria-labelledby={titleId}>
      <h2 id={titleId} className="text-lg font-title">
        {texts.title}
      </h2>
      <p className="text-muted">{texts.intro}</p>
      <ol className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border bg-surface p-4 font-mono text-sm tabular-nums">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void copyCodes()}
          className="min-h-11 flex-1 rounded-md border border-border bg-surface px-4 font-semibold"
        >
          {texts.copy}
        </button>
        <a
          href={downloadHref(fileContent)}
          download={recoveryCodesFileName}
          className="flex min-h-11 flex-1 items-center justify-center rounded-md border border-border bg-surface px-4 font-semibold"
        >
          {texts.download}
        </a>
      </div>
      <p
        role="status"
        className={copy === 'copyFailed' ? 'text-sm text-accent' : 'text-sm text-muted'}
      >
        {copy === 'idle' ? '' : texts[copy]}
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => {
            setSaved(event.target.checked);
          }}
          className="size-5 accent-accent"
        />
        {texts.confirm}
      </label>
      <button
        type="button"
        onClick={onDone}
        disabled={!saved}
        className="min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60"
      >
        {texts.continue}
      </button>
    </section>
  );
};

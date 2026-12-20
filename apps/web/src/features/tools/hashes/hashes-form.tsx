'use client';

import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CodeArea } from '../encoders/code-area.tsx';
import { hashFile, hashText, type HashError, type HashResult } from './compute-hashes.ts';
import { FileField } from './file-field.tsx';
import { HashResults } from './hash-results.tsx';

const sourceParam = 'source';

const hashSources = ['text', 'file'] as const;

type HashSource = (typeof hashSources)[number];

const parseSource = (value: string | null): HashSource =>
  hashSources.find((source) => source === value) ?? 'text';

/**
 * Keeps only the chosen source in the URL: the entered text may be a password, and URLs end up in
 * the browser history. The native History API (which Next.js keeps in sync with its router)
 * replaces the address without a server request.
 */
const storeInUrl = (source: HashSource): void => {
  const url = new URL(window.location.href);
  url.searchParams.set(sourceParam, source);
  window.history.replaceState(null, '', url);
};

type HashInput = {
  readonly source: HashSource;
  readonly text: string;
  readonly file: File | null;
};

/** A result and the input it was computed from. */
type Outcome = { readonly input: HashInput; readonly result: HashResult };

/** `null` while no file is chosen. */
const startHashing = ({ source, text, file }: HashInput): Promise<HashResult> | null => {
  if (source === 'text') return hashText(text);
  return file === null ? null : hashFile(file);
};

/** The last finished result; one that arrives after the input changed again is dropped. */
const useHashOutcome = (input: HashInput): Outcome | null => {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void startHashing(input)?.then((result) => {
      if (isCurrent) setOutcome({ input, result });
    });
    return () => {
      isCurrent = false;
    };
  }, [input]);
  return outcome;
};

type HashesFormProps = { readonly locale: Locale };

/** SHA digests of a text or a local file, computed in the browser (features/network-tools.md). */
export const HashesForm = ({ locale }: HashesFormProps) => {
  const searchParams = useSearchParams();
  const [input, setInput] = useState<HashInput>(() => ({
    source: parseSource(searchParams.get(sourceParam)),
    text: '',
    file: null,
  }));
  const outcome = useHashOutcome(input);
  const texts = getDictionary(locale).tools.hashes;

  const isOutdated = outcome?.input !== input;
  // While typing, the previous digests stay until the new ones are ready, so the page does not
  // jump. Those of a file are never shown for another file, which may take seconds to read.
  const isShown = !isOutdated || (input.source === 'text' && outcome?.input.source === 'text');
  const result = isShown ? outcome.result : undefined;
  const isFilePending = input.source === 'file' && input.file !== null && isOutdated;
  const errorOf = (error: HashError): string | null =>
    result?.ok === false && result.error === error ? texts.errors[error] : null;

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{texts.sourceLabel}</legend>
        <div className="flex flex-wrap gap-x-6">
          {hashSources.map((source) => (
            <label key={source} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name={sourceParam}
                value={source}
                checked={input.source === source}
                onChange={() => {
                  setInput({ ...input, source, file: null });
                  storeInUrl(source);
                }}
              />
              {texts.sources[source]}
            </label>
          ))}
        </div>
      </fieldset>
      {input.source === 'text' ? (
        <CodeArea
          label={texts.textLabel}
          hint={texts.textHint}
          value={input.text}
          error={errorOf('loneSurrogate')}
          onChange={(text) => {
            setInput({ ...input, text });
          }}
        />
      ) : (
        <FileField
          label={texts.fileLabel}
          hint={texts.fileHint}
          error={errorOf('fileFailed')}
          onChange={(file) => {
            setInput({ ...input, file });
          }}
        />
      )}
      {isFilePending && (
        <p role="status" className="text-muted">
          {texts.pending}
        </p>
      )}
      {result?.ok === true && (
        <HashResults locale={locale} digests={result.digests} isOutdated={isOutdated} />
      )}
    </>
  );
};

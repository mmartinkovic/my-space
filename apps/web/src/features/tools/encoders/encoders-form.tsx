'use client';

import { getDictionary } from '@projectu/core-i18n';
import {
  decodeText,
  encodeText,
  textEncodings,
  type EncodingError,
  type TextEncoding,
} from '@projectu/core-nettools';
import type { Locale } from '@projectu/core-schemas';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CodeArea } from './code-area.tsx';

const encodingParam = 'encoding';

const defaultEncoding: TextEncoding = 'base64';

const parseEncoding = (value: string | null): TextEncoding =>
  textEncodings.find((encoding) => encoding === value) ?? defaultEncoding;

/**
 * Keeps only the chosen encoding in the URL: the entered text may be a token or a password, and
 * URLs end up in the browser history. The native History API (which Next.js keeps in sync with
 * its router) replaces the address without a server request.
 */
const storeInUrl = (encoding: TextEncoding): void => {
  const url = new URL(window.location.href);
  url.searchParams.set(encodingParam, encoding);
  window.history.replaceState(null, '', url);
};

/** The field whose content could not be converted; the other field keeps its last value. */
type FieldError = { readonly field: 'plain' | 'encoded'; readonly code: EncodingError };

type EncoderState = {
  readonly encoding: TextEncoding;
  readonly plain: string;
  readonly encoded: string;
  readonly error: FieldError | null;
};

/** State after the plain text changed, or after it is encoded again with another encoding. */
const withPlain = (state: EncoderState, plain: string): EncoderState => {
  const encoded = encodeText(plain, state.encoding);
  return encoded.ok
    ? { ...state, plain, encoded: encoded.value, error: null }
    : { ...state, plain, error: { field: 'plain', code: encoded.error } };
};

const withEncoded = (state: EncoderState, encoded: string): EncoderState => {
  const plain = decodeText(encoded, state.encoding);
  return plain.ok
    ? { ...state, encoded, plain: plain.value, error: null }
    : { ...state, encoded, error: { field: 'encoded', code: plain.error } };
};

type EncodersFormProps = { readonly locale: Locale };

/** Encoders (features/network-tools.md): text and its encoded form, converted while typing. */
export const EncodersForm = ({ locale }: EncodersFormProps) => {
  const searchParams = useSearchParams();
  const [state, setState] = useState<EncoderState>(() => ({
    encoding: parseEncoding(searchParams.get(encodingParam)),
    plain: '',
    encoded: '',
    error: null,
  }));
  const texts = getDictionary(locale).tools.encoders;
  const errorOf = (field: FieldError['field']): string | null =>
    state.error?.field === field ? texts.errors[state.error.code] : null;

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{texts.encodingLabel}</legend>
        <div className="flex flex-wrap gap-x-6">
          {textEncodings.map((encoding) => (
            <label key={encoding} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name={encodingParam}
                value={encoding}
                checked={state.encoding === encoding}
                onChange={() => {
                  setState(withPlain({ ...state, encoding }, state.plain));
                  storeInUrl(encoding);
                }}
              />
              {texts.encodings[encoding]}
            </label>
          ))}
        </div>
      </fieldset>
      <CodeArea
        label={texts.plainLabel}
        hint={texts.plainHint}
        value={state.plain}
        error={errorOf('plain')}
        onChange={(value) => {
          setState(withPlain(state, value));
        }}
      />
      <CodeArea
        label={texts.encodedLabel}
        hint={texts.encodedHint}
        value={state.encoded}
        error={errorOf('encoded')}
        onChange={(value) => {
          setState(withEncoded(state, value));
        }}
      />
    </>
  );
};

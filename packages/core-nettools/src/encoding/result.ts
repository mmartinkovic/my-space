/** Why an input could not be converted; the UI maps each code to a localised message. */
export type EncodingError =
  | 'invalidCharacter'
  | 'invalidLength'
  | 'invalidPadding'
  | 'malformedPercent'
  | 'invalidUtf8'
  | 'loneSurrogate';

export type EncodingResult<Value> =
  { ok: true; value: Value } | { ok: false; error: EncodingError };

export const ok = <Value>(value: Value): EncodingResult<Value> => ({ ok: true, value });
export const fail = <Value>(error: EncodingError): EncodingResult<Value> => ({ ok: false, error });

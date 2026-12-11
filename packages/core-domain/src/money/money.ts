declare const centsBrand: unique symbol;

/** An amount of money in integer euro cents (features/budget.md "Rules"). */
export type Cents = number & { readonly [centsBrand]: 'Cents' };

export const isCents = (value: number): value is Cents => Number.isSafeInteger(value);

/** @throws RangeError when `value` is not a safe integer. */
export const toCents = (value: number): Cents => {
  if (!isCents(value)) {
    throw new RangeError(`Cents must be a safe integer: ${String(value)}`);
  }
  return value;
};

export type AmountParseError =
  'empty' | 'invalid-format' | 'too-many-decimals' | 'not-positive' | 'too-large';

export type AmountParseResult =
  | { readonly ok: true; readonly cents: Cents }
  | { readonly ok: false; readonly error: AmountParseError };

/**
 * Whole euros: plain digits, or groups of three separated by a space, a no-break space
 * (U+00A0, how `Intl` formats `sk`) or a narrow no-break space (U+202F).
 */
const wholePattern = /^(?:\d+|\d{1,3}(?:[ \u00A0\u202F]\d{3})+)$/;
const fractionPattern = /^\d+$/;

/**
 * Parses an amount typed by the owner (quick add, Telegram) into positive cents by string
 * handling only, never through floats. Accepts `4`, `4.5`, `4,50`, `0,01`, `1 234,56`: one
 * decimal separator (comma or dot) followed by one or two digits; surrounding whitespace is
 * ignored. Signs, currency symbols and thousands separators other than spaces are rejected,
 * so `1.234,56` is invalid rather than guessed.
 */
export const parseAmount = (input: string): AmountParseResult => {
  const text = input.trim();
  if (text === '') {
    return { ok: false, error: 'empty' };
  }
  const separatorIndex = text.search(/[.,]/);
  const whole = separatorIndex === -1 ? text : text.slice(0, separatorIndex);
  const fraction = separatorIndex === -1 ? '' : text.slice(separatorIndex + 1);
  const hasSeparator = separatorIndex !== -1;
  if (!wholePattern.test(whole) || (hasSeparator && !fractionPattern.test(fraction))) {
    return { ok: false, error: 'invalid-format' };
  }
  if (fraction.length > 2) {
    return { ok: false, error: 'too-many-decimals' };
  }
  const euros = Number(whole.replace(/\D/g, ''));
  const cents = euros * 100 + Number(fraction.padEnd(2, '0'));
  if (!isCents(cents)) {
    return { ok: false, error: 'too-large' };
  }
  if (cents === 0) {
    return { ok: false, error: 'not-positive' };
  }
  return { ok: true, cents };
};

/**
 * Cents as a plain decimal number with exactly two decimals and no grouping, e.g. `1234,56`:
 * the value to prefill an amount field with (it round-trips through `parseAmount`) or to write
 * into a CSV file. Display formatting with the currency is `formatEuro` in `core-i18n`.
 */
export const formatAmount = ({
  cents,
  decimalSeparator,
}: {
  cents: Cents;
  decimalSeparator: ',' | '.';
}): string => {
  const sign = cents < 0 ? '-' : '';
  const digits = String(Math.abs(cents)).padStart(3, '0');
  return `${sign}${digits.slice(0, -2)}${decimalSeparator}${digits.slice(-2)}`;
};

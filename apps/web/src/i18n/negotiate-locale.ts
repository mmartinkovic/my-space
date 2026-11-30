import { defaultLocale } from '@projectu/core-i18n';
import { localeSchema, type Locale } from '@projectu/core-schemas';

type Preference = { readonly tag: string; readonly quality: number };

const qualityPattern = /^q=(0(\.\d{0,3})?|1(\.0{0,3})?)$/i;

/** A malformed weight counts as 0, so the entry is ignored rather than guessed. */
const parseQuality = (params: readonly string[]): number => {
  const weight = params.find((param) => param.toLowerCase().startsWith('q='));
  if (weight === undefined) {
    return 1;
  }
  return qualityPattern.test(weight) ? Number(weight.slice(2)) : 0;
};

const parsePreference = (entry: string): Preference => {
  const [tag = '', ...params] = entry.split(';').map((part) => part.trim());
  return { tag, quality: parseQuality(params) };
};

/** `sk-SK` → `sk`; `*` and unsupported languages give `undefined`. */
const toLocale = (tag: string): Locale | undefined => {
  const language = tag.split('-')[0]?.toLowerCase();
  const parsed = localeSchema.safeParse(language);
  return parsed.success ? parsed.data : undefined;
};

/**
 * Picks the UI locale from an `Accept-Language` header (RFC 9110 §12.5.4): the supported
 * language with the highest weight wins, ties keep the header order, regions are ignored.
 * Without a usable entry the default locale (`sk`) applies (ADR 0008).
 */
export const negotiateLocale = (acceptLanguage: string | null): Locale => {
  if (acceptLanguage === null) {
    return defaultLocale;
  }
  const preferences = acceptLanguage
    .split(',')
    .map(parsePreference)
    .filter((preference) => preference.quality > 0)
    .toSorted((a, b) => b.quality - a.quality);
  for (const { tag } of preferences) {
    const locale = toLocale(tag);
    if (locale !== undefined) {
      return locale;
    }
  }
  return defaultLocale;
};

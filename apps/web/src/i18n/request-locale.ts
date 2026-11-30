import type { Locale } from '@projectu/core-schemas';
import { headers } from 'next/headers';
import { negotiateLocale } from './negotiate-locale.ts';

/**
 * Locale of the current request, for server components. Only `Accept-Language` decides until
 * a settings endpoint exposes the saved locale (PLAN.md P0-07a2, assumption).
 */
export const getRequestLocale = async (): Promise<Locale> => {
  const requestHeaders = await headers();
  return negotiateLocale(requestHeaders.get('accept-language'));
};

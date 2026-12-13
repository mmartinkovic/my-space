import type { Locale } from '@projectu/core-schemas';
import type { Database } from '../../db/client.ts';
import { appSettings } from '../../db/schema/index.ts';

/** Reads the owner's language (`app_settings.locale`), in which notifications are rendered. */
export type LocaleReader = () => Promise<Locale>;

export const createLocaleReader =
  (db: Database): LocaleReader =>
  async () => {
    const [settings] = await db.select({ locale: appSettings.locale }).from(appSettings);
    if (settings === undefined) {
      throw new Error('app_settings has no row');
    }
    return settings.locale;
  };

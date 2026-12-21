import type { Database, Transaction } from '../../db/client.ts';
import { appSettings } from '../../db/schema/index.ts';

/** Reads the owner's IANA time zone (`app_settings.timezone`), which defines local days. */
export const readTimezone = async (db: Database | Transaction): Promise<string> => {
  const [settings] = await db.select({ timezone: appSettings.timezone }).from(appSettings);
  if (settings === undefined) {
    throw new Error('app_settings has no row');
  }
  return settings.timezone;
};

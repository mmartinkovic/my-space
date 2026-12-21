import { addLocalDays, localDateOf, toUtcInstant } from '../time/zone.ts';

/** How many calendar days after today `/deadlines` covers (features/telegram-bot.md "Commands"). */
const DEADLINE_LIST_DAYS = 14;

/**
 * End of the period `/deadlines` lists: a deadline due before this instant belongs to it. The
 * period ends with a whole calendar day of the zone, so the hour of asking does not matter.
 */
export const telegramDeadlinesEnd = ({ now, zone }: { now: Date; zone: string }): Date =>
  toUtcInstant({
    localDate: addLocalDays(localDateOf({ instant: now, zone }), DEADLINE_LIST_DAYS + 1),
    localTime: '00:00',
    zone,
  });

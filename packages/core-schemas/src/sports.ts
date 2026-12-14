import { z } from 'zod';
import { idSchema } from './common.ts';

/** Sports in the calendar (DATA-MODEL.md `sport`). */
export const sports = ['football', 'f1'] as const;

export const sportSchema = z.enum(sports);

/** A football match or an F1 session in the unified calendar (`sport_event`). */
export const sportEventIdSchema = idSchema('SportEventId');

/**
 * Whole hours after the finish when a hidden result reveals itself: 1 hour to 30 days, the range
 * of `app_settings.spoiler_auto_reveal_hours`.
 */
const autoRevealHoursSchema = z.int().min(1).max(720);

/** `GET` and the answer of `PATCH /api/sports/spoiler-settings`. */
export const spoilerSettingsSchema = z.object({
  /** Spoiler mode of every sport; `true` hides results of followed events until watched. */
  enabled: z.record(sportSchema, z.boolean()),
  autoRevealHours: autoRevealHoursSchema,
});

/**
 * `PATCH /api/sports/spoiler-settings` — changes only the members and sports that are present.
 * A body that changes nothing is refused, so a misspelt member does not pass as a success.
 */
export const spoilerSettingsUpdateRequestSchema = z
  .object({
    enabled: z
      .partialRecord(sportSchema, z.boolean())
      .refine((enabled) => Object.keys(enabled).length > 0, {
        error: 'Must contain at least one sport',
      })
      .exactOptional(),
    autoRevealHours: autoRevealHoursSchema.exactOptional(),
  })
  .refine((changes) => Object.keys(changes).length > 0, {
    error: 'Must change at least one setting',
  });

export type Sport = z.infer<typeof sportSchema>;
export type SportEventId = z.infer<typeof sportEventIdSchema>;
export type SpoilerSettings = z.infer<typeof spoilerSettingsSchema>;
export type SpoilerSettingsUpdateRequest = z.infer<typeof spoilerSettingsUpdateRequestSchema>;

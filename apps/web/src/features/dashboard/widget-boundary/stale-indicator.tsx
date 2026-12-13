import { formatDateTime, getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { displayTimeZone } from '../../../lib/display-time-zone.ts';

type StaleIndicatorProps = {
  readonly locale: Locale;
  /** When the shown data was last known to be current. */
  readonly updatedAt: Date;
};

/**
 * Marks shown data as out of date. The date is always part of it: an installed PWA can stay open
 * overnight, where a bare time would read as today's.
 */
export const StaleIndicator = ({ locale, updatedAt }: StaleIndicatorProps) => (
  <p className="text-sm font-semibold text-warning">
    {getDictionary(locale).dashboard.widget.stale({
      date: formatDateTime({ instant: updatedAt, locale, timeZone: displayTimeZone }),
    })}
  </p>
);

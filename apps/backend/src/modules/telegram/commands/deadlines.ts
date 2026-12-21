import { telegramDeadlinesEnd } from '@projectu/core-domain';
import { formatCountdown, formatDateTime } from '@projectu/core-i18n';
import { and, asc, eq, lt } from 'drizzle-orm';
import type { Transaction } from '../../../db/client.ts';
import { deadline, subject } from '../../../db/schema/index.ts';
import { telegramTextMaxLength, tgHtml } from '../../../integrations/telegram/html.ts';
import { readTimezone } from '../../settings/timezone.ts';
import type { Reply } from './reply.ts';

/** Joins the longest start of the list that fits, closed by "+N more" when lines are left out. */
const joinFitting = ({
  lines,
  maxLength,
  more,
}: {
  readonly lines: readonly string[];
  readonly maxLength: number;
  readonly more: (omitted: { count: number }) => string;
}): string => {
  let shown = lines.length;
  const format = () =>
    [
      ...lines.slice(0, shown),
      ...(shown === lines.length ? [] : [more({ count: lines.length - shown })]),
    ].join('\n');
  while (shown > 0 && format().length > maxLength) {
    shown -= 1;
  }
  return format();
};

/** `/deadlines`: the open deadlines of the next 14 days, led by the overdue ones. */
export const listUpcomingDeadlines = async ({
  tx,
  now,
}: {
  readonly tx: Transaction;
  readonly now: Date;
}): Promise<Reply> => {
  const timeZone = await readTimezone(tx);
  const deadlines = await tx
    .select({ title: deadline.title, dueAt: deadline.dueAt, subjectCode: subject.code })
    .from(deadline)
    .leftJoin(subject, eq(deadline.subjectId, subject.id))
    .where(
      and(
        eq(deadline.status, 'open'),
        lt(deadline.dueAt, telegramDeadlinesEnd({ now, zone: timeZone })),
      ),
    )
    .orderBy(asc(deadline.dueAt), asc(deadline.id));

  return ({ locale, dictionary }) => {
    const { title: heading, empty } = dictionary.telegram.deadlines;
    if (deadlines.length === 0) {
      return tgHtml`${empty}`;
    }
    const lines = deadlines.map(({ title, dueAt, subjectCode }) => {
      const due = formatDateTime({ instant: dueAt, locale, timeZone });
      const countdown = formatCountdown({ instant: dueAt, now, locale });
      const label = subjectCode === null ? title : `[${subjectCode}] ${title}`;
      return `• ${due} (${countdown}) · ${label}`;
    });
    const list = joinFitting({
      lines,
      maxLength: telegramTextMaxLength - heading.length - '\n'.length,
      more: dictionary.brief.more,
    });
    return tgHtml`<b>${heading}</b>\n${list}`;
  };
};

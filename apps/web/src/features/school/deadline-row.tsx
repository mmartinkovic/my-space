import { formatCountdown, formatDateTime, getDictionary } from '@projectu/core-i18n';
import type { Deadline, Locale, Subject } from '@projectu/core-schemas';
import { useId } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';

type DateTimeProps = { readonly locale: Locale; readonly instant: string };

const DateTime = ({ locale, instant }: DateTimeProps) => (
  <time dateTime={instant} className="tabular-nums">
    {formatDateTime({ instant: new Date(instant), locale, timeZone: displayTimeZone })}
  </time>
);

type SubjectChipProps = { readonly subject: Subject };

/** The subject's code on its own colour; the preset colours all carry white text (DESIGN.md §2). */
const SubjectChip = ({ subject }: SubjectChipProps) => (
  <span
    title={subject.name}
    style={{ backgroundColor: subject.color }}
    className="rounded px-1.5 text-xs leading-5 font-semibold text-on-fill"
  >
    {subject.code}
  </span>
);

type CountdownProps = { readonly locale: Locale; readonly dueAt: string; readonly now: Date };

/** Time left until an open deadline; an overdue one says so in words and in the accent. */
const Countdown = ({ locale, dueAt, now }: CountdownProps) => {
  const instant = new Date(dueAt);
  const isOverdue = instant.getTime() < now.getTime();
  return (
    <p className={`text-sm font-semibold tabular-nums ${isOverdue ? 'text-accent' : 'text-muted'}`}>
      {formatCountdown({ instant, now, locale })}
    </p>
  );
};

type DeadlineRowProps = {
  readonly locale: Locale;
  readonly deadline: Deadline;
  /** `undefined` while the subjects are not loaded, and for a deadline without a subject. */
  readonly subject: Subject | undefined;
  readonly now: Date;
};

/** One deadline of the School list. Read-only. */
export const DeadlineRow = ({ locale, deadline, subject, now }: DeadlineRowProps) => {
  const texts = getDictionary(locale).school;
  const titleId = useId();
  return (
    <li aria-labelledby={titleId} className="flex flex-col gap-1 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={titleId} className="font-semibold wrap-anywhere">
          {deadline.title}
        </h3>
        {deadline.status === 'open' && (
          <Countdown locale={locale} dueAt={deadline.dueAt} now={now} />
        )}
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        {subject !== undefined && <SubjectChip subject={subject} />}
        <span>
          {`${texts.due} `}
          <DateTime locale={locale} instant={deadline.dueAt} />
        </span>
        <span aria-hidden="true">·</span>
        <span>{texts.priorities[deadline.priority]}</span>
      </p>
      {deadline.completedAt !== null && (
        <p className="text-sm text-muted">
          {`${texts.completed} `}
          <DateTime locale={locale} instant={deadline.completedAt} />
        </p>
      )}
    </li>
  );
};

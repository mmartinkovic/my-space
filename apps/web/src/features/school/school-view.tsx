'use client';

import { assertNever } from '@projectu/core-domain';
import { getDictionary } from '@projectu/core-i18n';
import {
  deadlineStatuses,
  type Deadline,
  type DeadlineStatus,
  type Locale,
  type Subject,
} from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { loadErrorMessage } from '../auth/auth-error.ts';
import { DeadlineRow } from './deadline-row.tsx';
import { schoolSource, type DeadlineFilter, type SchoolSource } from './school-api.ts';

/** Prefix of every deadline list query; a change to a deadline invalidates it. */
export const deadlineListQueryKey = ['deadlines', 'list'] as const;

export const subjectListQueryKey = ['subjects', 'list'] as const;

const countdownRefreshMs = 60_000;

/** The current time, renewed every minute so the countdowns move while the page is open. */
const useMinuteClock = (): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, countdownRefreshMs);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
};

type ViewSwitchProps = {
  readonly locale: Locale;
  readonly status: DeadlineStatus;
  readonly onChange: (status: DeadlineStatus) => void;
};

const ViewSwitch = ({ locale, status, onChange }: ViewSwitchProps) => {
  const texts = getDictionary(locale).school.views;
  return (
    <div
      role="group"
      aria-label={texts.label}
      className="flex self-start rounded-md border border-border bg-surface p-0.5"
    >
      {deadlineStatuses.map((view) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === status}
          onClick={() => {
            onChange(view);
          }}
          className={`min-h-10 rounded px-4 font-semibold transition-colors ${view === status ? 'bg-fill text-on-fill' : 'text-muted hover:text-text'}`}
        >
          {texts[view]}
        </button>
      ))}
    </div>
  );
};

type SubjectFilterProps = {
  readonly locale: Locale;
  readonly subjects: readonly Subject[];
  readonly selected: Subject['id'] | null;
  readonly onChange: (subjectId: Subject['id'] | null) => void;
};

const SubjectFilter = ({ locale, subjects, selected, onChange }: SubjectFilterProps) => {
  const texts = getDictionary(locale).school;
  const selectId = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={selectId} className="font-semibold">
        {texts.subjectFilter}
      </label>
      <select
        id={selectId}
        value={selected ?? ''}
        onChange={(event) => {
          onChange(subjects.find(({ id }) => id === event.target.value)?.id ?? null);
        }}
        className="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
      >
        <option value="">{texts.allSubjects}</option>
        {subjects.map(({ id, code, name, status }) => {
          const label = `${code} · ${name}`;
          return (
            <option key={id} value={id}>
              {status === 'archived' ? texts.archivedSubject({ name: label }) : label}
            </option>
          );
        })}
      </select>
    </div>
  );
};

type DeadlineListProps = {
  readonly locale: Locale;
  readonly status: DeadlineStatus;
  readonly deadlines: readonly Deadline[];
  readonly subjects: readonly Subject[];
};

const DeadlineList = ({ locale, status, deadlines, subjects }: DeadlineListProps) => {
  const texts = getDictionary(locale).school;
  const now = useMinuteClock();
  if (deadlines.length === 0) {
    return <p className="text-muted">{texts.empty[status]}</p>;
  }
  return (
    <ul
      aria-label={texts.views[status]}
      className="flex flex-col divide-y divide-border border-y border-border"
    >
      {deadlines.map((deadline) => (
        <DeadlineRow
          key={deadline.id}
          locale={locale}
          deadline={deadline}
          subject={subjects.find(({ id }) => id === deadline.subjectId)}
          now={now}
        />
      ))}
    </ul>
  );
};

type SchoolViewProps = {
  readonly locale: Locale;
  /** Deadlines and subjects API calls; tests pass a fake server's, the page uses the browser's. */
  readonly source?: SchoolSource;
};

/**
 * The School page's deadline list (features/deadlines.md): the "Open" or the "Done" view, of all
 * subjects or of one. The API sorts each view. Read-only.
 */
export const SchoolView = ({ locale, source = schoolSource }: SchoolViewProps) => {
  const texts = getDictionary(locale).school;
  const [filter, setFilter] = useState<DeadlineFilter>({ status: 'open', subjectId: null });
  const subjects = useQuery({ queryKey: subjectListQueryKey, queryFn: source.loadSubjects });
  const deadlines = useQuery({
    queryKey: [...deadlineListQueryKey, filter.status, filter.subjectId ?? 'all'],
    queryFn: () => source.loadDeadlines(filter),
  });
  const subjectList = subjects.data?.subjects ?? [];

  const content = () => {
    switch (deadlines.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorMessage(deadlines.error, locale)}
          </p>
        );
      case 'success':
        return (
          <DeadlineList
            locale={locale}
            status={filter.status}
            deadlines={deadlines.data.deadlines}
            subjects={subjectList}
          />
        );
      default:
        return assertNever(deadlines);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <ViewSwitch
          locale={locale}
          status={filter.status}
          onChange={(status) => {
            setFilter({ ...filter, status });
          }}
        />
        <SubjectFilter
          locale={locale}
          subjects={subjectList}
          selected={filter.subjectId}
          onChange={(subjectId) => {
            setFilter({ ...filter, subjectId });
          }}
        />
      </div>
      {subjects.status === 'error' && (
        <p role="alert" className="text-sm text-accent">
          {loadErrorMessage(subjects.error, locale)}
        </p>
      )}
      {content()}
    </div>
  );
};

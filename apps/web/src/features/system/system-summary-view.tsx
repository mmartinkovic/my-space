'use client';

import { assertNever } from '@projectu/core-domain';
import { formatBytes, formatDateTime, getDictionary } from '@projectu/core-i18n';
import type {
  BackupRun,
  DataSourceHealth,
  FailedJob,
  Locale,
  SystemSummaryResponse,
} from '@projectu/core-schemas';
import { useQuery } from '@tanstack/react-query';
import { useId, type ReactNode } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';
import { unwrap } from '../../lib/unwrap.ts';
import { loadErrorMessage } from '../auth/auth-error.ts';
import {
  backupStatus,
  isFailing,
  systemSummarySource,
  type BackupStatus,
  type SystemSummarySource,
} from './system-summary.ts';

export const systemSummaryQueryKey = ['system', 'summary'] as const;

/** Commits are shown by their short form, as `git log --oneline` does. */
const shortShaLength = 7;

const statusColors: Readonly<Record<BackupStatus, string>> = {
  running: 'text-muted',
  succeeded: 'text-success',
  failed: 'text-accent',
};

type TimeProps = { readonly locale: Locale; readonly instant: string | null };

/** A stored instant in the display zone, or "Never" for one that has not happened. */
export const Time = ({ locale, instant }: TimeProps) =>
  instant === null ? (
    getDictionary(locale).system.never
  ) : (
    <time dateTime={instant}>
      {formatDateTime({ instant: new Date(instant), locale, timeZone: displayTimeZone })}
    </time>
  );

type DetailsProps = { readonly rows: readonly (readonly [label: string, value: ReactNode])[] };

export const Details = ({ rows }: DetailsProps) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
    {rows.map(([label, value]) => (
      <div key={label} className="contents">
        <dt className="text-muted">{label}</dt>
        <dd className="wrap-anywhere">{value}</dd>
      </div>
    ))}
  </dl>
);

type SectionProps = {
  readonly title: string;
  readonly intro?: string;
  readonly children: ReactNode;
};

export const Section = ({ title, intro, children }: SectionProps) => {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
        {intro !== undefined && <p className="text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
};

type DataSourceRowProps = { readonly locale: Locale; readonly health: DataSourceHealth };

const DataSourceRow = ({ locale, health }: DataSourceRowProps) => {
  const texts = getDictionary(locale).system.dataSources;
  const failing = isFailing(health);
  const rows: (readonly [string, ReactNode])[] = [
    [texts.lastSuccess, <Time key="success" locale={locale} instant={health.lastSuccessAt} />],
    [texts.lastFailure, <Time key="failure" locale={locale} instant={health.lastFailureAt} />],
  ];
  if (health.lastError !== null) {
    rows.push([texts.lastError, health.lastError]);
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">{texts.names[health.source]}</h3>
        <p className={`text-sm font-semibold ${failing ? 'text-accent' : 'text-success'}`}>
          {failing ? texts.failing({ count: health.consecutiveFailures }) : texts.healthy}
        </p>
      </div>
      <Details rows={rows} />
    </li>
  );
};

type DataSourcesProps = {
  readonly locale: Locale;
  readonly sources: readonly DataSourceHealth[];
};

const DataSources = ({ locale, sources }: DataSourcesProps) => {
  const texts = getDictionary(locale).system.dataSources;
  return (
    <Section title={texts.title} intro={texts.intro}>
      {sources.length === 0 ? (
        <p className="text-muted">{texts.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {sources.map((health) => (
            <DataSourceRow key={health.source} locale={locale} health={health} />
          ))}
        </ul>
      )}
    </Section>
  );
};

type FailedJobRowProps = { readonly locale: Locale; readonly job: FailedJob };

const FailedJobRow = ({ locale, job }: FailedJobRowProps) => (
  <li className="flex flex-col gap-1 py-3">
    <p className="font-mono text-sm wrap-anywhere">{job.name}</p>
    <p className="text-sm wrap-anywhere">
      {job.error ?? getDictionary(locale).system.failedJobs.noError}
    </p>
    <p className="text-sm text-muted">
      <Time locale={locale} instant={job.failedAt} />
    </p>
  </li>
);

type FailedJobsProps = {
  readonly locale: Locale;
  readonly failedJobs: SystemSummaryResponse['failedJobs'];
};

const FailedJobs = ({ locale, failedJobs: { total, recent } }: FailedJobsProps) => {
  const texts = getDictionary(locale).system.failedJobs;
  return (
    <Section title={texts.title} intro={texts.intro}>
      {recent.length === 0 ? (
        <p className="text-muted">{texts.empty}</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {recent.map((job) => (
              <FailedJobRow key={job.id} locale={locale} job={job} />
            ))}
          </ul>
          {total > recent.length && (
            <p className="text-sm text-muted">{texts.partial({ shown: recent.length, total })}</p>
          )}
        </>
      )}
    </Section>
  );
};

type LastBackupProps = { readonly locale: Locale; readonly run: BackupRun | null };

const LastBackup = ({ locale, run }: LastBackupProps) => {
  const texts = getDictionary(locale).system.backup;
  if (run === null) {
    return (
      <Section title={texts.title} intro={texts.intro}>
        <p className="text-muted">{texts.empty}</p>
      </Section>
    );
  }
  const status = backupStatus(run);
  const rows: (readonly [string, ReactNode])[] = [
    [texts.startedAt, <Time key="started" locale={locale} instant={run.startedAt} />],
  ];
  if (run.finishedAt !== null) {
    rows.push([texts.finishedAt, <Time key="finished" locale={locale} instant={run.finishedAt} />]);
  }
  if (run.sizeBytes !== null) {
    rows.push([texts.size, formatBytes({ bytes: run.sizeBytes, locale })]);
  }
  if (run.message !== null) {
    rows.push([texts.message, run.message]);
  }

  return (
    <Section title={texts.title} intro={texts.intro}>
      <p className={`font-semibold ${statusColors[status]}`}>{texts.status[status]}</p>
      <Details rows={rows} />
    </Section>
  );
};

type ServerInfoProps = {
  readonly locale: Locale;
  readonly appVersion: string | null;
  readonly databaseSizeBytes: number;
};

const ServerInfo = ({ locale, appVersion, databaseSizeBytes }: ServerInfoProps) => {
  const texts = getDictionary(locale).system.server;
  const version =
    appVersion === null ? (
      texts.unknownVersion
    ) : (
      <code title={appVersion} className="font-mono">
        {appVersion.slice(0, shortShaLength)}
      </code>
    );
  return (
    <Section title={texts.title}>
      <Details
        rows={[
          [texts.appVersion, version],
          [texts.databaseSize, formatBytes({ bytes: databaseSizeBytes, locale })],
        ]}
      />
    </Section>
  );
};

type SystemSummaryViewProps = {
  readonly locale: Locale;
  /** System summary API call; tests pass a fake, the page uses the browser's. */
  readonly source?: SystemSummarySource;
};

/**
 * The System page's content: health of the data sources, failed background jobs, the last
 * backup and facts about the running server (features/settings-and-system.md "System page").
 * Read-only.
 */
export const SystemSummaryView = ({
  locale,
  source = systemSummarySource,
}: SystemSummaryViewProps) => {
  const summary = useQuery({
    queryKey: systemSummaryQueryKey,
    queryFn: () => unwrap(source.load()),
  });

  switch (summary.status) {
    case 'pending':
      return (
        <p role="status" className="text-muted">
          {getDictionary(locale).system.loading}
        </p>
      );
    case 'error':
      return (
        <p role="alert" className="text-sm text-accent">
          {loadErrorMessage(summary.error, locale)}
        </p>
      );
    case 'success':
      return (
        <>
          <DataSources locale={locale} sources={summary.data.dataSources} />
          <FailedJobs locale={locale} failedJobs={summary.data.failedJobs} />
          <LastBackup locale={locale} run={summary.data.lastBackup} />
          <ServerInfo
            locale={locale}
            appVersion={summary.data.appVersion}
            databaseSizeBytes={summary.data.databaseSizeBytes}
          />
        </>
      );
    default:
      return assertNever(summary);
  }
};

import type { f1SessionTypeEnum } from '../../db/schema/index.ts';
import type { OpenF1RawResultRow, OpenF1RawSession } from './schemas.ts';

export type F1SessionType = (typeof f1SessionTypeEnum.enumValues)[number];

export type OpenF1Session = {
  readonly sessionKey: number;
  readonly meetingKey: number;
  readonly type: F1SessionType;
  readonly startsAt: Date;
  readonly endsAt: Date;
  /** Cancelled sessions stay listed at OpenF1, e.g. the 2026 Bahrain and Saudi Arabian rounds. */
  readonly isCancelled: boolean;
};

/** Seconds behind the leader, or whole laps for a lapped driver. */
export type OpenF1Gap =
  | { readonly kind: 'seconds'; readonly seconds: number }
  | { readonly kind: 'laps'; readonly laps: number };

export type OpenF1Time = {
  readonly durationSeconds: number | null;
  readonly gapToLeader: OpenF1Gap | null;
};

export type OpenF1Timing =
  /** Race and sprint: total time; practice: fastest lap. */
  | { readonly kind: 'overall'; readonly time: OpenF1Time }
  /** Qualifying and sprint qualifying: fastest lap in each of the three segments. */
  | { readonly kind: 'segments'; readonly segments: readonly [OpenF1Time, OpenF1Time, OpenF1Time] };

export type OpenF1ResultRow = {
  readonly driverNumber: number;
  /** `null` = not classified. A driver can be classified and still have `dnf`. */
  readonly position: number | null;
  /** The worst flag OpenF1 set; `none` when it set none. */
  readonly retirement: 'none' | 'dnf' | 'dns' | 'dsq';
  readonly laps: number | null;
  /** Race and sprint only. */
  readonly points: number | null;
  readonly timing: OpenF1Timing;
};

/** OpenF1 `session_name` of the sessions the app tracks; everything else (testing) is left out. */
const sessionTypeByName: ReadonlyMap<string, F1SessionType> = new Map([
  ['Practice 1', 'fp1'],
  ['Practice 2', 'fp2'],
  ['Practice 3', 'fp3'],
  ['Sprint Qualifying', 'sprint_qualifying'],
  ['Sprint', 'sprint'],
  ['Qualifying', 'qualifying'],
  ['Race', 'race'],
]);

/** Maps the sessions of a season to the tracked ones, sorted by start. */
export const mapSessions = (sessions: readonly OpenF1RawSession[]): readonly OpenF1Session[] =>
  sessions
    .flatMap((session) => {
      const type = sessionTypeByName.get(session.session_name);
      return type === undefined
        ? []
        : [
            {
              sessionKey: session.session_key,
              meetingKey: session.meeting_key,
              type,
              startsAt: new Date(session.date_start),
              endsAt: new Date(session.date_end),
              isCancelled: session.is_cancelled,
            },
          ];
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

/**
 * How far an OpenF1 start may be from ours and still be the same session. Jolpica's 2026 Miami race
 * start stayed 3 h off after a time change; sessions of one type are at least 6 days apart.
 */
export const sessionMatchToleranceMs = 24 * 60 * 60 * 1_000;

export type SessionMatchRequest = {
  readonly sessions: readonly OpenF1Session[];
  readonly type: F1SessionType;
  readonly startsAt: Date;
};

/**
 * The OpenF1 session for one of ours: same type, not cancelled, the closest start within the
 * tolerance. Matching by country fails: OpenF1 writes `United States` where Jolpica writes `USA`,
 * and lists the 2026 Kuala Lumpur round under `Bahrain`.
 */
export const findOpenF1Session = ({
  sessions,
  type,
  startsAt,
}: SessionMatchRequest): OpenF1Session | undefined => {
  const distance = (session: OpenF1Session) =>
    Math.abs(session.startsAt.getTime() - startsAt.getTime());
  return sessions
    .filter(
      (session) =>
        session.type === type &&
        !session.isCancelled &&
        distance(session) <= sessionMatchToleranceMs,
    )
    .reduce<OpenF1Session | undefined>(
      (closest, session) =>
        closest === undefined || distance(session) < distance(closest) ? session : closest,
      undefined,
    );
};

const lapsBehindPattern = /^\+(\d+) LAPS?$/;

const toGap = (gap: number | string | null): OpenF1Gap | null => {
  if (typeof gap === 'number') {
    return { kind: 'seconds', seconds: gap };
  }
  const laps = gap === null ? undefined : lapsBehindPattern.exec(gap)?.[1];
  return laps === undefined ? null : { kind: 'laps', laps: Number(laps) };
};

const toTiming = (row: OpenF1RawResultRow): OpenF1Timing => {
  const { duration, gap_to_leader: gap } = row;
  if (Array.isArray(duration) || Array.isArray(gap)) {
    const segment = (index: 0 | 1 | 2): OpenF1Time => ({
      durationSeconds: Array.isArray(duration) ? duration[index] : null,
      gapToLeader: Array.isArray(gap) ? toGap(gap[index]) : null,
    });
    return { kind: 'segments', segments: [segment(0), segment(1), segment(2)] };
  }
  return { kind: 'overall', time: { durationSeconds: duration, gapToLeader: toGap(gap) } };
};

const toRetirement = ({ dnf, dns, dsq }: OpenF1RawResultRow): OpenF1ResultRow['retirement'] => {
  if (dsq) {
    return 'dsq';
  }
  if (dns) {
    return 'dns';
  }
  return dnf ? 'dnf' : 'none';
};

/** Maps a session classification, classified drivers first in finishing order. */
export const mapSessionResult = (rows: readonly OpenF1RawResultRow[]): readonly OpenF1ResultRow[] =>
  rows
    .map((row) => ({
      driverNumber: row.driver_number,
      position: typeof row.position === 'number' ? row.position : null,
      retirement: toRetirement(row),
      laps: row.number_of_laps,
      points: row.points ?? null,
      timing: toTiming(row),
    }))
    .sort(
      (a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER),
    );

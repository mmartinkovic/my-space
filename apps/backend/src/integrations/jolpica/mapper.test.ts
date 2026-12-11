import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { mapSeasonSchedule, type ScheduledWeekend } from './mapper.ts';
import { seasonScheduleSchema } from './schemas.ts';

const loadFixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'));

const mapFixture = async (name: string): Promise<readonly ScheduledWeekend[]> =>
  mapSeasonSchedule(seasonScheduleSchema.parse(await loadFixture(name)));

const session = (type: string, startsAt: string, endsAt: string) => ({
  type,
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
});

const weekends = await mapFixture('races-2026.json');

describe('mapSeasonSchedule on the recorded 2026 schedule', () => {
  it('maps every round in order', () => {
    expect(weekends.map(({ round }) => round)).toEqual(
      Array.from({ length: 23 }, (_, index) => index + 1),
    );
    expect(weekends.every(({ season }) => season === 2026)).toBe(true);
  });

  it.each([
    {
      weekend: 'normal',
      round: 1,
      expected: {
        season: 2026,
        round: 1,
        name: 'Australian Grand Prix',
        circuit: {
          jolpicaCircuitId: 'albert_park',
          name: 'Albert Park Grand Prix Circuit',
          locality: 'Melbourne',
          country: 'Australia',
          latitude: -37.8497,
          longitude: 144.968,
          wikiUrl: 'https://en.wikipedia.org/wiki/Albert_Park_Circuit',
        },
        isSprint: false,
        sessions: [
          session('fp1', '2026-03-06T01:30:00Z', '2026-03-06T02:30:00Z'),
          session('fp2', '2026-03-06T05:00:00Z', '2026-03-06T06:00:00Z'),
          session('fp3', '2026-03-07T01:30:00Z', '2026-03-07T02:30:00Z'),
          session('qualifying', '2026-03-07T05:00:00Z', '2026-03-07T06:00:00Z'),
          session('race', '2026-03-08T04:00:00Z', '2026-03-08T06:00:00Z'),
        ],
      },
    },
    {
      weekend: 'sprint',
      round: 2,
      expected: {
        season: 2026,
        round: 2,
        name: 'Chinese Grand Prix',
        circuit: {
          jolpicaCircuitId: 'shanghai',
          name: 'Shanghai International Circuit',
          locality: 'Shanghai',
          country: 'China',
          latitude: 31.3389,
          longitude: 121.22,
          wikiUrl: 'https://en.wikipedia.org/wiki/Shanghai_International_Circuit',
        },
        isSprint: true,
        sessions: [
          session('fp1', '2026-03-13T03:30:00Z', '2026-03-13T04:30:00Z'),
          session('sprint_qualifying', '2026-03-13T07:30:00Z', '2026-03-13T08:15:00Z'),
          session('sprint', '2026-03-14T03:00:00Z', '2026-03-14T04:00:00Z'),
          session('qualifying', '2026-03-14T07:00:00Z', '2026-03-14T08:00:00Z'),
          session('race', '2026-03-15T07:00:00Z', '2026-03-15T09:00:00Z'),
        ],
      },
    },
  ])('maps a $weekend weekend (round $round)', ({ round, expected }) => {
    expect(weekends.find((weekend) => weekend.round === round)).toEqual(expected);
  });

  it('gives sprint weekends sprint sessions and the others three practices', () => {
    const sessionTypes = (weekend: ScheduledWeekend) =>
      weekend.sessions.map(({ type }) => type).join(',');
    const sprintRounds = weekends.filter(({ isSprint }) => isSprint).map(({ round }) => round);

    expect(sprintRounds).toEqual([2, 4, 5, 9, 12, 17]);
    for (const weekend of weekends) {
      expect(sessionTypes(weekend)).toBe(
        weekend.isSprint
          ? 'fp1,sprint_qualifying,sprint,qualifying,race'
          : 'fp1,fp2,fp3,qualifying,race',
      );
    }
  });
});

describe('mapSeasonSchedule edge cases', () => {
  it('maps a season whose calendar is not published yet to no weekends', async () => {
    expect(await mapFixture('races-2027-unpublished.json')).toEqual([]);
  });

  it('leaves out sessions without a published time and sorts rounds', () => {
    const fixture = {
      MRData: {
        total: '2',
        RaceTable: {
          Races: [
            {
              season: '2027',
              round: '2',
              raceName: 'Second Grand Prix',
              Circuit: {
                circuitId: 'second',
                url: 'https://en.wikipedia.org/wiki/Second',
                circuitName: 'Second Circuit',
                Location: { lat: '10', long: '-20.5', locality: 'B', country: 'C' },
              },
              date: '2027-03-21',
              FirstPractice: { date: '2027-03-19', time: '10:30:00Z' },
              Qualifying: { date: '2027-03-20' },
            },
            {
              season: '2027',
              round: '1',
              raceName: 'First Grand Prix',
              Circuit: {
                circuitId: 'first',
                url: 'https://en.wikipedia.org/wiki/First',
                circuitName: 'First Circuit',
                Location: { lat: '0', long: '0', locality: 'A', country: 'C' },
              },
              date: '2027-03-14',
              time: '23:00:00Z',
            },
          ],
        },
      },
    };

    const mapped = mapSeasonSchedule(seasonScheduleSchema.parse(fixture));

    expect(mapped.map(({ round, sessions }) => ({ round, sessions }))).toEqual([
      {
        round: 1,
        sessions: [session('race', '2027-03-14T23:00:00Z', '2027-03-15T01:00:00Z')],
      },
      {
        round: 2,
        sessions: [session('fp1', '2027-03-19T10:30:00Z', '2027-03-19T11:30:00Z')],
      },
    ]);
  });
});

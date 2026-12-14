import { describe, expect, it } from 'vitest';
import { buildTrackOutline, pickFastestCleanLap } from './outline.ts';
import type { OutlineLapCandidate, OutlinePoint, TrackPosition } from './outline.ts';

const at = (minute: number): Date => new Date(Date.UTC(2026, 9, 10, 14, minute));

const lap = (overrides: Partial<OutlineLapCandidate> = {}): OutlineLapCandidate => ({
  startsAt: at(0),
  durationSeconds: 90,
  isPitOutLap: false,
  ...overrides,
});

const toPositions = (points: readonly OutlinePoint[]): readonly TrackPosition[] =>
  points.map(([x, y]) => ({ x, y }));

/** Positions evenly spread around a centre; `radiusAt` gives the distance from it. */
const ring = (count: number, radiusAt: (index: number) => number): readonly TrackPosition[] =>
  Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count;
    return { x: radiusAt(index) * Math.cos(angle), y: radiusAt(index) * Math.sin(angle) };
  });

describe('pickFastestCleanLap', () => {
  it('picks the shortest duration', () => {
    expect(
      pickFastestCleanLap([
        lap({ startsAt: at(0), durationSeconds: 92.1 }),
        lap({ startsAt: at(2), durationSeconds: 89.7 }),
        lap({ startsAt: at(4), durationSeconds: 90.3 }),
      ]),
    ).toEqual({ startsAt: at(2), durationSeconds: 89.7 });
  });

  it.each<[string, Partial<OutlineLapCandidate>]>([
    ['an out lap', { isPitOutLap: true }],
    ['a lap without a start', { startsAt: null }],
  ])('skips %s even when it is the fastest', (_case, overrides) => {
    expect(
      pickFastestCleanLap([lap({ durationSeconds: 80, ...overrides }), lap({ startsAt: at(5) })]),
    ).toEqual({ startsAt: at(5), durationSeconds: 90 });
  });

  it('skips a lap without a duration', () => {
    expect(pickFastestCleanLap([lap({ durationSeconds: null }), lap({ startsAt: at(5) })])).toEqual(
      { startsAt: at(5), durationSeconds: 90 },
    );
  });

  it('takes the earlier lap of two equally fast ones', () => {
    expect(pickFastestCleanLap([lap({ startsAt: at(1) }), lap({ startsAt: at(3) })])).toEqual({
      startsAt: at(1),
      durationSeconds: 90,
    });
  });

  it.each<[string, readonly OutlineLapCandidate[]]>([
    ['there are no laps', []],
    [
      'no lap is clean',
      [lap({ isPitOutLap: true }), lap({ startsAt: null }), lap({ durationSeconds: null })],
    ],
  ])('returns null when %s', (_case, laps) => {
    expect(pickFastestCleanLap(laps)).toBeNull();
  });
});

describe('buildTrackOutline', () => {
  describe('normalisation', () => {
    it.each<[string, readonly OutlinePoint[], readonly OutlinePoint[]]>([
      [
        'a wide track: full width, centred vertically',
        [
          [-200, -50],
          [200, -50],
          [200, 50],
          [-200, 50],
        ],
        [
          [0, 625],
          [1000, 625],
          [1000, 375],
          [0, 375],
        ],
      ],
      [
        'a tall track: full height, centred horizontally',
        [
          [10, 1000],
          [1010, 1000],
          [1010, 5000],
          [10, 5000],
        ],
        [
          [375, 1000],
          [625, 1000],
          [625, 0],
          [375, 0],
        ],
      ],
      [
        'a track smaller than the drawing',
        [
          [0, 0],
          [2, 0],
          [0, 1],
        ],
        [
          [0, 750],
          [1000, 750],
          [0, 250],
        ],
      ],
      [
        'a flat axis: centred without dividing by its zero size',
        [
          [10, 7],
          [40, 7],
          [0, 7],
        ],
        [
          [250, 500],
          [1000, 500],
          [0, 500],
        ],
      ],
    ])('scales both axes by the same factor and flips y (%s)', (_case, positions, expected) => {
      expect(buildTrackOutline(toPositions(positions))).toEqual(expected);
    });

    it('rounds to one decimal', () => {
      expect(
        buildTrackOutline(
          toPositions([
            [0, 0],
            [3, 0],
            [1, 3],
          ]),
        ),
      ).toEqual([
        [0, 1000],
        [1000, 1000],
        [333.3, 0],
      ]);
    });

    it('stays inside 0..1000 for an irregular track', () => {
      const outline = buildTrackOutline(ring(347, (index) => 5000 + 1700 * Math.sin(index / 9)));
      const values = outline?.flat() ?? [];
      expect(Math.min(...values)).toBe(0);
      expect(Math.max(...values)).toBe(1000);
    });
  });

  describe('simplification', () => {
    it('drops collinear points on every side, the closing one included, and keeps the corners', () => {
      expect(
        buildTrackOutline(
          toPositions([
            [0, 0],
            [50, 0],
            [100, 0],
            [100, 50],
            [100, 100],
            [50, 100],
            [0, 100],
            [0, 50],
          ]),
        ),
      ).toEqual([
        [0, 1000],
        [1000, 1000],
        [1000, 0],
        [0, 0],
      ]);
    });

    it('keeps a hairpin that lies on the line of its neighbours but beyond them', () => {
      expect(
        buildTrackOutline(
          toPositions([
            [40, 0],
            [0, 0],
            [60, 0],
            [100, 50],
          ]),
        ),
      ).toContainEqual([0, 750]);
    });

    it('drops deviations too small to see and keeps visible ones', () => {
      const withBump = (bump: number) =>
        buildTrackOutline(
          toPositions([
            [0, 0],
            [500, bump],
            [1000, 0],
            [1000, 1000],
            [0, 1000],
          ]),
        );
      expect(withBump(0.4)).toHaveLength(4);
      expect(withBump(5)).toContainEqual([500, 995]);
    });

    it.each<[string, readonly OutlinePoint[]]>([
      ['the lap ends where it started', [[0, 0]]],
      [
        'the car stood still at the end',
        [
          [0, 0],
          [0, 0],
        ],
      ],
    ])('does not repeat the first point when %s', (_case, end) => {
      expect(
        buildTrackOutline(toPositions([[0, 0], [100, 0], [100, 100], [0, 100], ...end])),
      ).toEqual([
        [0, 1000],
        [1000, 1000],
        [1000, 0],
        [0, 0],
      ]);
    });

    it('leaves at most 600 points of a large detailed input and still spans the drawing', () => {
      // Teeth of growing depth, so a higher tolerance removes some of them, not all.
      const zigzag = ring(4000, (index) => (index % 2 === 0 ? 10_000 : 10_000 - 10 * (index % 50)));
      const outline = buildTrackOutline(zigzag);
      expect(outline?.length).toBeGreaterThan(100);
      expect(outline?.length).toBeLessThanOrEqual(600);
      expect(Math.max(...(outline?.flat() ?? []))).toBeGreaterThan(980);
      expect(Math.min(...(outline?.flat() ?? []))).toBeLessThan(20);
    });

    it('keeps the shape of a smooth loop', () => {
      const outline = buildTrackOutline(ring(2000, () => 3000)) ?? [];
      expect(outline.length).toBeGreaterThan(20);
      for (const [x, y] of outline) {
        expect(Math.hypot(x - 500, y - 500)).toBeCloseTo(500, 0);
      }
    });
  });

  it.each<[string, readonly OutlinePoint[]]>([
    ['no positions', []],
    ['one position', [[5, 5]]],
    [
      'a car that never moved',
      [
        [5, 5],
        [5, 5],
        [5, 5],
      ],
    ],
    [
      'two distinct points',
      [
        [0, 0],
        [10, 10],
        [0, 0],
        [10, 10],
      ],
    ],
    [
      'a straight line there and back',
      [
        [0, 0],
        [5, 0],
        [10, 0],
        [5, 0],
      ],
    ],
  ])('returns null for %s', (_case, positions) => {
    expect(buildTrackOutline(toPositions(positions))).toBeNull();
  });
});

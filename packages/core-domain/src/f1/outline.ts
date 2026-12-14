/** The facts about one lap of a driver that decide whether its positions can draw the track. */
export type OutlineLapCandidate = {
  /** `null` = unknown. */
  startsAt: Date | null;
  /** `null` = not timed. */
  durationSeconds: number | null;
  isPitOutLap: boolean;
};

/** When the car drove the lap: the window whose positions draw the track. */
export type CleanLap = {
  startsAt: Date;
  durationSeconds: number;
};

/** Position of a car on the track plane, y pointing up; origin and unit are arbitrary. */
export type TrackPosition = {
  x: number;
  y: number;
};

/** `[x, y]` in the 0..1000 square of the track drawing, y pointing down as in SVG. */
export type OutlinePoint = readonly [x: number, y: number];

const OUTLINE_SIZE = 1000;
const MIN_OUTLINE_POINTS = 3;
const MAX_OUTLINE_POINTS = 600;
/** Half a unit of the drawing: a fraction of a pixel on a phone. */
const INITIAL_TOLERANCE = 0.5;
const TOLERANCE_GROWTH = 1.25;

/**
 * The fastest lap of one driver that can draw the track: start and duration known, not an out lap
 * (it starts in the pit lane). The earlier lap wins a tie; `null` when there is no such lap.
 */
export const pickFastestCleanLap = (laps: readonly OutlineLapCandidate[]): CleanLap | null =>
  laps.reduce<CleanLap | null>((fastest, { startsAt, durationSeconds, isPitOutLap }) => {
    if (isPitOutLap || startsAt === null || durationSeconds === null) {
      return fastest;
    }
    return fastest === null || durationSeconds < fastest.durationSeconds
      ? { startsAt, durationSeconds }
      : fastest;
  }, null);

type Range = { min: number; max: number };

const rangeOf = (values: readonly number[]): Range =>
  values.reduce<Range>(
    ({ min, max }, value) => ({ min: Math.min(min, value), max: Math.max(max, value) }),
    { min: Infinity, max: -Infinity },
  );

/** Fits the positions into the drawing square, keeping the aspect ratio; `null` without a size. */
const normalise = (positions: readonly TrackPosition[]): readonly OutlinePoint[] | null => {
  const xRange = rangeOf(positions.map(({ x }) => x));
  const yRange = rangeOf(positions.map(({ y }) => y));
  const width = xRange.max - xRange.min;
  const height = yRange.max - yRange.min;
  const longerSide = Math.max(width, height);
  if (longerSide <= 0) {
    return null;
  }
  const scale = OUTLINE_SIZE / longerSide;
  const left = (OUTLINE_SIZE - width * scale) / 2;
  const top = (OUTLINE_SIZE - height * scale) / 2;
  return positions.map(
    ({ x, y }) => [left + (x - xRange.min) * scale, top + (yRange.max - y) * scale] as const,
  );
};

const distanceBetween = ([ax, ay]: OutlinePoint, [bx, by]: OutlinePoint): number =>
  Math.hypot(bx - ax, by - ay);

type Segment = { from: OutlinePoint; to: OutlinePoint };

/** Distance to the segment, not to its line: a hairpin can lie on the line but beyond its ends. */
const distanceToSegment = (point: OutlinePoint, { from, to }: Segment): number => {
  const [fromX, fromY] = from;
  const deltaX = to[0] - fromX;
  const deltaY = to[1] - fromY;
  const lengthSquared = deltaX ** 2 + deltaY ** 2;
  if (lengthSquared === 0) {
    return distanceBetween(point, from);
  }
  const projection = ((point[0] - fromX) * deltaX + (point[1] - fromY) * deltaY) / lengthSquared;
  const along = Math.min(1, Math.max(0, projection));
  return distanceBetween(point, [fromX + along * deltaX, fromY + along * deltaY]);
};

type Farthest = { index: number; distance: number };

const findFarthest = (
  points: readonly OutlinePoint[],
  distanceOf: (point: OutlinePoint) => number,
): Farthest =>
  points.reduce<Farthest>(
    (farthest, point, index) => {
      const distance = distanceOf(point);
      return distance > farthest.distance ? { index, distance } : farthest;
    },
    { index: 0, distance: 0 },
  );

type OpenPath = Segment & {
  /** The points between the two ends. */
  between: readonly OutlinePoint[];
  tolerance: number;
};

/** Ramer–Douglas–Peucker: the points between the ends that the simplified path keeps. */
const simplifyBetween = ({ from, to, between, tolerance }: OpenPath): readonly OutlinePoint[] => {
  const { index, distance } = findFarthest(between, (point) =>
    distanceToSegment(point, { from, to }),
  );
  const corner = between[index];
  if (corner === undefined || distance <= tolerance) {
    return [];
  }
  return [
    ...simplifyBetween({ from, to: corner, between: between.slice(0, index), tolerance }),
    corner,
    ...simplifyBetween({ from: corner, to, between: between.slice(index + 1), tolerance }),
  ];
};

type Loop = {
  start: OutlinePoint;
  /** The points after the start; the loop closes back to the start. */
  rest: readonly OutlinePoint[];
  tolerance: number;
};

/** A loop has no two ends to simplify between, so it is split at the point farthest from its start. */
const simplifyLoop = ({ start, rest, tolerance }: Loop): readonly OutlinePoint[] => {
  const { index } = findFarthest(rest, (point) => distanceBetween(point, start));
  const turn = rest[index];
  if (turn === undefined) {
    return [start];
  }
  return [
    start,
    ...simplifyBetween({ from: start, to: turn, between: rest.slice(0, index), tolerance }),
    turn,
    ...simplifyBetween({ from: turn, to: start, between: rest.slice(index + 1), tolerance }),
  ];
};

const roundToTenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * The track outline (features/f1.md §4) from the positions of one lap in driving order: scaled to
 * 0..1000 with the aspect ratio kept and the shorter side centred, y flipped for SVG, simplified to
 * at most 600 points and rounded to one decimal. The first point is not repeated at the end, so
 * the path has to be closed (`Z`). `null` when the positions form no track: fewer than 3 distinct
 * points, or fewer than 3 left because they only run back and forth on a line.
 */
export const buildTrackOutline = (
  positions: readonly TrackPosition[],
): readonly OutlinePoint[] | null => {
  const [start, ...rest] = normalise(positions) ?? [];
  if (start === undefined) {
    return null;
  }
  let tolerance = INITIAL_TOLERANCE;
  let outline = simplifyLoop({ start, rest, tolerance });
  while (outline.length > MAX_OUTLINE_POINTS) {
    tolerance *= TOLERANCE_GROWTH;
    outline = simplifyLoop({ start, rest, tolerance });
  }
  return outline.length < MIN_OUTLINE_POINTS
    ? null
    : outline.map(([x, y]) => [roundToTenth(x), roundToTenth(y)] as const);
};

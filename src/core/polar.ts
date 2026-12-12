// Boat speed model: how fast the boat sails for a given true wind speed and angle.

export interface Polar {
  /** True wind angles in degrees, ascending from 0 to 180. */
  twa: number[];
  /** True wind speeds in knots, ascending. */
  tws: number[];
  /** speed[i][j] is boat speed in knots at twa[i], tws[j]. */
  speed: number[][];
}

/** Hull speed in knots for a waterline length in feet. */
export function hullSpeedKn(lwlFt: number): number {
  return 1.34 * Math.sqrt(lwlFt);
}

const REF_LENGTH_FT = 34;
const LWL_RATIO = 0.88;

// A moderate 34 ft cruising keelboat under white sails, reefing from about 20 kn.
// Angles are over the ground, so the close-hauled row already includes leeway.
const CRUISER_TWS = [4, 6, 8, 10, 12, 16, 20, 25, 30];
const CRUISER_ROWS: Array<[number, number[]]> = [
  [47, [2.3, 3.5, 4.5, 5.2, 5.6, 6.0, 6.1, 6.0, 5.6]],
  [55, [2.7, 3.9, 4.9, 5.6, 6.0, 6.4, 6.5, 6.4, 6.0]],
  [65, [3.0, 4.2, 5.2, 5.9, 6.3, 6.7, 6.8, 6.8, 6.5]],
  [75, [3.2, 4.5, 5.5, 6.2, 6.6, 7.0, 7.2, 7.2, 7.0]],
  [90, [3.2, 4.6, 5.7, 6.4, 6.8, 7.2, 7.5, 7.6, 7.4]],
  [110, [3.1, 4.5, 5.6, 6.4, 6.9, 7.4, 7.8, 8.0, 7.9]],
  [120, [2.9, 4.3, 5.4, 6.2, 6.8, 7.4, 7.8, 8.1, 8.1]],
  [135, [2.5, 3.8, 4.9, 5.8, 6.4, 7.2, 7.7, 8.1, 8.2]],
  [150, [2.1, 3.2, 4.3, 5.2, 5.9, 6.8, 7.4, 7.9, 8.1]],
  [165, [1.8, 2.8, 3.8, 4.7, 5.4, 6.4, 7.1, 7.6, 7.9]],
  [180, [1.7, 2.6, 3.6, 4.4, 5.1, 6.1, 6.8, 7.4, 7.7]],
];

/** Cruising keelboat polar scaled to the boat's length by hull speed. */
export function cruiserPolar(lengthFt: number): Polar {
  const scale = hullSpeedKn(lengthFt * LWL_RATIO) / hullSpeedKn(REF_LENGTH_FT * LWL_RATIO);
  const closeHauled = CRUISER_ROWS[0][1];
  const rows: Array<[number, number[]]> = [
    [0, closeHauled.map(() => 0)],
    [25, closeHauled.map(() => 0)],
    // Pinching: the boat still moves, but slowly.
    [36, closeHauled.map((v) => v * 0.5)],
    ...CRUISER_ROWS,
  ];
  return {
    twa: rows.map((r) => r[0]),
    tws: [0, ...CRUISER_TWS],
    speed: rows.map((r) => [0, ...r[1]].map((v) => v * scale)),
  };
}

function bracket(xs: number[], x: number): { i: number; f: number } {
  if (x <= xs[0]) return { i: 0, f: 0 };
  const last = xs.length - 1;
  if (x >= xs[last]) return { i: last - 1, f: 1 };
  let i = 0;
  while (x > xs[i + 1]) i++;
  return { i, f: (x - xs[i]) / (xs[i + 1] - xs[i]) };
}

/** Boat speed sailing straight at the given true wind angle (either side). */
export function polarSpeed(polar: Polar, twa: number, tws: number): number {
  const a = bracket(polar.twa, Math.min(180, Math.abs(twa)));
  const s = bracket(polar.tws, Math.max(0, tws));
  const row0 = polar.speed[a.i];
  const row1 = polar.speed[a.i + 1];
  const v0 = row0[s.i] + (row0[s.i + 1] - row0[s.i]) * s.f;
  const v1 = row1[s.i] + (row1[s.i + 1] - row1[s.i]) * s.f;
  return v0 + (v1 - v0) * a.f;
}

export interface BestAngle {
  twa: number;
  /** Speed made good straight upwind or downwind. */
  vmg: number;
}

function searchBest(polar: Polar, tws: number, from: number, to: number, sign: 1 | -1): BestAngle {
  let best: BestAngle = { twa: from, vmg: -Infinity };
  for (let twa = from; twa <= to; twa += 1) {
    const vmg = sign * polarSpeed(polar, twa, tws) * Math.cos((twa * Math.PI) / 180);
    if (vmg > best.vmg) best = { twa, vmg };
  }
  return best;
}

export function bestUpwind(polar: Polar, tws: number): BestAngle {
  return searchBest(polar, tws, 30, 89, 1);
}

export function bestDownwind(polar: Polar, tws: number): BestAngle {
  return searchBest(polar, tws, 91, 180, -1);
}

export type SailMode = 'direct' | 'beat' | 'run';

export const LAY_TOLERANCE_DEG = 3;

export interface CourseSpeed {
  /** Speed made good along the course, in knots. */
  speed: number;
  /** direct = the boat can point at the mark; beat/run = it has to tack or gybe. */
  mode: SailMode;
  /** The wind angle the boat actually sails at. */
  sailTwa: number;
}

/**
 * Speed made good along a course at the given wind angle. When the course is
 * too close to the wind (or too deep downwind) to sail directly, this assumes
 * the boat zigzags at its best angle, which is slower along the course.
 */
export function courseSpeed(polar: Polar, twa: number, tws: number): CourseSpeed {
  const a = Math.min(180, Math.abs(twa));
  const direct = polarSpeed(polar, a, tws);
  const cos = Math.cos((a * Math.PI) / 180);
  if (tws <= 0) return { speed: 0, mode: 'direct', sailTwa: a };

  // A leg within a few degrees of close-hauled (or of the best downwind angle)
  // counts as sailable, so suggested tack points do not flicker between modes.
  const up = bestUpwind(polar, tws);
  if (a < up.twa - LAY_TOLERANCE_DEG) {
    const beating = up.vmg / cos;
    if (beating > direct) return { speed: beating, mode: 'beat', sailTwa: up.twa };
  } else if (a < up.twa) {
    return { speed: polarSpeed(polar, up.twa, tws), mode: 'direct', sailTwa: up.twa };
  }
  const down = bestDownwind(polar, tws);
  if (a > down.twa + LAY_TOLERANCE_DEG) {
    const running = down.vmg / -cos;
    if (running > direct * 1.02) return { speed: running, mode: 'run', sailTwa: down.twa };
  }
  return { speed: direct, mode: 'direct', sailTwa: a };
}

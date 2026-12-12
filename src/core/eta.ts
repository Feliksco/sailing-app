// Passage plan: walk the route through the forecast wind and work out when
// the boat reaches each mark.

import { angleDiff, bearingDeg, distanceNm, interpolate, type LatLon } from './geo';
import { courseSpeed, polarSpeed, type Polar, type SailMode } from './polar';
import type { Wind } from './wind';

export type LegMode = SailMode | 'motor' | 'average';
export type Tack = 'port' | 'starboard';

export interface Performance {
  /** How fast the boat is going right now compared with the speed model. */
  live: number;
  /** The same ratio averaged over many hours of sailing. */
  longTerm: number;
  /** When the live figure was last updated (epoch ms), or 0 if never. */
  updatedAt: number;
}

export const DEFAULT_PERFORMANCE: Performance = { live: 0.9, longTerm: 0.9, updatedAt: 0 };

const PERF_MIN = 0.4;
const PERF_MAX = 1.3;
const LIVE_TAU_MS = 4 * 60_000;
const LONG_TAU_MS = 3 * 3600_000;
/** How long today's form is expected to last before the long-term average takes over. */
const LIVE_FADE_MS = 2 * 3600_000;

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Learn from one GPS fix: compare actual speed with what the model expects for
 * this wind. Fixes that look like motoring or drifting are ignored.
 */
export function updatePerformance(
  perf: Performance,
  fix: { sogKn: number; cogDeg: number | null; t: number },
  wind: Wind | null,
  polar: Polar,
  dtMs: number,
): Performance {
  if (!wind || fix.cogDeg == null || fix.sogKn < 0.7 || dtMs <= 0) return perf;
  const expected = polarSpeed(polar, angleDiff(wind.dirDeg, fix.cogDeg), wind.speedKn);
  if (expected < 1) return perf;
  const ratio = fix.sogKn / expected;
  if (ratio < 0.3 || ratio > 1.6) return perf;
  const dt = Math.min(dtMs, 60_000);
  const stale = perf.updatedAt === 0 || fix.t - perf.updatedAt > 30 * 60_000;
  const aLive = stale ? 0.5 : 1 - Math.exp(-dt / LIVE_TAU_MS);
  const aLong = 1 - Math.exp(-dt / LONG_TAU_MS);
  return {
    live: clamp(perf.live + (ratio - perf.live) * aLive, PERF_MIN, PERF_MAX),
    longTerm: clamp(perf.longTerm + (ratio - perf.longTerm) * aLong, PERF_MIN, PERF_MAX),
    updatedAt: fix.t,
  };
}

/** Performance to assume some time into the future. */
export function performanceAt(perf: Performance, now: number, t: number): number {
  const liveIsFresh = perf.updatedAt > 0 && now - perf.updatedAt < 20 * 60_000;
  if (!liveIsFresh) return perf.longTerm;
  const fade = Math.exp(-Math.max(0, t - now) / LIVE_FADE_MS);
  return perf.longTerm + (perf.live - perf.longTerm) * fade;
}

export interface PlanMark extends LatLon {
  id: string;
  name: string;
}

export interface LegPlan {
  markId: string;
  name: string;
  distNm: number;
  bearing: number;
  /** Wind at the start of the leg, if known. */
  wind: Wind | null;
  /** Unsigned wind angle to the course at the start of the leg. */
  twa: number | null;
  /** Which side the wind is on if the boat sails straight down the leg. */
  tack: Tack | null;
  mode: LegMode;
  /** Average speed made good over the leg. */
  speedKn: number | null;
  durationMs: number | null;
  /** Arrival time at the mark, epoch ms. */
  eta: number | null;
}

export interface Plan {
  legs: LegPlan[];
  totalNm: number;
  eta: number | null;
  /** wind = wind and boat model; average = recent average speed only. */
  basis: 'wind' | 'average' | 'none';
}

export interface PlanInput {
  start: LatLon;
  startTime: number;
  marks: PlanMark[];
  windAt: (pos: LatLon, t: number) => Wind | null;
  polar: Polar;
  perf: Performance;
  motor: { enabled: boolean; belowKn: number; speedKn: number };
  /** Recent average speed over ground, used when there is no wind data. */
  averageSogKn: number | null;
}

const MIN_SPEED_KN = 0.3;

export function tackFor(windDir: number, heading: number): Tack {
  // Wind over the starboard (right-hand) side means starboard tack.
  return angleDiff(windDir, heading) >= 0 ? 'starboard' : 'port';
}

export function planRoute(input: PlanInput): Plan {
  const { marks, polar, perf, motor } = input;
  const legs: LegPlan[] = [];
  let from = input.start;
  let t: number | null = input.startTime;
  let totalNm = 0;
  let usedWind = false;
  let usedAverage = false;

  for (const mark of marks) {
    const distNm = distanceNm(from, mark);
    const bearing = bearingDeg(from, mark);
    totalNm += distNm;
    const startWind = t != null ? input.windAt(from, t) : null;
    const leg: LegPlan = {
      markId: mark.id,
      name: mark.name,
      distNm,
      bearing,
      wind: startWind,
      twa: startWind ? Math.abs(angleDiff(startWind.dirDeg, bearing)) : null,
      tack: startWind ? tackFor(startWind.dirDeg, bearing) : null,
      mode: 'average',
      speedKn: null,
      durationMs: null,
      eta: null,
    };

    if (t != null) {
      const steps = Math.min(240, Math.max(1, Math.ceil(distNm / 0.5)));
      const stepNm = distNm / steps;
      const legStart: number = t;
      const modeNm: Record<LegMode, number> = { direct: 0, beat: 0, run: 0, motor: 0, average: 0 };
      let clock: number | null = legStart;
      for (let i = 0; i < steps && clock != null; i++) {
        const pos = interpolate(from, mark, (i + 0.5) / steps);
        const wind = input.windAt(pos, clock);
        let speed: number | null = null;
        let mode: LegMode = 'average';
        if (wind) {
          const cs = courseSpeed(polar, angleDiff(wind.dirDeg, bearing), wind.speedKn);
          speed = cs.speed * performanceAt(perf, input.startTime, clock);
          mode = cs.mode;
          if (motor.enabled && speed < motor.belowKn) {
            speed = motor.speedKn;
            mode = 'motor';
          }
          usedWind = true;
        } else if (input.averageSogKn != null && input.averageSogKn >= MIN_SPEED_KN) {
          speed = input.averageSogKn;
          usedAverage = true;
        }
        if (speed == null) {
          clock = null;
          break;
        }
        modeNm[mode] += stepNm;
        clock += (stepNm / Math.max(MIN_SPEED_KN, speed)) * 3600_000;
      }
      if (clock != null) {
        leg.durationMs = clock - legStart;
        leg.eta = clock;
        leg.speedKn = leg.durationMs > 0 ? distNm / (leg.durationMs / 3600_000) : null;
        leg.mode = (Object.keys(modeNm) as LegMode[]).reduce((a, b) => (modeNm[b] > modeNm[a] ? b : a));
      }
      t = clock;
    }
    legs.push(leg);
    from = mark;
  }

  return {
    legs,
    totalNm,
    eta: marks.length > 0 ? t : null,
    basis: t == null || marks.length === 0 ? 'none' : usedWind ? 'wind' : usedAverage ? 'average' : 'none',
  };
}

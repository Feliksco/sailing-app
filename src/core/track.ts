// GPS fixes → smoothed speed and course, a track line, and speed history.

import { bearingDeg, distanceNm, type LatLon } from './geo';

export interface RawFix extends LatLon {
  /** Epoch ms. */
  t: number;
  /** Metres, 68% confidence. */
  accuracy: number | null;
  /** Metres per second from the GPS, if it reports one. */
  speedMps: number | null;
  /** Degrees true from the GPS, if it reports one. */
  bearing: number | null;
}

export interface Fix extends LatLon {
  t: number;
  sogKn: number;
  cogDeg: number | null;
  accuracy: number | null;
}

export const MPS_TO_KN = 1.943844;
const MAX_ACCURACY_M = 60;
const MAX_PLAUSIBLE_KN = 40;

/**
 * Turn a raw GPS reading into a usable fix, or null if it should be dropped.
 * Speed and course come from the GPS when it reports them (it measures speed
 * by Doppler, which is steadier than differencing positions).
 */
export function toFix(raw: RawFix, prev: Fix | null): Fix | null {
  if (raw.accuracy != null && raw.accuracy > MAX_ACCURACY_M) return null;
  if (prev && raw.t <= prev.t) return null;

  let sogKn: number | null = raw.speedMps != null && raw.speedMps >= 0 ? raw.speedMps * MPS_TO_KN : null;
  let cogDeg: number | null = raw.bearing != null && raw.bearing >= 0 ? raw.bearing : null;

  if (prev) {
    const dtH = (raw.t - prev.t) / 3600_000;
    const d = distanceNm(prev, raw);
    if (sogKn == null && dtH > 0) sogKn = d / dtH;
    // Below about half a knot the GPS course is noise.
    if (cogDeg == null || (sogKn ?? 0) < 0.5) cogDeg = d > 0.005 ? bearingDeg(prev, raw) : prev.cogDeg;
  }
  if (sogKn == null) sogKn = 0;
  if (sogKn > MAX_PLAUSIBLE_KN) return null;
  return { lat: raw.lat, lon: raw.lon, t: raw.t, sogKn, cogDeg, accuracy: raw.accuracy };
}

/** One point per interval for the speed chart and averages. */
export interface SpeedBucket {
  /** Start of the interval, epoch ms. */
  t: number;
  /** Mean speed over ground in the interval. */
  kn: number;
  n: number;
}

export const BUCKET_MS = 60_000;
const HISTORY_BUCKETS = 6 * 60;

export function addToHistory(history: SpeedBucket[], fix: Fix): SpeedBucket[] {
  const t = Math.floor(fix.t / BUCKET_MS) * BUCKET_MS;
  const last = history[history.length - 1];
  if (last && last.t === t) {
    const n = last.n + 1;
    return [...history.slice(0, -1), { t, kn: last.kn + (fix.sogKn - last.kn) / n, n }];
  }
  const next = [...history, { t, kn: fix.sogKn, n: 1 }];
  return next.length > HISTORY_BUCKETS ? next.slice(next.length - HISTORY_BUCKETS) : next;
}

/** Mean speed over the last `windowMs`, or null if there is no data in that window. */
export function averageSog(history: SpeedBucket[], now: number, windowMs: number): number | null {
  let sum = 0;
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].t < now - windowMs) break;
    sum += history[i].kn * history[i].n;
    n += history[i].n;
  }
  return n > 0 ? sum / n : null;
}

/**
 * Speed to plan with when there is no wind data: mostly the last few minutes,
 * steadied by the last half hour.
 */
export function planningSog(history: SpeedBucket[], now: number): number | null {
  const recent = averageSog(history, now, 5 * 60_000);
  const longer = averageSog(history, now, 30 * 60_000);
  if (recent == null) return longer;
  if (longer == null) return recent;
  return recent * 0.7 + longer * 0.3;
}

/** Track line points as [lat, lon, epoch ms]. */
export type TrackPoint = [number, number, number];

const TRACK_MIN_NM = 0.008; // about 15 m
const TRACK_MAX_GAP_MS = 60_000;
const TRACK_MAX_POINTS = 20_000;

/** Append to the track only when the boat has moved or a minute has passed. */
export function addToTrack(track: TrackPoint[], fix: Fix): TrackPoint[] {
  const last = track[track.length - 1];
  if (last) {
    const moved = distanceNm({ lat: last[0], lon: last[1] }, fix);
    if (moved < TRACK_MIN_NM && fix.t - last[2] < TRACK_MAX_GAP_MS) return track;
    if (moved < 0.002) return track;
  }
  const next = [...track, [fix.lat, fix.lon, fix.t] as TrackPoint];
  // Thin out the oldest half when the track gets very long.
  if (next.length > TRACK_MAX_POINTS) {
    const half = Math.floor(next.length / 2);
    return [...next.slice(0, half).filter((_, i) => i % 2 === 0), ...next.slice(half)];
  }
  return next;
}

export function trackLengthNm(track: TrackPoint[]): number {
  let nm = 0;
  for (let i = 1; i < track.length; i++) {
    nm += distanceNm({ lat: track[i - 1][0], lon: track[i - 1][1] }, { lat: track[i][0], lon: track[i][1] });
  }
  return nm;
}

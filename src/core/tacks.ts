// Suggest where to tack (or gybe) on a leg the boat cannot sail in a straight line.

import { angleDiff, bearingDeg, fromLocal, norm360, toLocal, type LatLon } from './geo';

const RAD = Math.PI / 180;

function unit(bearing: number): { x: number; y: number } {
  return { x: Math.sin(bearing * RAD), y: Math.cos(bearing * RAD) };
}

/**
 * Zigzag from `from` to `to` using two headings either side of an axis.
 * Returns the turning points only (never the two ends); an empty list means
 * the leg can be sailed directly. `turns` is rounded up to an odd number so
 * the boat finishes on the opposite board to the one it started on.
 *
 * It knows nothing about land, depth or traffic: check every point on the chart.
 */
export function zigzag(from: LatLon, to: LatLon, axisBearing: number, halfAngle: number, turns: number): LatLon[] {
  const off = angleDiff(bearingDeg(from, to), axisBearing);
  if (Math.abs(off) >= halfAngle - 0.5) return [];

  const d = toLocal(from, to);
  const e1 = unit(axisBearing + halfAngle);
  const e2 = unit(axisBearing - halfAngle);
  // Solve d = a·e1 + b·e2.
  const det = e1.x * e2.y - e1.y * e2.x;
  const a = (d.x * e2.y - d.y * e2.x) / det;
  const b = (e1.x * d.y - e1.y * d.x) / det;
  if (a <= 0 || b <= 0) return [];

  const cycles = Math.max(1, Math.ceil((Math.max(1, turns) + 1) / 2));
  // Sail the longer board first: it keeps the boat closer to the direct line.
  const first = a >= b ? { e: e1, len: a / cycles } : { e: e2, len: b / cycles };
  const out: LatLon[] = [];
  for (let k = 0; k < cycles; k++) {
    const base = { x: (d.x * k) / cycles, y: (d.y * k) / cycles };
    if (k > 0) out.push(fromLocal(from, base));
    out.push(fromLocal(from, { x: base.x + first.e.x * first.len, y: base.y + first.e.y * first.len }));
  }
  return out;
}

/** Tack points for an upwind leg. `windDir` is where the wind comes from. */
export function suggestTacks(from: LatLon, to: LatLon, windDir: number, upwindTwa: number, turns: number): LatLon[] {
  return zigzag(from, to, windDir, upwindTwa, turns);
}

/** Gybe points for a leg that is too deep downwind to sail efficiently. */
export function suggestGybes(from: LatLon, to: LatLon, windDir: number, downwindTwa: number, turns: number): LatLon[] {
  return zigzag(from, to, norm360(windDir + 180), 180 - downwindTwa, turns);
}

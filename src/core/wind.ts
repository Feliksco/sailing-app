// Wind forecast: fetch from Open-Meteo, then look up wind at any place and time.

import { distanceNm, interpolate, norm360, type LatLon } from './geo';

export interface Wind {
  /** Knots. */
  speedKn: number;
  /** Direction the wind blows FROM, degrees true. */
  dirDeg: number;
  gustKn: number | null;
}

export interface WindSeries extends LatLon {
  /** Epoch milliseconds, ascending. */
  times: number[];
  speedKn: number[];
  dirDeg: number[];
  gustKn: Array<number | null>;
}

export interface WindField {
  fetchedAt: number;
  points: WindSeries[];
}

export interface ManualWind {
  speedKn: number;
  dirDeg: number;
  setAt: number;
}

/** A wind you typed in stops being trusted after this long. */
export const MANUAL_WIND_TTL_MS = 3 * 3600_000;

const RAD = Math.PI / 180;

function seriesAt(s: WindSeries, t: number): Wind | null {
  const n = s.times.length;
  if (n === 0) return null;
  // Do not extrapolate far beyond the forecast.
  if (t < s.times[0] - 3600_000 || t > s.times[n - 1] + 3600_000) return null;
  let i = 0;
  while (i < n - 2 && s.times[i + 1] < t) i++;
  const j = Math.min(i + 1, n - 1);
  const span = s.times[j] - s.times[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (t - s.times[i]) / span)) : 0;
  // Interpolate direction as a vector so 350° → 10° goes through north.
  const u = lerp(-s.speedKn[i] * Math.sin(s.dirDeg[i] * RAD), -s.speedKn[j] * Math.sin(s.dirDeg[j] * RAD), f);
  const v = lerp(-s.speedKn[i] * Math.cos(s.dirDeg[i] * RAD), -s.speedKn[j] * Math.cos(s.dirDeg[j] * RAD), f);
  const gi = s.gustKn[i];
  const gj = s.gustKn[j];
  return {
    speedKn: lerp(s.speedKn[i], s.speedKn[j], f),
    dirDeg: norm360(Math.atan2(-u, -v) / RAD),
    gustKn: gi != null && gj != null ? lerp(gi, gj, f) : null,
  };
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/** Forecast wind at a position and time, weighted towards the nearest forecast points. */
export function forecastAt(field: WindField | null, pos: LatLon, t: number): Wind | null {
  if (!field) return null;
  let u = 0;
  let v = 0;
  let speed = 0;
  let gust = 0;
  let gustWeight = 0;
  let total = 0;
  for (const p of field.points) {
    const w = seriesAt(p, t);
    if (!w) continue;
    const d = distanceNm(pos, p);
    const weight = 1 / (d * d + 0.25);
    u += weight * -Math.sin(w.dirDeg * RAD);
    v += weight * -Math.cos(w.dirDeg * RAD);
    speed += weight * w.speedKn;
    if (w.gustKn != null) {
      gust += weight * w.gustKn;
      gustWeight += weight;
    }
    total += weight;
  }
  if (total === 0) return null;
  return {
    speedKn: speed / total,
    dirDeg: norm360(Math.atan2(-u, -v) / RAD),
    gustKn: gustWeight > 0 ? gust / gustWeight : null,
  };
}

export function manualActive(manual: ManualWind | null, now: number): manual is ManualWind {
  return manual != null && now - manual.setAt < MANUAL_WIND_TTL_MS && now >= manual.setAt - 60_000;
}

/**
 * The wind to plan with. A wind you entered by hand wins over the forecast
 * until it expires; after that the forecast takes over again.
 */
export function windAt(field: WindField | null, manual: ManualWind | null, pos: LatLon, t: number): Wind | null {
  if (manual && t - manual.setAt < MANUAL_WIND_TTL_MS && t >= manual.setAt - 60_000) {
    return { speedKn: manual.speedKn, dirDeg: manual.dirDeg, gustKn: null };
  }
  return forecastAt(field, pos, t);
}

/** Places to ask the forecast for: the boat, every mark, and extra points on long legs. */
export function forecastPoints(path: LatLon[], maxPoints = 8, spacingNm = 12): LatLon[] {
  const out: LatLon[] = [];
  const add = (p: LatLon) => {
    if (!out.some((q) => distanceNm(p, q) < 2)) out.push(p);
  };
  for (let i = 0; i < path.length; i++) {
    add(path[i]);
    if (i + 1 < path.length) {
      const d = distanceNm(path[i], path[i + 1]);
      const extra = Math.floor(d / spacingNm);
      for (let k = 1; k <= extra; k++) add(interpolate(path[i], path[i + 1], k / (extra + 1)));
    }
  }
  if (out.length <= maxPoints) return out;
  // Too many: keep an even spread, always including both ends.
  const picked: LatLon[] = [];
  for (let k = 0; k < maxPoints; k++) picked.push(out[Math.round((k * (out.length - 1)) / (maxPoints - 1))]);
  return picked;
}

export function openMeteoUrl(points: LatLon[]): string {
  const params = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(3)).join(','),
    longitude: points.map((p) => p.lon.toFixed(3)).join(','),
    hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    wind_speed_unit: 'kn',
    timeformat: 'unixtime',
    timezone: 'UTC',
    forecast_days: '3',
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

interface OpenMeteoLocation {
  latitude: number;
  longitude: number;
  hourly?: {
    time?: number[];
    wind_speed_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
  };
}

/** Turn an Open-Meteo response (one location or several) into a wind field. */
export function parseOpenMeteo(json: unknown, requested: LatLon[], fetchedAt: number): WindField {
  const list = (Array.isArray(json) ? json : [json]) as OpenMeteoLocation[];
  const points: WindSeries[] = [];
  list.forEach((loc, idx) => {
    const h = loc?.hourly;
    if (!h?.time || !h.wind_speed_10m || !h.wind_direction_10m) return;
    const series: WindSeries = {
      // Use the position we asked for; the API snaps to its model grid.
      lat: requested[idx]?.lat ?? loc.latitude,
      lon: requested[idx]?.lon ?? loc.longitude,
      times: [],
      speedKn: [],
      dirDeg: [],
      gustKn: [],
    };
    for (let i = 0; i < h.time.length; i++) {
      const speed = h.wind_speed_10m[i];
      const dir = h.wind_direction_10m[i];
      if (speed == null || dir == null) continue;
      series.times.push(h.time[i] * 1000);
      series.speedKn.push(speed);
      series.dirDeg.push(dir);
      series.gustKn.push(h.wind_gusts_10m?.[i] ?? null);
    }
    if (series.times.length > 0) points.push(series);
  });
  if (points.length === 0) throw new Error('The forecast came back empty');
  return { fetchedAt, points };
}

export async function fetchWind(points: LatLon[], now: number): Promise<WindField> {
  const res = await fetch(openMeteoUrl(points));
  if (!res.ok) throw new Error(`Forecast service answered ${res.status}`);
  return parseOpenMeteo(await res.json(), points, now);
}

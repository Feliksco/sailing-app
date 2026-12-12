// Spherical navigation maths. Distances are nautical miles, angles are degrees true.

export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_NM = 3440.065;
const RAD = Math.PI / 180;

export function norm360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed smallest angle a - b, in the range (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = norm360(a - b);
  return d > 180 ? d - 360 : d;
}

export function distanceNm(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle bearing from a to b. */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = a.lat * RAD;
  const φ2 = b.lat * RAD;
  const Δλ = (b.lon - a.lon) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return norm360(Math.atan2(y, x) / RAD);
}

export function destination(from: LatLon, bearing: number, distNm: number): LatLon {
  const δ = distNm / EARTH_RADIUS_NM;
  const θ = bearing * RAD;
  const φ1 = from.lat * RAD;
  const λ1 = from.lon * RAD;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 =
    λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: φ2 / RAD, lon: norm360(λ2 / RAD + 180) - 180 };
}

/** Point a fraction of the way from a to b (fine for the short legs this app handles). */
export function interpolate(a: LatLon, b: LatLon, f: number): LatLon {
  return destination(a, bearingDeg(a, b), distanceNm(a, b) * f);
}

/** Flat-earth offset of p from origin in nautical miles: x east, y north. */
export function toLocal(origin: LatLon, p: LatLon): { x: number; y: number } {
  return {
    x: angleDiff(p.lon, origin.lon) * 60 * Math.cos(origin.lat * RAD),
    y: (p.lat - origin.lat) * 60,
  };
}

export function fromLocal(origin: LatLon, v: { x: number; y: number }): LatLon {
  return {
    lat: origin.lat + v.y / 60,
    lon: origin.lon + v.x / (60 * Math.cos(origin.lat * RAD)),
  };
}

/**
 * How far along the leg start→end the point p has progressed (nm), and how far
 * off to the side it is. Negative along-track means p is behind the start.
 */
export function trackProgress(start: LatLon, end: LatLon, p: LatLon): { alongNm: number; crossNm: number } {
  const e = toLocal(start, end);
  const q = toLocal(start, p);
  const len = Math.hypot(e.x, e.y);
  if (len === 0) return { alongNm: 0, crossNm: Math.hypot(q.x, q.y) };
  return {
    alongNm: (q.x * e.x + q.y * e.y) / len,
    crossNm: (q.x * e.y - q.y * e.x) / len,
  };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function compassPoint(deg: number): string {
  return COMPASS[Math.round(norm360(deg) / 22.5) % 16];
}

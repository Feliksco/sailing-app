import { describe, expect, it } from 'vitest';
import { forecastAt, forecastPoints, MANUAL_WIND_TTL_MS, openMeteoUrl, parseOpenMeteo, windAt, type WindField } from '../src/core/wind';
import { destination, distanceNm } from '../src/core/geo';

const here = { lat: -33.85, lon: 151.3 };
const T0 = Date.UTC(2026, 11, 12, 0, 0, 0);
const HOUR = 3600_000;

function field(dirs: number[], speeds: number[], at = here): WindField {
  return {
    fetchedAt: T0,
    points: [{ ...at, times: dirs.map((_, i) => T0 + i * HOUR), speedKn: speeds, dirDeg: dirs, gustKn: speeds.map((s) => s * 1.4) }],
  };
}

describe('wind', () => {
  it('interpolates speed in time', () => {
    const w = forecastAt(field([200, 200], [10, 20]), here, T0 + HOUR / 2)!;
    expect(w.speedKn).toBeCloseTo(15, 5);
    expect(w.dirDeg).toBeCloseTo(200, 3);
    expect(w.gustKn).toBeCloseTo(21, 5);
  });

  it('interpolates direction through north, not the long way round', () => {
    const w = forecastAt(field([350, 10], [12, 12]), here, T0 + HOUR / 2)!;
    expect(Math.min(w.dirDeg, 360 - w.dirDeg)).toBeLessThan(1);
  });

  it('returns nothing outside the forecast period', () => {
    const f = field([200, 200], [10, 10]);
    expect(forecastAt(f, here, T0 + 5 * HOUR)).toBeNull();
    expect(forecastAt(f, here, T0 - 5 * HOUR)).toBeNull();
    expect(forecastAt(null, here, T0)).toBeNull();
  });

  it('weights towards the nearest forecast point', () => {
    const far = destination(here, 90, 20);
    const f: WindField = { fetchedAt: T0, points: [...field([180, 180], [10, 10]).points, ...field([180, 180], [20, 20], far).points] };
    expect(forecastAt(f, here, T0)!.speedKn).toBeLessThan(10.1);
    expect(forecastAt(f, far, T0)!.speedKn).toBeGreaterThan(19.9);
    const mid = forecastAt(f, destination(here, 90, 10), T0)!.speedKn;
    expect(mid).toBeGreaterThan(14);
    expect(mid).toBeLessThan(16);
  });

  it('prefers a wind entered by hand until it expires', () => {
    const f = field([200, 200, 200, 200, 200], [10, 10, 10, 10, 10]);
    const manual = { speedKn: 18, dirDeg: 90, setAt: T0 };
    expect(windAt(f, manual, here, T0 + HOUR)!.speedKn).toBe(18);
    expect(windAt(f, manual, here, T0 + MANUAL_WIND_TTL_MS + 1000)!.speedKn).toBeCloseTo(10, 5);
    expect(windAt(null, manual, here, T0 + HOUR)!.dirDeg).toBe(90);
  });

  it('builds a forecast request in knots and UTC', () => {
    const url = new URL(openMeteoUrl([here, { lat: -33.9, lon: 151.4 }]));
    expect(url.hostname).toBe('api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('-33.850,-33.900');
    expect(url.searchParams.get('longitude')).toBe('151.300,151.400');
    expect(url.searchParams.get('wind_speed_unit')).toBe('kn');
    expect(url.searchParams.get('timeformat')).toBe('unixtime');
  });

  it('parses a single-location response and skips gaps', () => {
    const json = {
      latitude: -33.875,
      longitude: 151.25,
      hourly: { time: [T0 / 1000, T0 / 1000 + 3600, T0 / 1000 + 7200], wind_speed_10m: [12.1, null, 14], wind_direction_10m: [220, 230, 240], wind_gusts_10m: [18, 19, null] },
    };
    const f = parseOpenMeteo(json, [here], T0);
    expect(f.points).toHaveLength(1);
    expect(f.points[0].lat).toBe(here.lat);
    expect(f.points[0].times).toEqual([T0, T0 + 2 * HOUR]);
    expect(f.points[0].gustKn).toEqual([18, null]);
  });

  it('parses a multi-location response', () => {
    const one = { latitude: 0, longitude: 0, hourly: { time: [T0 / 1000], wind_speed_10m: [5], wind_direction_10m: [90], wind_gusts_10m: [7] } };
    expect(parseOpenMeteo([one, one], [here, here], T0).points).toHaveLength(2);
  });

  it('rejects an empty response', () => {
    expect(() => parseOpenMeteo({ error: true, reason: 'bad' }, [here], T0)).toThrow();
  });

  it('adds forecast points along long legs and caps the count', () => {
    const far = destination(here, 45, 60);
    const pts = forecastPoints([here, far]);
    expect(pts.length).toBeGreaterThan(2);
    expect(pts.length).toBeLessThanOrEqual(8);
    expect(distanceNm(pts[0], here)).toBeLessThan(0.01);
    expect(distanceNm(pts[pts.length - 1], far)).toBeLessThan(0.01);
    expect(forecastPoints([here, destination(here, 45, 0.5)])).toHaveLength(1);
  });
});

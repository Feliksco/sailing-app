import { describe, expect, it } from 'vitest';
import { seriesNewestFirst } from '../src/core/station';
import { fetchWind, forecastAt } from '../src/core/wind';

const sydney = { lat: -33.85, lon: 151.27 };
const auckland = { lat: -36.84, lon: 174.8 };
const HEADERS = { 'User-Agent': 'PassageSailingApp/0.1 (service check)' };

function tile(lat: number, lon: number, z: number): { x: number; y: number; z: number } {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  return { z, x: Math.floor(((lon + 180) / 360) * n), y: Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n) };
}

async function expectImage(url: string): Promise<void> {
  const res = await fetch(url, { headers: HEADERS });
  expect(res.status, url).toBe(200);
  expect(res.headers.get('content-type') ?? '', url).toMatch(/^image\//);
  expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(100);
}

describe('live services', () => {
  it('forecast for several places parses into a usable wind field', async () => {
    const now = Date.now();
    const field = await fetchWind([sydney, auckland], now);
    expect(field.points).toHaveLength(2);
    for (const p of field.points) {
      expect(p.times.length).toBeGreaterThanOrEqual(48);
      expect(p.times[0]).toBeLessThanOrEqual(now);
      expect(p.times[p.times.length - 1]).toBeGreaterThan(now + 24 * 3600_000);
      for (const s of p.speedKn) expect(s).toBeGreaterThanOrEqual(0);
      for (const s of p.speedKn) expect(s).toBeLessThan(120);
      for (const d of p.dirDeg) expect(d).toBeGreaterThanOrEqual(0);
      for (const d of p.dirDeg) expect(d).toBeLessThanOrEqual(360);
    }
    const here = forecastAt(field, sydney, now);
    expect(here).not.toBeNull();
    expect(here!.gustKn).not.toBeNull();
  });

  it('forecast for a single place parses too', async () => {
    const field = await fetchWind([sydney], Date.now());
    expect(field.points).toHaveLength(1);
    expect(forecastAt(field, sydney, Date.now())).not.toBeNull();
  });

  it('yacht club weather station file has the shape the app reads', async () => {
    const res = await fetch('https://www.morningtonyc.com.au/weathercam/data/wind_spd_actuals_last60.json', { headers: HEADERS });
    expect(res.status).toBe(200);
    const series = seriesNewestFirst(await res.json());
    expect(series).toHaveLength(60);
    const values = series.filter((v): v is number => v != null);
    expect(values.length).toBeGreaterThan(30);
    for (const v of values) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of values) expect(v).toBeLessThan(150);
  });

  it('OpenStreetMap tiles load', async () => {
    const t = tile(sydney.lat, sydney.lon, 14);
    await expectImage(`https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`);
  });

  it('OpenSeaMap sea mark tiles load', async () => {
    const t = tile(sydney.lat, sydney.lon, 14);
    await expectImage(`https://tiles.openseamap.org/seamark/${t.z}/${t.x}/${t.y}.png`);
  });

  it('satellite tiles load at zoom 17', async () => {
    const t = tile(sydney.lat, sydney.lon, 17);
    await expectImage(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${t.z}/${t.y}/${t.x}`);
  });

  for (const z of [10, 13]) {
    it(`depth tiles at zoom ${z} load`, async () => {
      for (const place of [sydney, auckland]) {
        const t = tile(place.lat, place.lon, z);
        await expectImage(`https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/${t.z}/${t.y}/${t.x}`);
      }
    });
  }
});

// Fetches Mornington Yacht Club's weather station files. Used with the club's
// permission. The club's server only answers web pages on its own site, so the
// Android app asks through the phone's own networking instead of the web view.

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { buildReport, isEmpty, type StationReport } from '../core/station';

const BASE = 'https://www.morningtonyc.com.au/weathercam/data/';

export const STATION = {
  name: 'Mornington Yacht Club',
  page: 'https://www.morningtonyc.net.au/weathercam.html',
  warnings: 'https://www.bom.gov.au/marine/lite/warning/IDV20600.shtml',
  /** YouTube id of the club's live harbour camera. */
  camera: 'VxR1a_girUY',
} as const;

export interface StationSnapshot {
  report: StationReport;
  /** When the station last wrote its files (epoch ms), if the server said. */
  updatedAt: number | null;
}

interface FileResult {
  json: unknown;
  modified: number | null;
}

function parseDate(value: string | null | undefined): number | null {
  const t = value ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? t : null;
}

async function getFile(name: string): Promise<FileResult> {
  const url = `${BASE}${name}?_=${Date.now()}`;
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, responseType: 'json', connectTimeout: 10_000, readTimeout: 10_000 });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const headers = (res.headers ?? {}) as Record<string, string>;
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'last-modified');
    return { json: typeof res.data === 'string' ? JSON.parse(res.data) : res.data, modified: parseDate(key ? headers[key] : null) };
  }
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { json: await res.json(), modified: parseDate(res.headers.get('last-modified')) };
}

export function stationError(e: unknown): string {
  if (!Capacitor.isNativePlatform()) return "The club's station readings only load in the Android app, not in a browser.";
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'No internet connection, so the station readings cannot load.';
  return `Could not reach the club's weather station (${e instanceof Error ? e.message : String(e)}).`;
}

export async function fetchStation(): Promise<StationSnapshot> {
  const [windSpeed, windAverages, windDir, pressure, temperature, general, maxWind] = await Promise.all([
    getFile('wind_spd_actuals_last60.json'),
    getFile('wind_spd_avgs_last60.json'),
    getFile('wind_dir_actuals_last60.json'),
    getFile('baro_sealevpress_actuals_last60.json'),
    getFile('temp_actuals_last60.json'),
    getFile('general_vals.json'),
    // Only refines one figure, so the page still works without it.
    getFile('corrected_wind_maxV3.json').catch(() => null),
  ]);
  const report = buildReport({
    windSpeed: windSpeed.json,
    windAverages: windAverages.json,
    windDir: windDir.json,
    pressure: pressure.json,
    temperature: temperature.json,
    general: general.json,
    maxWind: maxWind?.json ?? null,
  });
  if (isEmpty(report)) throw new Error('the station sent no readings');
  return { report, updatedAt: windSpeed.modified ?? windDir.modified ?? general.modified };
}

// App state, kept in one place and saved to the phone so a restart loses nothing.

import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_PERFORMANCE, type Performance, type Plan } from '../core/eta';
import type { LatLon } from '../core/geo';
import { EMPTY_ROUTE, type Route } from '../core/route';
import type { Fix, SpeedBucket, TrackPoint } from '../core/track';
import type { ManualWind, WindField } from '../core/wind';

export type BaseLayer = 'chart' | 'depth' | 'satellite';
export type EditTool = 'tack' | 'destination';
/** Dark is the everyday look, light is for bright sun, night is red on black. */
export type Look = 'dark' | 'light' | 'night';

export interface Settings {
  boatLengthFt: number;
  /** How close counts as reaching a mark, in metres. */
  arrivalM: number;
  motorEnabled: boolean;
  motorBelowKn: number;
  motorSpeedKn: number;
  baseLayer: BaseLayer;
  seamarks: boolean;
  look: Look;
  keepAwake: boolean;
  /** The Bluetooth instrument sensor to reconnect to, if one has been chosen. */
  sensor: { id: string; name: string } | null;
}

export const DEFAULT_SETTINGS: Settings = {
  boatLengthFt: 34,
  arrivalM: 100,
  motorEnabled: false,
  motorBelowKn: 2.5,
  motorSpeedKn: 5,
  baseLayer: 'chart',
  seamarks: true,
  look: 'dark',
  keepAwake: true,
  sensor: null,
};

/** A value from the boat's instruments and when it arrived (epoch ms, real time). */
export interface Reading {
  value: number;
  t: number;
}

export interface Instruments {
  depth: Reading | null;
  /** Speed through the water, always positive. */
  waterSpeed: Reading | null;
  heel: Reading | null;
  waterTemp: Reading | null;
}

export const NO_INSTRUMENTS: Instruments = { depth: null, waterSpeed: null, heel: null, waterTemp: null };

/** A reading older than this is shown as missing rather than as current. */
export const READING_MAX_AGE_MS = 10_000;

export function fresh(r: Reading | null, at: number = Date.now()): number | null {
  return r && at - r.t < READING_MAX_AGE_MS ? r.value : null;
}

export interface AppState {
  settings: Settings;
  route: Route;
  fix: Fix | null;
  /** Smoothed speed over ground for display. */
  sogKn: number;
  track: TrackPoint[];
  history: SpeedBucket[];
  perf: Performance;
  wind: WindField | null;
  windStatus: 'idle' | 'loading' | 'ok' | 'error';
  windError: string | null;
  manualWind: ManualWind | null;
  tracking: 'off' | 'starting' | 'on';
  gpsError: string | null;
  /** True when the problem is a refused location permission. */
  gpsDenied: boolean;
  instruments: Instruments;
  sensorStatus: 'off' | 'connecting' | 'connected' | 'reconnecting';
  sensorError: string | null;
  demo: boolean;
  editing: boolean;
  tool: EditTool;
  follow: boolean;
  plan: Plan;
  /** True when the plan starts at the boat; false when it starts at the first mark. */
  planFromBoat: boolean;
  now: number;
  mapCenter: LatLon | null;
}

const EMPTY_PLAN: Plan = { legs: [], totalNm: 0, eta: null, basis: 'none' };

const KEY = {
  settings: 'sail.settings',
  route: 'sail.route',
  perf: 'sail.perf',
  manualWind: 'sail.manualWind',
  wind: 'sail.wind',
  history: 'sail.history',
  track: 'sail.track',
  lastPos: 'sail.lastPos',
} as const;

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app still works, it just forgets on restart.
  }
}

/** Settings as saved, brought up to date with anything added or renamed since. */
export function readSettings(saved: Partial<Settings> & { night?: boolean }): Settings {
  const { night, ...rest } = saved;
  const settings = { ...DEFAULT_SETTINGS, ...rest };
  // Before there were three looks there was only a night switch.
  if (rest.look == null && night) settings.look = 'night';
  if (!['dark', 'light', 'night'].includes(settings.look)) settings.look = DEFAULT_SETTINGS.look;
  return settings;
}

function initialState(): AppState {
  return {
    settings: readSettings(load<Partial<Settings>>(KEY.settings, {})),
    route: load<Route>(KEY.route, EMPTY_ROUTE),
    fix: null,
    sogKn: 0,
    track: load<TrackPoint[]>(KEY.track, []),
    history: load<SpeedBucket[]>(KEY.history, []),
    perf: load<Performance>(KEY.perf, DEFAULT_PERFORMANCE),
    wind: load<WindField | null>(KEY.wind, null),
    windStatus: 'idle',
    windError: null,
    manualWind: load<ManualWind | null>(KEY.manualWind, null),
    tracking: 'off',
    gpsError: null,
    gpsDenied: false,
    instruments: NO_INSTRUMENTS,
    sensorStatus: 'off',
    sensorError: null,
    demo: false,
    editing: false,
    tool: 'destination',
    follow: true,
    plan: EMPTY_PLAN,
    planFromBoat: false,
    now: Date.now(),
    mapCenter: load<LatLon | null>(KEY.lastPos, null),
  };
}

let state: AppState = initialState();
const listeners = new Set<() => void>();
let lastSlowSave = 0;

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState>): void {
  const prev = state;
  state = { ...state, ...patch };
  persist(prev, state);
  listeners.forEach((fn) => fn());
}

function persist(prev: AppState, next: AppState): void {
  // Demo runs on a made-up clock; keep its data out of the real log.
  if (next.demo) {
    if (prev.settings !== next.settings) save(KEY.settings, next.settings);
    if (prev.route !== next.route) save(KEY.route, next.route);
    return;
  }
  if (prev.settings !== next.settings) save(KEY.settings, next.settings);
  if (prev.route !== next.route) save(KEY.route, next.route);
  if (prev.manualWind !== next.manualWind) save(KEY.manualWind, next.manualWind);
  if (prev.wind !== next.wind) save(KEY.wind, next.wind);
  // These change every second while sailing; write them at most every 15 s.
  const changedFast = prev.track !== next.track || prev.history !== next.history || prev.perf !== next.perf;
  const cleared = next.track.length === 0 && prev.track.length > 0;
  if (changedFast && (cleared || Date.now() - lastSlowSave > 15_000)) flush();
}

/** Write the fast-changing data now (also called when the app goes to the background). */
export function flush(): void {
  if (state.demo) return;
  lastSlowSave = Date.now();
  save(KEY.track, state.track);
  save(KEY.history, state.history);
  save(KEY.perf, state.perf);
  if (state.fix) save(KEY.lastPos, { lat: state.fix.lat, lon: state.fix.lon });
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Re-render a component when the selected part of the state changes. */
export function useStore<T>(select: (s: AppState) => T): T {
  const [value, setValue] = useState(() => select(state));
  useEffect(() => {
    const check = () => setValue(() => select(state));
    check();
    return subscribe(check);
  }, []);
  return value;
}

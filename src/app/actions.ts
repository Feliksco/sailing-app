// Everything the app can do: tracking, route editing, wind, replanning.

import { planRoute, updatePerformance, DEFAULT_PERFORMANCE, type Performance, type PlanMark } from '../core/eta';
import { angleDiff, bearingDeg, compassPoint, destination, distanceNm, type LatLon } from '../core/geo';
import { bestDownwind, bestUpwind, cruiserPolar, polarSpeed, type Polar } from '../core/polar';
import { parseSentence, SentenceBuffer, type BoatReadings } from '../core/nmea';
import { advance, EMPTY_ROUTE, insertionIndex, markName, newId, type Mark, type Route } from '../core/route';
import { suggestGybes, suggestTacks } from '../core/tacks';
import { addToHistory, addToTrack, planningSog, toFix, type RawFix, type SpeedBucket, type TrackPoint } from '../core/track';
import { fetchWind, forecastPoints, manualActive, windAt, type Wind } from '../core/wind';
import { alertUser, setKeepAwake, watchLocation, type LocationWatch } from '../platform/native';
import { chooseSensor, closeSensor, openSensor, sensorError } from '../platform/sensor';
import { now, resetClock, setClockRate } from './clock';
import { flush, getState, NO_INSTRUMENTS, setState, type Instruments, type Settings } from './store';

let polarCache: { lengthFt: number; polar: Polar } | null = null;

export function polar(): Polar {
  const lengthFt = getState().settings.boatLengthFt;
  if (!polarCache || polarCache.lengthFt !== lengthFt) polarCache = { lengthFt, polar: cruiserPolar(lengthFt) };
  return polarCache.polar;
}

export function currentWind(pos: LatLon | null = getState().fix, t: number = now()): Wind | null {
  const s = getState();
  const at = pos ?? s.route.marks[s.route.next] ?? s.mapCenter;
  return at ? windAt(s.wind, s.manualWind, at, t) : null;
}

// ---------- Planning ----------

export function replan(): void {
  const s = getState();
  const t = now();
  const marks: PlanMark[] = s.route.marks
    .map((m, i) => ({ id: m.id, name: markName(s.route, i), lat: m.lat, lon: m.lon }))
    .slice(s.route.next);
  // With no GPS fix yet, plan from the first mark so a route can be checked at home.
  const fromBoat = s.fix != null;
  const start: LatLon | null = s.fix ?? marks[0] ?? null;
  const planMarks = fromBoat ? marks : marks.slice(1);
  if (!start) {
    setState({ plan: { legs: [], totalNm: 0, eta: null, basis: 'none' }, planFromBoat: false, now: t });
    return;
  }
  const plan = planRoute({
    start,
    startTime: t,
    marks: planMarks,
    windAt: (pos, at) => windAt(s.wind, s.manualWind, pos, at),
    polar: polar(),
    perf: s.perf,
    motor: { enabled: s.settings.motorEnabled, belowKn: s.settings.motorBelowKn, speedKn: s.settings.motorSpeedKn },
    averageSogKn: planningSog(s.history, t),
  });
  setState({ plan, planFromBoat: fromBoat, now: t });
}

// ---------- GPS ----------

let watch: LocationWatch | null = null;
let lastReplan = 0;

function onFix(raw: RawFix): void {
  const s = getState();
  const fix = toFix(raw, s.fix);
  if (!fix) return;
  const dt = s.fix ? fix.t - s.fix.t : 0;
  const wind = windAt(s.wind, s.manualWind, fix, fix.t);
  const sogKn = s.fix && dt < 60_000 ? s.sogKn + (fix.sogKn - s.sogKn) * (1 - Math.exp(-dt / 6000)) : fix.sogKn;

  let route = s.route;
  if (route.marks.length > 0 && !route.legStart) route = { ...route, legStart: { lat: fix.lat, lon: fix.lon } };
  const advanced = advance(route, fix, s.settings.arrivalM / 1852);
  if (advanced.next !== route.next) announceReached(route, advanced, fix);

  setState({
    fix,
    sogKn,
    perf: updatePerformance(s.perf, fix, wind, polar(), dt),
    history: addToHistory(s.history, fix),
    track: addToTrack(s.track, fix),
    route: advanced,
    tracking: 'on',
    gpsError: null,
  });

  if (Date.now() - lastReplan > 2000 || advanced.next !== route.next) {
    lastReplan = Date.now();
    replan();
  }
  // The first fix tells us where to ask the forecast for.
  if (!s.fix) void refreshWindIfNeeded();
}

function announceReached(before: Route, after: Route, pos: LatLon): void {
  const reached = markName(before, after.next - 1);
  const nextMark = after.marks[after.next];
  if (!nextMark) {
    alertUser('You have arrived', `${reached} reached.`);
    return;
  }
  const brg = Math.round(bearingDeg(pos, nextMark)).toString().padStart(3, '0');
  const nm = distanceNm(pos, nextMark).toFixed(1);
  alertUser(`${reached} reached`, `Next: ${markName(after, after.next)}, ${brg}° for ${nm} nm.`);
}

export async function startTracking(): Promise<void> {
  if (getState().tracking !== 'off') return;
  if (getState().demo) stopDemo();
  // Drop a leftover fix so the new GPS session starts clean.
  setState({ tracking: 'starting', gpsError: null, gpsDenied: false, follow: true, fix: null, sogKn: 0 });
  try {
    watch = await watchLocation(onFix, (e) => setState({ gpsError: e.message, gpsDenied: e.kind === 'denied' }));
    if (getState().settings.keepAwake) void setKeepAwake(true);
  } catch (e) {
    setState({ tracking: 'off', gpsError: e instanceof Error ? e.message : 'Could not start GPS.' });
  }
}

export async function stopTracking(): Promise<void> {
  const w = watch;
  watch = null;
  setState({ tracking: 'off', sogKn: 0, gpsError: null, gpsDenied: false });
  flush();
  void setKeepAwake(false);
  try {
    await w?.stop();
  } catch {
    // Already stopped.
  }
}

// ---------- Route editing ----------

function setRoute(route: Route): void {
  setState({ route });
  replan();
  void refreshWindIfNeeded();
}

/** Set where you are going. With a route already plotted, this adds a further stop. */
export function addDestination(p: LatLon): void {
  const s = getState();
  const mark: Mark = { id: newId(), kind: 'mark', lat: p.lat, lon: p.lon };
  const arrived = s.route.marks.length > 0 && s.route.next >= s.route.marks.length;
  const base = arrived ? EMPTY_ROUTE : s.route;
  setRoute({
    marks: [...base.marks, mark],
    next: base.next,
    legStart: base.legStart ?? (s.fix ? { lat: s.fix.lat, lon: s.fix.lon } : null),
  });
  // Once a destination exists, the next taps are most likely tack points.
  setState({ tool: 'tack' });
}

export function addTackPoint(p: LatLon): void {
  const s = getState();
  if (s.route.marks.length === 0 || s.route.next >= s.route.marks.length) return addDestination(p);
  const at = insertionIndex(s.route, s.fix, p);
  const marks = [...s.route.marks];
  marks.splice(at, 0, { id: newId(), kind: 'tack', lat: p.lat, lon: p.lon });
  setRoute({ ...s.route, marks });
}

export function moveMark(id: string, p: LatLon): void {
  const s = getState();
  setRoute({ ...s.route, marks: s.route.marks.map((m) => (m.id === id ? { ...m, lat: p.lat, lon: p.lon } : m)) });
}

export function removeMark(id: string): void {
  const s = getState();
  const index = s.route.marks.findIndex((m) => m.id === id);
  if (index < 0) return;
  const marks = s.route.marks.filter((m) => m.id !== id);
  const next = index < s.route.next ? s.route.next - 1 : s.route.next;
  setRoute(marks.length === 0 ? EMPTY_ROUTE : { ...s.route, marks, next });
  if (marks.length === 0) setState({ tool: 'destination' });
}

/** Skip ahead (or back) and steer for this mark next. */
export function headFor(id: string): void {
  const s = getState();
  const index = s.route.marks.findIndex((m) => m.id === id);
  if (index < 0) return;
  setRoute({ ...s.route, next: index, legStart: s.fix ? { lat: s.fix.lat, lon: s.fix.lon } : s.route.legStart });
}

export function clearRoute(): void {
  setRoute(EMPTY_ROUTE);
  setState({ tool: 'destination' });
}

export function removeTackPoints(): void {
  const s = getState();
  const kept = s.route.marks.filter((m, i) => m.kind !== 'tack' || i < s.route.next);
  setRoute({ ...s.route, marks: kept });
}

/**
 * Replace a leg the boat cannot sail straight with tack (or gybe) points worked
 * out from the wind expected on that leg. Returns how many points were added.
 */
export function suggestTurns(markId: string, turns: number): number {
  const s = getState();
  const index = s.route.marks.findIndex((m) => m.id === markId);
  if (index < s.route.next) return 0;
  const to = s.route.marks[index];
  const from: LatLon | null = index > s.route.next ? s.route.marks[index - 1] : (s.fix ?? s.route.legStart);
  if (!from) return 0;
  const legIndex = index - s.route.next - (s.planFromBoat ? 0 : 1);
  const startTime = legIndex > 0 ? (s.plan.legs[legIndex - 1]?.eta ?? now()) : now();
  const wind = windAt(s.wind, s.manualWind, from, startTime);
  if (!wind) return 0;
  const offWind = Math.abs(angleDiff(wind.dirDeg, bearingDeg(from, to)));
  const points =
    offWind < 90
      ? suggestTacks(from, to, wind.dirDeg, bestUpwind(polar(), wind.speedKn).twa, turns)
      : suggestGybes(from, to, wind.dirDeg, bestDownwind(polar(), wind.speedKn).twa, turns);
  if (points.length === 0) return 0;
  const marks = [...s.route.marks];
  marks.splice(index, 0, ...points.map((p): Mark => ({ id: newId(), kind: 'tack', lat: p.lat, lon: p.lon })));
  setRoute({ ...s.route, marks });
  return points.length;
}

// ---------- Wind ----------

let windRequest = 0;

function windPath(): LatLon[] {
  const s = getState();
  const path: LatLon[] = [];
  if (s.fix) path.push(s.fix);
  path.push(...s.route.marks.slice(s.route.next));
  if (path.length === 0 && s.mapCenter && s.tracking !== 'off') path.push(s.mapCenter);
  return path;
}

export async function refreshWind(): Promise<void> {
  const points = forecastPoints(windPath());
  if (points.length === 0) return;
  const request = ++windRequest;
  setState({ windStatus: 'loading', windError: null });
  try {
    // The forecast is indexed by real time even in demo mode.
    const field = await fetchWind(points, Date.now());
    if (request !== windRequest) return;
    setState({ wind: field, windStatus: 'ok', windError: null });
  } catch (e) {
    if (request !== windRequest) return;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    setState({
      windStatus: 'error',
      windError: offline ? 'No connection. Using the last forecast.' : e instanceof Error ? e.message : 'Could not load the forecast.',
    });
  }
  replan();
}

const WIND_MAX_AGE_MS = 30 * 60_000;

/** Fetch a new forecast if the old one is stale or does not cover the route. */
export async function refreshWindIfNeeded(): Promise<void> {
  const s = getState();
  if (s.windStatus === 'loading') return;
  const path = windPath();
  if (path.length === 0) return;
  const fresh = s.wind != null && Date.now() - s.wind.fetchedAt < WIND_MAX_AGE_MS;
  const covered = s.wind != null && path.every((p) => s.wind!.points.some((q) => distanceNm(p, q) < 8));
  // After a failure, wait a few minutes rather than hammering the service.
  if (s.windStatus === 'error' && Date.now() - lastWindFailure < 3 * 60_000) return;
  if (fresh && covered) return;
  await refreshWind();
  if (getState().windStatus === 'error') lastWindFailure = Date.now();
}
let lastWindFailure = 0;

export function setManualWind(speedKn: number, dirDeg: number): void {
  setState({ manualWind: { speedKn, dirDeg, setAt: now() } });
  replan();
}

export function clearManualWind(): void {
  setState({ manualWind: null });
  replan();
}

/** One-line description of the wind in use, e.g. "14 kn SW". */
export function describeWind(w: Pick<Wind, "speedKn" | "dirDeg">): string {
  return `${Math.round(w.speedKn)} kn ${compassPoint(w.dirDeg)}`;
}

// ---------- Boat instruments over Bluetooth ----------

const sentences = new SentenceBuffer();
let pendingReadings: BoatReadings = {};
let readingsTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sensorSession = 0;
let sensorFailures = 0;

/** Take in NMEA text from any source. Readings reach the screen at most once a second. */
export function ingestNmea(text: string): void {
  for (const line of sentences.push(text)) {
    const readings = parseSentence(line);
    if (readings) pendingReadings = { ...pendingReadings, ...readings };
  }
  if (readingsTimer == null) readingsTimer = setTimeout(commitReadings, 1000);
}

function commitReadings(): void {
  readingsTimer = null;
  const r = pendingReadings;
  pendingReadings = {};
  const t = Date.now();
  const prev = getState().instruments;
  const next: Instruments = {
    // The sensor's own offset turns "below the transducer" into the depth it was set up to show.
    depth: r.depthM != null ? { value: r.depthM + (r.depthOffsetM ?? 0), t } : prev.depth,
    // The DST810 sends a minus sign on its Bluetooth link for a speed the boat's own
    // display shows as positive, so the size is shown and the sign dropped.
    waterSpeed: r.stwKn != null ? { value: Math.abs(r.stwKn), t } : prev.waterSpeed,
    heel: r.heelDeg != null ? { value: r.heelDeg, t } : prev.heel,
    waterTemp: r.waterTempC != null ? { value: r.waterTempC, t } : prev.waterTemp,
  };
  setState({ instruments: next });
}

async function connectSensor(): Promise<void> {
  const sensor = getState().settings.sensor;
  if (!sensor) return;
  const session = ++sensorSession;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  setState({ sensorStatus: getState().sensorStatus === 'reconnecting' ? 'reconnecting' : 'connecting' });
  let settled = false;
  const retry = (message: string | null) => {
    // A failed attempt can report twice (the link dropping, then the attempt failing).
    if (session !== sensorSession || !getState().settings.sensor) return;
    if (settled) {
      if (message) setState({ sensorError: message });
      return;
    }
    settled = true;
    sensorFailures++;
    setState({ sensorStatus: 'reconnecting', sensorError: message });
    // Out of range or powered down: keep trying quietly, less often once it has been a while.
    reconnectTimer = setTimeout(() => void connectSensor(), sensorFailures < 10 ? 15_000 : 60_000);
  };
  try {
    // While the demo runs its made-up boat, the real sensor is ignored.
    await openSensor(
      sensor.id,
      (text) => {
        if (!getState().demo) ingestNmea(text);
      },
      () => retry(null),
    );
    if (session !== sensorSession || settled) return;
    sensorFailures = 0;
    setState({ sensorStatus: 'connected', sensorError: null });
  } catch (e) {
    retry(sensorError(e) || null);
  }
}

/** Let the user pick a sensor from the phone's Bluetooth list, then connect to it. */
export async function pairSensor(showAll = false): Promise<void> {
  try {
    const device = await chooseSensor(showAll);
    await forgetSensor();
    updateSettings({ sensor: device });
    await connectSensor();
  } catch (e) {
    const message = sensorError(e);
    if (message) setState({ sensorError: message });
  }
}

export async function forgetSensor(): Promise<void> {
  const sensor = getState().settings.sensor;
  sensorSession++;
  sensorFailures = 0;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  setState({ sensorStatus: 'off', sensorError: null, instruments: NO_INSTRUMENTS });
  if (sensor) {
    updateSettings({ sensor: null });
    await closeSensor(sensor.id);
  }
}

// ---------- Settings and log ----------

export function updateSettings(patch: Partial<Settings>): void {
  const s = getState();
  setState({ settings: { ...s.settings, ...patch } });
  if (patch.keepAwake != null && s.tracking !== 'off') void setKeepAwake(patch.keepAwake);
  replan();
}

export function clearTrack(): void {
  setState({ track: [], history: [] });
  flush();
  replan();
}

export function resetPerformance(): void {
  setState({ perf: DEFAULT_PERFORMANCE });
  flush();
  replan();
}

// ---------- Demo: sail the route without leaving the sofa ----------

const DEMO_RATE = 20;
const DEMO_TICK_MS = 250;
let demoTimer: ReturnType<typeof setInterval> | null = null;
let demoSaved: { track: TrackPoint[]; history: SpeedBucket[]; perf: Performance } | null = null;
let demoBoat: { pos: LatLon; heading: number; board: 1 | -1 } | null = null;

export async function startDemo(): Promise<string | null> {
  const s0 = getState();
  if (s0.route.marks.length === 0) return 'Plot a route first, then run the demo.';
  if (s0.tracking !== 'off') await stopTracking();
  const s = getState();
  const first = s.route.marks[0];
  let start: LatLon = s.route.legStart ?? s.mapCenter ?? destination(first, 200, 4);
  if (distanceNm(start, first) < 0.5) start = destination(first, 200, 4);
  demoSaved = { track: s.track, history: s.history, perf: s.perf };
  demoBoat = { pos: start, heading: bearingDeg(start, first), board: 1 };
  setState({
    demo: true,
    tracking: 'on',
    fix: null,
    sogKn: 0,
    track: [],
    history: [],
    route: { ...s.route, next: 0, legStart: start },
    follow: true,
    gpsError: null,
    manualWind: manualActive(s.manualWind, Date.now()) ? s.manualWind : null,
  });
  setClockRate(DEMO_RATE);
  demoTimer = setInterval(demoTick, DEMO_TICK_MS);
  demoTick();
  return null;
}

function demoTick(): void {
  const s = getState();
  const boat = demoBoat;
  if (!boat) return;
  const t = now();
  const target = s.route.marks[s.route.next];
  if (!target) {
    // Arrived: stop sailing but leave the result on screen until the demo is closed.
    if (demoTimer) clearInterval(demoTimer);
    demoTimer = null;
    setState({ sogKn: 0 });
    return;
  }
  const wind = windAt(s.wind, s.manualWind, boat.pos, t);
  const toMark = bearingDeg(boat.pos, target);
  let heading = toMark;
  let speed = 5;
  if (wind) {
    const up = bestUpwind(polar(), wind.speedKn).twa;
    const off = angleDiff(toMark, wind.dirDeg);
    if (Math.abs(off) < up - 2) {
      // Cannot point at the mark: hold a board until the other one lays it.
      if (off > up * 0.9) boat.board = 1;
      else if (off < -up * 0.9) boat.board = -1;
      heading = wind.dirDeg + boat.board * up;
      const layOther = Math.abs(angleDiff(toMark, wind.dirDeg - boat.board * up));
      if (layOther < 3) boat.board = boat.board === 1 ? -1 : 1;
    } else {
      boat.board = off >= 0 ? 1 : -1;
    }
    const gust = 1 + 0.06 * Math.sin(t / 97_000) + 0.03 * Math.sin(t / 23_000);
    speed = Math.max(0.5, polarSpeed(polar(), angleDiff(wind.dirDeg, heading), wind.speedKn) * 0.86 * gust);
  }
  const stepNm = (speed * DEMO_TICK_MS * DEMO_RATE) / 3600_000;
  boat.pos = destination(boat.pos, heading, stepNm);
  boat.heading = heading;
  onFix({ lat: boat.pos.lat, lon: boat.pos.lon, t, accuracy: 4, speedMps: speed / 1.943844, bearing: ((heading % 360) + 360) % 360 });
  // Made-up instrument readings, sent through the same path as a real sensor.
  const heel = wind ? Math.sin((angleDiff(wind.dirDeg, heading) * Math.PI) / 180) * Math.min(22, wind.speedKn * 1.2) : 0;
  const depth = 14 + 6 * Math.sin(t / 400_000) + 2 * Math.sin(t / 53_000);
  ingestNmea(
    demoSentence('SDDPT,' + depth.toFixed(2) + ',0.00,140.00') +
      demoSentence('VMVHW,,,,,' + (speed * 0.97).toFixed(2) + ',N,,K') +
      demoSentence('YXXDR,A,0.5,D,PTCH,A,' + heel.toFixed(1) + ',D,ROLL') +
      demoSentence('YXMTW,19.4,C'),
  );
}

function demoSentence(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum ^= body.charCodeAt(i);
  return '$' + body + '*' + sum.toString(16).toUpperCase().padStart(2, '0') + '\r\n';
}

export function stopDemo(): void {
  if (demoTimer) clearInterval(demoTimer);
  demoTimer = null;
  demoBoat = null;
  if (!getState().demo) return;
  resetClock();
  pendingReadings = {};
  const saved = demoSaved;
  demoSaved = null;
  const s = getState();
  // Put everything back as it was: the demo ran on a made-up clock and position.
  setState({
    demo: false,
    tracking: 'off',
    fix: null,
    sogKn: 0,
    instruments: NO_INSTRUMENTS,
    track: saved?.track ?? [],
    history: saved?.history ?? [],
    perf: saved?.perf ?? DEFAULT_PERFORMANCE,
    route: { ...s.route, next: 0, legStart: null },
  });
  replan();
}

// ---------- Start-up ----------

export function init(): void {
  replan();
  void refreshWindIfNeeded();
  if (getState().settings.sensor) void connectSensor();
  setInterval(() => {
    replan();
  }, 5000);
  setInterval(() => {
    void refreshWindIfNeeded();
  }, 5 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else {
      replan();
      void refreshWindIfNeeded();
    }
  });
  window.addEventListener('online', () => void refreshWindIfNeeded());
}

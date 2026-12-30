// Readings from a shore weather station, as published by Mornington Yacht Club
// for its own weather page. Each "last 60 minutes" file looks like
//   {"data":[["Time","Knots"],[1,7.00],[2,4.28], ... [60,5.25]]}
// where row 1 is the newest minute and row 60 the oldest. general_vals.json has
// the same shape, with a numbered list of one-off values.

export interface StationFiles {
  windSpeed: unknown;
  /** Row N is the N-minute rolling average. */
  windAverages: unknown;
  windDir: unknown;
  pressure: unknown;
  temperature: unknown;
  general: unknown;
  /** Corrected direction for today's strongest gust; optional. */
  maxWind: unknown;
}

export interface StationReport {
  windKn: number | null;
  avg10Kn: number | null;
  avg20Kn: number | null;
  /** Direction the wind is coming from, with sensor glitches removed. */
  dirDeg: number | null;
  dirAvg5Deg: number | null;
  maxKn: number | null;
  maxDirDeg: number | null;
  /** Local time at the station, "HH:MM". */
  maxTime: string | null;
  pressureHpa: number | null;
  /** Change in pressure; positive is rising. */
  trend1hHpa: number | null;
  trend3hHpa: number | null;
  tempC: number | null;
  minTempC: number | null;
  maxTempC: number | null;
  /** Last hour, oldest first, one value a minute. */
  speedSeries: (number | null)[];
  dirSeries: (number | null)[];
}

// Where each value sits in general_vals.json.
const GENERAL = { maxKn: 5, maxDir: 6, maxStamp: 7, trend1h: 10, trend3h: 11, minTemp: 20, maxTemp: 21 } as const;

function rows(json: unknown): [number, unknown][] {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: [number, unknown][] = [];
  for (const row of data) {
    if (Array.isArray(row) && typeof row[0] === 'number' && Number.isInteger(row[0])) out.push([row[0], row[1]]);
  }
  return out;
}

function reading(v: unknown): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A "last 60 minutes" file as plain values, newest first (index 0 is one minute ago). */
export function seriesNewestFirst(json: unknown): (number | null)[] {
  const all = rows(json);
  const length = all.reduce((max, [n]) => (n >= 1 && n <= 240 ? Math.max(max, n) : max), 0);
  const out: (number | null)[] = new Array(length).fill(null);
  for (const [n, v] of all) if (n >= 1 && n <= length) out[n - 1] = reading(v);
  return out;
}

/** general_vals.json as a lookup from position to value. */
export function generalValues(json: unknown): Map<number, unknown> {
  return new Map(rows(json));
}

/** Average of compass bearings, which cannot be averaged like ordinary numbers. */
export function circularMean(degs: (number | null)[]): number | null {
  let sin = 0;
  let cos = 0;
  let n = 0;
  for (const d of degs) {
    if (d == null) continue;
    sin += Math.sin((d * Math.PI) / 180);
    cos += Math.cos((d * Math.PI) / 180);
    n++;
  }
  if (n === 0) return null;
  return ((Math.atan2(sin / n, cos / n) * 180) / Math.PI + 360) % 360;
}

const ZERO_TOLERANCE = 2;
const NORTH_BAND = 3;
const SUSTAINED_RUN = 4;

/**
 * The club's wind vane sometimes reports a false 0° in strong W/NW wind. This is
 * the club's own rule for its page: a zero is believed only if the last good
 * bearing was within 3° of north, or the zero lasts four minutes or more.
 * Otherwise the last good bearing is held. Takes and returns oldest first.
 */
export function correctZeroBug(oldestFirst: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = new Array(oldestFirst.length).fill(null);
  const isZero = (v: number | null) => v != null && Math.abs(v) <= ZERO_TOLERANCE;
  let lastValid: number | null = null;
  let i = 0;
  while (i < oldestFirst.length) {
    const v = oldestFirst[i];
    if (!isZero(v)) {
      out[i] = v;
      if (v != null) lastValid = v;
      i++;
      continue;
    }
    let j = i;
    while (j < oldestFirst.length && isZero(oldestFirst[j])) j++;
    const nearNorth = lastValid != null && (lastValid <= NORTH_BAND || lastValid >= 360 - NORTH_BAND);
    const genuine = j - i >= SUSTAINED_RUN || nearNorth || lastValid == null;
    for (let k = i; k < j; k++) out[k] = genuine ? oldestFirst[k] : lastValid;
    if (genuine) lastValid = oldestFirst[j - 1];
    i = j;
  }
  return out;
}

/** Bureau of Meteorology wind warning names. Null at 25 knots and under. */
export function windCategory(kn: number | null): string | null {
  if (kn == null) return null;
  if (kn >= 64) return 'Hurricane force';
  if (kn >= 48) return 'Storm force';
  if (kn >= 34) return 'Gale force';
  if (kn > 25) return 'Strong wind';
  return null;
}

/** "HH:MM" from the station's YYYYMMDDHHMMSS stamps. */
export function stampTime(raw: unknown): string | null {
  const s = String(raw ?? '');
  return /^\d{14}$/.test(s) ? `${s.slice(8, 10)}:${s.slice(10, 12)}` : null;
}

function bearing(v: unknown): number | null {
  const n = reading(v);
  return n != null && n >= 0 && n <= 360 ? n : null;
}

export function buildReport(files: StationFiles): StationReport {
  const speed = seriesNewestFirst(files.windSpeed);
  const averages = seriesNewestFirst(files.windAverages);
  const dirSeries = correctZeroBug(seriesNewestFirst(files.windDir).map(bearing).reverse());
  const general = generalValues(files.general);
  const maxStamp = general.get(GENERAL.maxStamp);

  // The station's own direction for the strongest gust can be the false zero;
  // the club publishes a corrected one alongside, matched by its time stamp.
  const corrected = files.maxWind as { max_wind_timestamp?: unknown; corrected_max_wind_direction?: unknown } | null;
  const nativeMaxDir = bearing(general.get(GENERAL.maxDir));
  const correctedMaxDir =
    corrected && String(corrected.max_wind_timestamp ?? '') === String(maxStamp ?? '-') ? bearing(corrected.corrected_max_wind_direction) : null;

  return {
    windKn: speed[0] ?? null,
    avg10Kn: averages[9] ?? null,
    avg20Kn: averages[19] ?? null,
    dirDeg: dirSeries[dirSeries.length - 1] ?? null,
    dirAvg5Deg: circularMean(dirSeries.slice(-5)),
    maxKn: reading(general.get(GENERAL.maxKn)),
    maxDirDeg: correctedMaxDir ?? (nativeMaxDir === 0 ? null : nativeMaxDir),
    maxTime: stampTime(maxStamp),
    pressureHpa: seriesNewestFirst(files.pressure)[0] ?? null,
    trend1hHpa: reading(general.get(GENERAL.trend1h)),
    trend3hHpa: reading(general.get(GENERAL.trend3h)),
    tempC: seriesNewestFirst(files.temperature)[0] ?? null,
    minTempC: reading(general.get(GENERAL.minTemp)),
    maxTempC: reading(general.get(GENERAL.maxTemp)),
    speedSeries: speed.slice().reverse(),
    dirSeries,
  };
}

/** True when the report has nothing in it worth showing. */
export function isEmpty(r: StationReport): boolean {
  return r.windKn == null && r.dirDeg == null && r.pressureHpa == null && r.tempC == null;
}

/** An arc of the compass, clockwise from `fromDeg` to `toDeg`. */
export interface Swing {
  fromDeg: number;
  toDeg: number;
  widthDeg: number;
  midDeg: number;
}

/** The narrowest arc of the compass that holds every bearing given. */
export function swing(degs: (number | null)[]): Swing | null {
  const sorted = degs.filter((d): d is number => d != null).map((d) => ((d % 360) + 360) % 360).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  // The arc starts just after the widest empty gap between neighbouring bearings.
  let gap = sorted[0] + 360 - sorted[sorted.length - 1];
  let start = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > gap) {
      gap = sorted[i] - sorted[i - 1];
      start = i;
    }
  }
  const fromDeg = sorted[start];
  const widthDeg = sorted.length === 1 ? 0 : 360 - gap;
  return { fromDeg, toDeg: (fromDeg + widthDeg) % 360, widthDeg, midDeg: (fromDeg + widthDeg / 2) % 360 };
}

export interface DirectionHistory {
  /** Where the wind came from across the whole hour, and across the last ten minutes. */
  hour: Swing;
  recent: Swing | null;
  /** Twelve five-minute averages, oldest first. Null where the station sent nothing. */
  fives: (number | null)[];
  /** Latest five-minute average. */
  nowDeg: number | null;
  /** How far the wind has swung over the hour: positive is clockwise (veered). Null without enough readings. */
  changeDeg: number | null;
  startDeg: number | null;
  endDeg: number | null;
}

const ENOUGH_FOR_A_TREND = 5;

/** Sums up an hour of wind bearings, one a minute and oldest first, for drawing. */
export function directionHistory(oldestFirst: (number | null)[]): DirectionHistory | null {
  const series = oldestFirst.slice(-60);
  const hour = swing(series);
  if (!hour) return null;
  const end = series.length;
  const fives = Array.from({ length: 12 }, (_, i) => {
    const to = end - (11 - i) * 5;
    return to <= 0 ? null : circularMean(series.slice(Math.max(0, to - 5), to));
  });
  const first = series.slice(0, 10);
  const last = series.slice(-10);
  const count = (list: (number | null)[]) => list.filter((v) => v != null).length;
  const comparable = series.length >= 30 && count(first) >= ENOUGH_FOR_A_TREND && count(last) >= ENOUGH_FOR_A_TREND;
  const startDeg = comparable ? circularMean(first) : null;
  const endDeg = comparable ? circularMean(last) : null;
  let changeDeg: number | null = null;
  if (startDeg != null && endDeg != null) {
    const d = (((endDeg - startDeg) % 360) + 360) % 360;
    changeDeg = d > 180 ? d - 360 : d;
  }
  return { hour, recent: swing(last), fives, nowDeg: fives[11], changeDeg, startDeg, endDeg };
}

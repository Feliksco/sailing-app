import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildReport, circularMean, correctZeroBug, directionHistory, swing, generalValues, isEmpty, seriesNewestFirst, stampTime, windCategory, type StationFiles } from '../src/core/station';

// Files as served by Mornington Yacht Club's weather station on 30 Dec 2026.
const file = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/station/${name}.json`, import.meta.url), 'utf8'));

const files = (): StationFiles => ({
  windSpeed: file('wind_spd_actuals_last60'),
  windAverages: file('wind_spd_avgs_last60'),
  windDir: file('wind_dir_actuals_last60'),
  pressure: file('baro_sealevpress_actuals_last60'),
  temperature: file('temp_actuals_last60'),
  general: file('general_vals'),
  maxWind: file('corrected_wind_maxV3'),
});

const series = (values: (number | string | null)[]) => ({ data: [['Time', 'Value'], ...values.map((v, i) => [i + 1, v])] });

describe('station files', () => {
  it('reads a last-60-minutes file newest first', () => {
    const s = seriesNewestFirst(file('wind_spd_actuals_last60'));
    expect(s).toHaveLength(60);
    expect(s[0]).toBe(7);
    expect(s[9]).toBe(4.28);
    expect(s[59]).toBe(3.5);
  });

  it('copes with missing rows, blanks and junk', () => {
    expect(seriesNewestFirst({ data: [['Time', 'Knots'], [1, 5], [3, '--'], [4, ''], [5, '6.5']] })).toEqual([5, null, null, null, 6.5]);
    expect(seriesNewestFirst(null)).toEqual([]);
    expect(seriesNewestFirst({ data: 'nope' })).toEqual([]);
    expect(seriesNewestFirst('<html>Just a moment...</html>')).toEqual([]);
  });

  it('looks up general values by position', () => {
    const g = generalValues(file('general_vals'));
    expect(g.get(5)).toBe(36.5);
    expect(g.get(40)).toBe('Increasing clouds with little temperature change.');
  });

  it('builds the report the club page shows', () => {
    const r = buildReport(files());
    expect(r.windKn).toBe(7);
    expect(r.avg10Kn).toBe(5.29);
    expect(r.avg20Kn).toBe(5.76);
    expect(r.dirDeg).toBe(175);
    expect(r.dirAvg5Deg).toBeGreaterThan(150);
    expect(r.dirAvg5Deg).toBeLessThan(170);
    expect(r.maxKn).toBe(36.5);
    expect(r.maxDirDeg).toBe(217);
    expect(r.maxTime).toBe('10:24');
    expect(r.pressureHpa).toBe(1013.6);
    expect(r.trend1hHpa).toBe(-0.3);
    expect(r.trend3hHpa).toBe(-0.2);
    expect(r.tempC).toBe(14.5);
    expect(r.minTempC).toBe(13.9);
    expect(r.maxTempC).toBe(19.1);
    expect(r.speedSeries).toHaveLength(60);
    expect(r.speedSeries[59]).toBe(7);
    expect(r.speedSeries[0]).toBe(3.5);
    expect(r.dirSeries).toHaveLength(60);
    expect(isEmpty(r)).toBe(false);
  });

  it('removes the false north reading from the real direction file', () => {
    // Minute 13 of the captured file reads 0 between 190 and 168.
    const raw = seriesNewestFirst(file('wind_dir_actuals_last60'));
    expect(raw[12]).toBe(0);
    const r = buildReport(files());
    expect(r.dirSeries[60 - 13]).toBe(168);
  });

  it('gives an empty report rather than throwing when the server sends something else', () => {
    const r = buildReport({ windSpeed: null, windAverages: {}, windDir: 'x', pressure: [], temperature: 5, general: null, maxWind: null });
    expect(isEmpty(r)).toBe(true);
    expect(r.speedSeries).toEqual([]);
    expect(r.maxTime).toBeNull();
  });

  it('drops a zero direction for the strongest gust unless the club corrected it', () => {
    const base = files();
    const general = { data: [['General', 'Values'], [5, 30], [6, 0], [7, 20261230102450]] };
    expect(buildReport({ ...base, general, maxWind: null }).maxDirDeg).toBeNull();
    const corrected = { max_wind_timestamp: '20261230102450', corrected_max_wind_direction: 290 };
    expect(buildReport({ ...base, general, maxWind: corrected }).maxDirDeg).toBe(290);
    const stale = { max_wind_timestamp: '20261229090000', corrected_max_wind_direction: 290 };
    expect(buildReport({ ...base, general, maxWind: stale }).maxDirDeg).toBeNull();
  });

  it('ignores bearings outside the compass', () => {
    const r = buildReport({ ...files(), windDir: series([400, 170, 171]) });
    expect(r.dirDeg).toBeNull();
    expect(r.dirAvg5Deg!).toBeCloseTo(170.5, 5);
  });
});

describe('zero-bug correction', () => {
  it('holds the last good bearing through a short zero', () => {
    expect(correctZeroBug([280, 285, 0, 0, 290])).toEqual([280, 285, 285, 285, 290]);
  });

  it('believes a zero that follows a near-north bearing', () => {
    expect(correctZeroBug([358, 0, 1, 3])).toEqual([358, 0, 1, 3]);
  });

  it('believes a zero that lasts four minutes', () => {
    expect(correctZeroBug([270, 0, 0, 0, 0, 10])).toEqual([270, 0, 0, 0, 0, 10]);
  });

  it('keeps gaps as gaps', () => {
    expect(correctZeroBug([null, 200, null, 0, 210])).toEqual([null, 200, null, 200, 210]);
  });
});

describe('station helpers', () => {
  it('averages bearings across north', () => {
    expect(circularMean([350, 10])!).toBeCloseTo(0, 5);
    expect(circularMean([90, null, 110])!).toBeCloseTo(100, 5);
    expect(circularMean([])).toBeNull();
  });

  it('names wind by the Bureau categories', () => {
    expect(windCategory(25)).toBeNull();
    expect(windCategory(25.1)).toBe('Strong wind');
    expect(windCategory(34)).toBe('Gale force');
    expect(windCategory(48)).toBe('Storm force');
    expect(windCategory(64)).toBe('Hurricane force');
    expect(windCategory(null)).toBeNull();
  });

  it('reads the station time stamps', () => {
    expect(stampTime(20261230102450)).toBe('10:24');
    expect(stampTime('--')).toBeNull();
    expect(stampTime(undefined)).toBeNull();
  });
});

describe('wind direction history', () => {
  it('finds the narrowest arc that holds every bearing', () => {
    expect(swing([136, 193, 160])).toEqual({ fromDeg: 136, toDeg: 193, widthDeg: 57, midDeg: 164.5 });
    expect(swing([])).toBeNull();
    expect(swing([null, 200, null])).toEqual({ fromDeg: 200, toDeg: 200, widthDeg: 0, midDeg: 200 });
  });

  it('measures an arc across north the short way', () => {
    expect(swing([350, 10, 0])).toEqual({ fromDeg: 350, toDeg: 10, widthDeg: 20, midDeg: 0 });
    expect(swing([10, 350])).toEqual({ fromDeg: 350, toDeg: 10, widthDeg: 20, midDeg: 0 });
  });

  it('sums up the saved hour from the club station', () => {
    const h = directionHistory(buildReport(files()).dirSeries)!;
    expect(h.fives).toHaveLength(12);
    expect(h.fives.every((v) => v != null)).toBe(true);
    expect(h.nowDeg).toBe(h.fives[11]);
    expect(h.nowDeg!).toBeCloseTo(buildReport(files()).dirAvg5Deg!, 5);
    expect(h.hour.fromDeg).toBe(136);
    expect(h.hour.toDeg).toBe(193);
    // The false zeros have been removed, so the wind never appears to come from north.
    expect(h.hour.widthDeg).toBe(57);
    expect(Math.abs(h.changeDeg!)).toBeLessThan(15);
  });

  it('reports a wind that backs as a negative change, and one that veers as positive', () => {
    const backing = [...Array(30).fill(330), ...Array(30).fill(225)];
    expect(directionHistory(backing)!.changeDeg).toBeCloseTo(-105, 5);
    const veeringAcrossNorth = [...Array(30).fill(340), ...Array(30).fill(30)];
    const h = directionHistory(veeringAcrossNorth)!;
    expect(h.changeDeg).toBeCloseTo(50, 5);
    expect(h.startDeg).toBeCloseTo(340, 5);
    expect(h.endDeg).toBeCloseTo(30, 5);
    expect(h.recent).toEqual({ fromDeg: 30, toDeg: 30, widthDeg: 0, midDeg: 30 });
  });

  it('leaves blanks and makes no claim about a trend when readings are missing', () => {
    const h = directionHistory([180, 182, 181, 183, 180, 184, 182])!;
    expect(h.fives.slice(0, 10)).toEqual(Array(10).fill(null));
    expect(h.fives[10]).not.toBeNull();
    expect(h.nowDeg).not.toBeNull();
    expect(h.changeDeg).toBeNull();
    expect(directionHistory([null, null])).toBeNull();

    const gapAtTheEnd = [...Array(55).fill(200), ...Array(5).fill(null)];
    expect(directionHistory(gapAtTheEnd)!.nowDeg).toBeNull();
  });

  it('uses only the last hour of a longer series', () => {
    const h = directionHistory([...Array(30).fill(90), ...Array(60).fill(270)])!;
    expect(h.hour.widthDeg).toBe(0);
    expect(h.fives[0]).toBeCloseTo(270, 5);
  });
});

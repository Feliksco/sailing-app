import { describe, expect, it } from 'vitest';
import { destination } from '../src/core/geo';
import { addToHistory, addToTrack, averageSog, planningSog, toFix, trackLengthNm, type Fix, type SpeedBucket, type TrackPoint } from '../src/core/track';

const here = { lat: -33.85, lon: 151.3 };
const T0 = Date.UTC(2026, 11, 12, 0, 0, 0);

describe('toFix', () => {
  it('uses GPS speed and course when given', () => {
    const fix = toFix({ ...here, t: T0, accuracy: 5, speedMps: 3, bearing: 123 }, null)!;
    expect(fix.sogKn).toBeCloseTo(5.83, 2);
    expect(fix.cogDeg).toBe(123);
  });

  it('works speed and course out from movement when the GPS gives neither', () => {
    const prev: Fix = { ...here, t: T0, sogKn: 0, cogDeg: null, accuracy: 5 };
    const fix = toFix({ ...destination(here, 60, 0.1), t: T0 + 60_000, accuracy: 5, speedMps: null, bearing: null }, prev)!;
    expect(fix.sogKn).toBeCloseTo(6, 1);
    expect(fix.cogDeg).toBeCloseTo(60, 0);
  });

  it('drops poor, stale and impossible readings', () => {
    const prev: Fix = { ...here, t: T0, sogKn: 5, cogDeg: 90, accuracy: 5 };
    expect(toFix({ ...here, t: T0 + 1000, accuracy: 200, speedMps: 3, bearing: 90 }, prev)).toBeNull();
    expect(toFix({ ...here, t: T0 - 1000, accuracy: 5, speedMps: 3, bearing: 90 }, prev)).toBeNull();
    expect(toFix({ ...here, t: T0 + 1000, accuracy: 5, speedMps: 60, bearing: 90 }, prev)).toBeNull();
  });

  it('keeps the last course when nearly stopped', () => {
    const prev: Fix = { ...here, t: T0, sogKn: 5, cogDeg: 90, accuracy: 5 };
    const fix = toFix({ ...here, t: T0 + 1000, accuracy: 5, speedMps: 0.05, bearing: 301 }, prev)!;
    expect(fix.cogDeg).toBe(90);
  });
});

describe('speed history', () => {
  const at = (t: number, sogKn: number): Fix => ({ ...here, t, sogKn, cogDeg: 0, accuracy: 5 });

  it('averages fixes into one-minute buckets', () => {
    let h: SpeedBucket[] = [];
    h = addToHistory(h, at(T0 + 1000, 4));
    h = addToHistory(h, at(T0 + 2000, 6));
    h = addToHistory(h, at(T0 + 61_000, 8));
    expect(h).toHaveLength(2);
    expect(h[0].kn).toBeCloseTo(5, 5);
    expect(h[1].kn).toBe(8);
  });

  it('averages over a window and reports nothing when the window is empty', () => {
    let h: SpeedBucket[] = [];
    for (let m = 0; m < 30; m++) h = addToHistory(h, at(T0 + m * 60_000, m < 25 ? 4 : 6));
    const now = T0 + 30 * 60_000;
    expect(averageSog(h, now, 5 * 60_000)).toBeCloseTo(6, 5);
    expect(averageSog(h, now, 60 * 60_000)).toBeCloseTo((25 * 4 + 5 * 6) / 30, 5);
    expect(averageSog(h, now + 3 * 3600_000, 5 * 60_000)).toBeNull();
    const blended = planningSog(h, now)!;
    expect(blended).toBeGreaterThan(5);
    expect(blended).toBeLessThan(6);
  });
});

describe('track', () => {
  it('skips points while the boat is not moving', () => {
    let track: TrackPoint[] = [];
    track = addToTrack(track, { ...here, t: T0, sogKn: 0, cogDeg: null, accuracy: 5 });
    track = addToTrack(track, { ...here, t: T0 + 5000, sogKn: 0, cogDeg: null, accuracy: 5 });
    expect(track).toHaveLength(1);
  });

  it('records movement and measures distance sailed', () => {
    let track: TrackPoint[] = [];
    for (let i = 0; i <= 10; i++) {
      track = addToTrack(track, { ...destination(here, 90, i * 0.1), t: T0 + i * 60_000, sogKn: 6, cogDeg: 90, accuracy: 5 });
    }
    expect(track).toHaveLength(11);
    expect(trackLengthNm(track)).toBeCloseTo(1, 2);
  });
});

import { describe, expect, it } from 'vitest';
import { angleDiff, bearingDeg, compassPoint, destination, distanceNm, fromLocal, toLocal, trackProgress } from '../src/core/geo';

const sydneyHeads = { lat: -33.83, lon: 151.29 };

describe('geo', () => {
  it('measures one minute of latitude as one nautical mile', () => {
    expect(distanceNm({ lat: -33, lon: 151 }, { lat: -34, lon: 151 })).toBeCloseTo(60, 0);
  });

  it('gives cardinal bearings', () => {
    expect(bearingDeg(sydneyHeads, { lat: -32.83, lon: 151.29 })).toBeCloseTo(0, 5);
    expect(bearingDeg(sydneyHeads, { lat: -34.83, lon: 151.29 })).toBeCloseTo(180, 5);
    expect(bearingDeg(sydneyHeads, { lat: -33.83, lon: 151.39 })).toBeCloseTo(90, 0);
  });

  it('round-trips destination with distance and bearing', () => {
    const p = destination(sydneyHeads, 37, 12.5);
    expect(distanceNm(sydneyHeads, p)).toBeCloseTo(12.5, 6);
    expect(bearingDeg(sydneyHeads, p)).toBeCloseTo(37, 4);
  });

  it('handles angle wrap-around', () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
    expect(angleDiff(180, 0)).toBe(180);
  });

  it('round-trips local coordinates', () => {
    const p = destination(sydneyHeads, 120, 4);
    const back = fromLocal(sydneyHeads, toLocal(sydneyHeads, p));
    expect(distanceNm(p, back)).toBeLessThan(1e-6);
    const v = toLocal(sydneyHeads, p);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(4, 2);
  });

  it('measures progress along a leg', () => {
    const end = destination(sydneyHeads, 90, 10);
    const off = destination(destination(sydneyHeads, 90, 4), 0, 1);
    const { alongNm, crossNm } = trackProgress(sydneyHeads, end, off);
    expect(alongNm).toBeCloseTo(4, 1);
    expect(Math.abs(crossNm)).toBeCloseTo(1, 1);
  });

  it('names compass points', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(225)).toBe('SW');
    expect(compassPoint(359)).toBe('N');
  });
});

import { describe, expect, it } from 'vitest';
import { angleDiff, bearingDeg, destination, distanceNm } from '../src/core/geo';
import { suggestGybes, suggestTacks } from '../src/core/tacks';

const from = { lat: -36.84, lon: 174.8 };

function legAngles(points: Array<{ lat: number; lon: number }>, windDir: number): number[] {
  return points.slice(1).map((p, i) => angleDiff(bearingDeg(points[i], p), windDir));
}

describe('suggestTacks', () => {
  it('returns nothing for a leg the boat can lay', () => {
    expect(suggestTacks(from, destination(from, 90, 5), 0, 47, 1)).toEqual([]);
    expect(suggestTacks(from, destination(from, 50, 5), 0, 47, 1)).toEqual([]);
  });

  it('puts one tack on a dead-upwind leg with both boards at the upwind angle', () => {
    const to = destination(from, 0, 6);
    const tacks = suggestTacks(from, to, 0, 47, 1);
    expect(tacks).toHaveLength(1);
    const angles = legAngles([from, ...tacks, to], 0);
    expect(Math.abs(angles[0])).toBeCloseTo(47, 0);
    expect(Math.abs(angles[1])).toBeCloseTo(47, 0);
    expect(Math.sign(angles[0])).not.toBe(Math.sign(angles[1]));
  });

  it('sails the long board first when the mark is off to one side', () => {
    const to = destination(from, 30, 6);
    const tacks = suggestTacks(from, to, 0, 47, 1);
    expect(tacks).toHaveLength(1);
    expect(distanceNm(from, tacks[0])).toBeGreaterThan(distanceNm(tacks[0], to));
    expect(angleDiff(bearingDeg(from, tacks[0]), 0)).toBeCloseTo(47, 0);
  });

  it('makes more, shorter boards when asked for more tacks', () => {
    const to = destination(from, 10, 8);
    const one = suggestTacks(from, to, 0, 47, 1);
    const five = suggestTacks(from, to, 0, 47, 5);
    expect(five).toHaveLength(5);
    const angles = legAngles([from, ...five, to], 0);
    for (const a of angles) expect(Math.abs(a)).toBeCloseTo(47, 0);
    for (let i = 1; i < angles.length; i++) expect(Math.sign(angles[i])).not.toBe(Math.sign(angles[i - 1]));
    const length = (pts: typeof five) => [from, ...pts, to].slice(1).reduce((s, p, i) => s + distanceNm([from, ...pts, to][i], p), 0);
    // Same distance sailed however many times you tack.
    expect(length(five)).toBeCloseTo(length(one), 2);
    expect(distanceNm(from, five[0])).toBeLessThan(distanceNm(from, one[0]));
  });

  it('rounds an even request up to an odd number of tacks', () => {
    expect(suggestTacks(from, destination(from, 0, 6), 0, 47, 2)).toHaveLength(3);
  });

  it('works for any wind direction', () => {
    const to = destination(from, 215, 5);
    const tacks = suggestTacks(from, to, 225, 45, 3);
    expect(tacks).toHaveLength(3);
    for (const a of legAngles([from, ...tacks, to], 225)) expect(Math.abs(a)).toBeCloseTo(45, 0);
  });
});

describe('suggestGybes', () => {
  it('zigzags downwind at the downwind angle', () => {
    const to = destination(from, 180, 6);
    const gybes = suggestGybes(from, to, 0, 160, 1);
    expect(gybes).toHaveLength(1);
    for (const a of legAngles([from, ...gybes, to], 0)) expect(Math.abs(a)).toBeCloseTo(160, 0);
  });

  it('returns nothing on a reach', () => {
    expect(suggestGybes(from, destination(from, 120, 6), 0, 160, 1)).toEqual([]);
  });
});

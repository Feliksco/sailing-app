import { describe, expect, it } from 'vitest';
import { bestDownwind, bestUpwind, courseSpeed, cruiserPolar, polarSpeed } from '../src/core/polar';

const polar = cruiserPolar(34);

describe('polar', () => {
  it('matches the table at a known point', () => {
    expect(polarSpeed(polar, 90, 10)).toBeCloseTo(6.4, 5);
    expect(polarSpeed(polar, -90, 10)).toBeCloseTo(6.4, 5);
  });

  it('interpolates between table points', () => {
    const v = polarSpeed(polar, 82.5, 11);
    expect(v).toBeGreaterThan(6.2);
    expect(v).toBeLessThan(6.8);
  });

  it('stops the boat head to wind and in no wind', () => {
    expect(polarSpeed(polar, 0, 15)).toBe(0);
    expect(polarSpeed(polar, 10, 15)).toBe(0);
    expect(polarSpeed(polar, 90, 0)).toBe(0);
  });

  it('holds speed above the top of the table rather than extrapolating', () => {
    expect(polarSpeed(polar, 90, 45)).toBeCloseTo(polarSpeed(polar, 90, 30), 5);
  });

  it('scales with boat length', () => {
    expect(polarSpeed(cruiserPolar(44), 90, 16)).toBeGreaterThan(polarSpeed(cruiserPolar(26), 90, 16));
    expect(polarSpeed(cruiserPolar(44), 90, 16) / polarSpeed(polar, 90, 16)).toBeCloseTo(Math.sqrt(44 / 34), 5);
  });

  it('tacks through roughly 90 to 100 degrees', () => {
    const up = bestUpwind(polar, 12);
    expect(up.twa).toBeGreaterThanOrEqual(42);
    expect(up.twa).toBeLessThanOrEqual(52);
    expect(up.vmg).toBeGreaterThan(3);
  });

  it('finds a downwind angle no shallower than a broad reach', () => {
    const down = bestDownwind(polar, 10);
    expect(down.twa).toBeGreaterThanOrEqual(140);
    expect(down.vmg).toBeGreaterThan(4);
  });

  it('sails direct on a reach', () => {
    const cs = courseSpeed(polar, 90, 12);
    expect(cs.mode).toBe('direct');
    expect(cs.speed).toBeCloseTo(6.8, 5);
  });

  it('beats when the course is inside the no-go zone', () => {
    const up = bestUpwind(polar, 12);
    const dead = courseSpeed(polar, 0, 12);
    expect(dead.mode).toBe('beat');
    expect(dead.speed).toBeCloseTo(up.vmg, 5);
    // Off-centre beats make good slightly more along the course than dead upwind.
    const off = courseSpeed(polar, 25, 12);
    expect(off.mode).toBe('beat');
    expect(off.speed).toBeGreaterThan(dead.speed);
    expect(off.speed).toBeLessThan(polarSpeed(polar, up.twa, 12));
  });

  it('is continuous where beating gives way to sailing direct', () => {
    const up = bestUpwind(polar, 12);
    const inside = courseSpeed(polar, up.twa - 3.5, 12);
    const edge = courseSpeed(polar, up.twa - 1, 12);
    const outside = courseSpeed(polar, up.twa + 0.5, 12);
    expect(inside.mode).toBe('beat');
    expect(edge.mode).toBe('direct');
    expect(Math.abs(inside.speed - edge.speed)).toBeLessThan(0.4);
    expect(Math.abs(edge.speed - outside.speed)).toBeLessThan(0.2);
  });
});

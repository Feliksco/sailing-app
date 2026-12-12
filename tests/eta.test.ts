import { describe, expect, it } from 'vitest';
import { DEFAULT_PERFORMANCE, performanceAt, planRoute, tackFor, updatePerformance, type PlanInput } from '../src/core/eta';
import { destination } from '../src/core/geo';
import { bestUpwind, cruiserPolar, polarSpeed } from '../src/core/polar';
import type { Wind } from '../src/core/wind';

const polar = cruiserPolar(34);
const start = { lat: -33.85, lon: 151.3 };
const T0 = Date.UTC(2026, 11, 12, 0, 0, 0);
const HOUR = 3600_000;
const steady = (dirDeg: number, speedKn: number) => (): Wind => ({ dirDeg, speedKn, gustKn: null });
const perfect = { live: 1, longTerm: 1, updatedAt: 0 };

function input(over: Partial<PlanInput>): PlanInput {
  return {
    start,
    startTime: T0,
    marks: [{ id: 'd', name: 'Destination', ...destination(start, 90, 12) }],
    windAt: steady(0, 12),
    polar,
    perf: perfect,
    motor: { enabled: false, belowKn: 2, speedKn: 5 },
    averageSogKn: null,
    ...over,
  };
}

describe('planRoute', () => {
  it('times a beam reach from the boat speed model', () => {
    const plan = planRoute(input({}));
    const v = polarSpeed(polar, 90, 12);
    expect(plan.basis).toBe('wind');
    expect(plan.totalNm).toBeCloseTo(12, 3);
    expect(plan.legs[0].mode).toBe('direct');
    expect(plan.legs[0].speedKn).toBeCloseTo(v, 1);
    expect((plan.eta! - T0) / HOUR).toBeCloseTo(12 / v, 1);
  });

  it('takes longer dead upwind and marks the leg as a beat', () => {
    const reach = planRoute(input({}));
    const beat = planRoute(input({ windAt: steady(90, 12) }));
    expect(beat.legs[0].mode).toBe('beat');
    expect(beat.legs[0].twa).toBeCloseTo(0, 0);
    expect(beat.eta!).toBeGreaterThan(reach.eta!);
    expect((beat.eta! - T0) / HOUR).toBeCloseTo(12 / bestUpwind(polar, 12).vmg, 1);
  });

  it('gives the same time whether you place the tack point or let it assume tacking', () => {
    // One tack at 47° either side of a dead-upwind leg covers the same water.
    const up = bestUpwind(polar, 12);
    const dest = destination(start, 90, 12);
    const boardNm = 6 / Math.cos((up.twa * Math.PI) / 180);
    const tack = destination(start, 90 - up.twa, boardNm);
    const withTack = planRoute(input({ windAt: steady(90, 12), marks: [{ id: 't', name: 'Tack 1', ...tack }, { id: 'd', name: 'Destination', ...dest }] }));
    const assumed = planRoute(input({ windAt: steady(90, 12) }));
    expect(withTack.legs.map((l) => l.mode)).toEqual(['direct', 'direct']);
    expect(Math.abs(withTack.eta! - assumed.eta!)).toBeLessThan(4 * 60_000);
    expect(withTack.legs[0].tack).not.toBe(withTack.legs[1].tack);
  });

  it('accumulates arrival times across legs', () => {
    const a = destination(start, 90, 6);
    const b = destination(a, 180, 6);
    const plan = planRoute(input({ marks: [{ id: 'a', name: 'A', ...a }, { id: 'b', name: 'B', ...b }], windAt: steady(270, 14) }));
    expect(plan.legs).toHaveLength(2);
    expect(plan.legs[1].eta!).toBeGreaterThan(plan.legs[0].eta!);
    expect(plan.eta).toBe(plan.legs[1].eta);
    expect(plan.totalNm).toBeCloseTo(12, 2);
  });

  it('follows a forecast that changes during the passage', () => {
    const building = (_p: unknown, t: number): Wind => ({ dirDeg: 0, speedKn: t < T0 + HOUR ? 6 : 16, gustKn: null });
    const light = planRoute(input({ windAt: steady(0, 6) }));
    const mixed = planRoute(input({ windAt: building }));
    const fresh = planRoute(input({ windAt: steady(0, 16) }));
    expect(mixed.eta!).toBeLessThan(light.eta!);
    expect(mixed.eta!).toBeGreaterThan(fresh.eta!);
  });

  it('scales with how the boat is actually performing', () => {
    const slow = planRoute(input({ perf: { live: 0.8, longTerm: 0.8, updatedAt: 0 } }));
    const base = planRoute(input({}));
    expect((slow.eta! - T0) / (base.eta! - T0)).toBeCloseTo(1 / 0.8, 2);
  });

  it('assumes motoring in light air when that is switched on', () => {
    const drifting = planRoute(input({ windAt: steady(0, 2) }));
    const motoring = planRoute(input({ windAt: steady(0, 2), motor: { enabled: true, belowKn: 2.5, speedKn: 5 } }));
    expect(motoring.legs[0].mode).toBe('motor');
    expect(motoring.legs[0].speedKn).toBeCloseTo(5, 3);
    expect(motoring.eta!).toBeLessThan(drifting.eta!);
  });

  it('falls back to average speed without wind data', () => {
    const plan = planRoute(input({ windAt: () => null, averageSogKn: 6 }));
    expect(plan.basis).toBe('average');
    expect((plan.eta! - T0) / HOUR).toBeCloseTo(2, 3);
    expect(plan.legs[0].twa).toBeNull();
  });

  it('gives no ETA with neither wind nor speed', () => {
    const plan = planRoute(input({ windAt: () => null }));
    expect(plan.eta).toBeNull();
    expect(plan.basis).toBe('none');
    expect(plan.totalNm).toBeCloseTo(12, 3);
  });

  it('never divides by zero in a flat calm', () => {
    const plan = planRoute(input({ windAt: steady(0, 0) }));
    expect(Number.isFinite(plan.eta!)).toBe(true);
  });

  it('handles an empty route', () => {
    const plan = planRoute(input({ marks: [] }));
    expect(plan.legs).toEqual([]);
    expect(plan.eta).toBeNull();
  });
});

describe('tack', () => {
  it('names the tack by the side the wind is on', () => {
    expect(tackFor(90, 0)).toBe('starboard');
    expect(tackFor(270, 0)).toBe('port');
    expect(tackFor(10, 350)).toBe('starboard');
  });
});

describe('performance', () => {
  const wind: Wind = { dirDeg: 0, speedKn: 12, gustKn: null };
  const expected = polarSpeed(polar, 90, 12);

  it('moves towards the ratio of actual to modelled speed', () => {
    let perf = { ...DEFAULT_PERFORMANCE, live: 1, longTerm: 1, updatedAt: T0 };
    for (let i = 1; i <= 600; i++) perf = updatePerformance(perf, { sogKn: expected * 0.7, cogDeg: 90, t: T0 + i * 1000 }, wind, polar, 1000);
    expect(perf.live).toBeCloseTo(0.7, 1);
    // Ten minutes barely moves the long-term figure.
    expect(perf.longTerm).toBeGreaterThan(0.95);
  });

  it('ignores motoring, drifting and missing data', () => {
    const perf = { live: 0.9, longTerm: 0.9, updatedAt: T0 };
    expect(updatePerformance(perf, { sogKn: expected * 2.5, cogDeg: 90, t: T0 + 1000 }, wind, polar, 1000)).toBe(perf);
    expect(updatePerformance(perf, { sogKn: 0.2, cogDeg: 90, t: T0 + 1000 }, wind, polar, 1000)).toBe(perf);
    expect(updatePerformance(perf, { sogKn: 5, cogDeg: null, t: T0 + 1000 }, wind, polar, 1000)).toBe(perf);
    expect(updatePerformance(perf, { sogKn: 5, cogDeg: 90, t: T0 + 1000 }, null, polar, 1000)).toBe(perf);
    // Pointing head to wind the model expects no speed, so there is nothing to compare.
    expect(updatePerformance(perf, { sogKn: 5, cogDeg: 0, t: T0 + 1000 }, wind, polar, 1000)).toBe(perf);
  });

  it('stays within sane limits', () => {
    let perf = { live: 0.9, longTerm: 0.9, updatedAt: T0 };
    for (let i = 1; i <= 5000; i++) perf = updatePerformance(perf, { sogKn: expected * 1.55, cogDeg: 90, t: T0 + i * 1000 }, wind, polar, 1000);
    expect(perf.live).toBeLessThanOrEqual(1.3);
  });

  it('uses the live figure now and drifts to the long-term one later', () => {
    const perf = { live: 0.7, longTerm: 1, updatedAt: T0 };
    expect(performanceAt(perf, T0, T0)).toBeCloseTo(0.7, 5);
    const later = performanceAt(perf, T0, T0 + 2 * HOUR);
    expect(later).toBeGreaterThan(0.85);
    expect(later).toBeLessThan(1);
    expect(performanceAt(perf, T0 + HOUR, T0 + HOUR)).toBe(1); // live figure gone stale
  });
});

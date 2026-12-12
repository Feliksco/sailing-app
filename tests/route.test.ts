import { describe, expect, it } from 'vitest';
import { destination } from '../src/core/geo';
import { advance, hasReached, insertionIndex, markName, type Route } from '../src/core/route';

const start = { lat: -33.85, lon: 151.3 };
const tack = destination(start, 45, 4);
const dest = destination(tack, 315, 4);
const route: Route = {
  marks: [{ id: 't', kind: 'tack', ...tack }, { id: 'd', kind: 'mark', ...dest }],
  next: 0,
  legStart: start,
};
const ARRIVAL = 0.05;

describe('route', () => {
  it('names tack points and the destination', () => {
    expect(markName(route, 0)).toBe('Tack 1');
    expect(markName(route, 1)).toBe('Destination');
    expect(markName({ ...route, marks: [{ ...route.marks[0], name: 'Bradleys Head' }, route.marks[1]] }, 0)).toBe('Bradleys Head');
  });

  it('is not reached part way down the leg', () => {
    expect(hasReached(route, destination(start, 45, 2), ARRIVAL)).toBe(false);
  });

  it('is reached inside the arrival radius', () => {
    expect(hasReached(route, destination(tack, 200, 0.03), ARRIVAL)).toBe(true);
  });

  it('counts a tack point as reached once the boat has sailed past it', () => {
    const past = destination(destination(start, 45, 4.1), 135, 0.2);
    expect(hasReached(route, past, ARRIVAL)).toBe(true);
    expect(advance(route, past, ARRIVAL).next).toBe(1);
    expect(advance(route, past, ARRIVAL).legStart).toEqual(route.marks[0]);
  });

  it('does not treat a boat far off to the side as having passed the tack point', () => {
    const wide = destination(destination(start, 45, 4.2), 135, 3);
    expect(hasReached(route, wide, ARRIVAL)).toBe(false);
  });

  it('only finishes the passage inside the arrival radius of the destination', () => {
    const onLastLeg = { ...route, next: 1, legStart: tack };
    expect(hasReached(onLastLeg, destination(tack, 315, 4.3), ARRIVAL)).toBe(false);
    expect(advance(onLastLeg, dest, ARRIVAL).next).toBe(2);
  });

  it('inserts a new tack point into the leg it lengthens least', () => {
    // Off to the side of the first leg, as a real tack point would be.
    expect(insertionIndex(route, start, destination(destination(start, 45, 2), 135, 1))).toBe(0);
    expect(insertionIndex(route, start, destination(destination(tack, 315, 2), 45, 1))).toBe(1);
    // Legs already sailed are never chosen.
    expect(insertionIndex({ ...route, next: 1, legStart: tack }, tack, destination(start, 45, 2))).toBe(1);
  });
});

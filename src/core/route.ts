// The route: an ordered list of marks, the last one being the destination.

import { distanceNm, trackProgress, type LatLon } from './geo';

export interface Mark extends LatLon {
  id: string;
  /** tack = a turning point you added on the way; mark = a place you are going to. */
  kind: 'mark' | 'tack';
  name?: string;
}

export interface Route {
  marks: Mark[];
  /** Index of the mark the boat is heading for; marks.length once arrived. */
  next: number;
  /** Where the boat was when it started the current leg. */
  legStart: LatLon | null;
}

export const EMPTY_ROUTE: Route = { marks: [], next: 0, legStart: null };

let counter = 0;
export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}`;
}

/** Display names: tack points are numbered, the last mark is the destination. */
export function markName(route: Route, index: number): string {
  const mark = route.marks[index];
  if (!mark) return '';
  if (mark.name) return mark.name;
  if (index === route.marks.length - 1) return 'Destination';
  if (mark.kind === 'tack') {
    const n = route.marks.slice(0, index + 1).filter((m) => m.kind === 'tack' && !m.name).length;
    return `Tack ${n}`;
  }
  const n = route.marks.slice(0, index + 1).filter((m) => m.kind === 'mark' && !m.name).length;
  return `Mark ${n}`;
}

export function remainingMarks(route: Route): Mark[] {
  return route.marks.slice(route.next);
}

/**
 * Has the boat reached the mark it is heading for? Any mark counts as reached
 * inside the arrival radius. A turning point on the way also counts once the
 * boat has sailed past it, because nobody hits a tack point exactly.
 */
export function hasReached(route: Route, pos: LatLon, arrivalNm: number): boolean {
  const target = route.marks[route.next];
  if (!target) return false;
  if (distanceNm(pos, target) <= arrivalNm) return true;
  const isLast = route.next === route.marks.length - 1;
  if (isLast) return false;
  const start = route.next > 0 ? route.marks[route.next - 1] : route.legStart;
  if (!start) return false;
  const legNm = distanceNm(start, target);
  if (legNm < arrivalNm) return false;
  const { alongNm, crossNm } = trackProgress(start, target, pos);
  // Past the mark, and not so far off to the side that this is clearly another leg.
  return alongNm >= legNm && Math.abs(crossNm) <= Math.max(arrivalNm * 5, legNm * 0.5);
}

/** Move on to the following mark, repeating in case several are passed at once. */
export function advance(route: Route, pos: LatLon, arrivalNm: number): Route {
  let r = route;
  let guard = 0;
  while (r.next < r.marks.length && hasReached(r, pos, arrivalNm) && guard++ < 50) {
    r = { ...r, next: r.next + 1, legStart: r.marks[r.next] };
  }
  return r;
}

/**
 * Where in the list a new turning point belongs: the leg whose length grows
 * least by going via the point. Returns the index to insert at.
 */
export function insertionIndex(route: Route, boat: LatLon | null, p: LatLon): number {
  let best = route.marks.length;
  let bestCost = Infinity;
  for (let i = route.next; i < route.marks.length; i++) {
    const start = i > route.next ? route.marks[i - 1] : (boat ?? route.legStart);
    const end = route.marks[i];
    const cost = start ? distanceNm(start, p) + distanceNm(p, end) - distanceNm(start, end) : distanceNm(p, end);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

// One clock for the whole app, so demo mode can run time faster than real life.

let realStart = Date.now();
let virtualStart = realStart;
let rate = 1;

export function now(): number {
  return virtualStart + (Date.now() - realStart) * rate;
}

export function setClockRate(next: number): void {
  virtualStart = now();
  realStart = Date.now();
  rate = next;
}

export function resetClock(): void {
  realStart = Date.now();
  virtualStart = realStart;
  rate = 1;
}

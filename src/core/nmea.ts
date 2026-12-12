// NMEA 0183 text from the boat's instruments: split a byte stream into
// sentences, check them, and pull out the readings the app uses.

export interface BoatReadings {
  /** Depth below the transducer, metres. */
  depthM?: number;
  /** Offset set in the sensor: positive = to the waterline, negative = to the keel. */
  depthOffsetM?: number;
  /** Speed through the water, knots. Negative means the water is flowing from astern. */
  stwKn?: number;
  waterTempC?: number;
  /** Roll in degrees; positive = heeled to starboard. */
  heelDeg?: number;
  pitchDeg?: number;
  /** Total distance on the log, nautical miles. */
  logNm?: number;
}

/** True when the sentence has no checksum or its checksum matches. */
export function checksumOk(sentence: string): boolean {
  const star = sentence.lastIndexOf('*');
  if (star < 0) return true;
  let sum = 0;
  for (let i = 1; i < star; i++) sum ^= sentence.charCodeAt(i);
  return sum === parseInt(sentence.slice(star + 1, star + 3), 16);
}

function num(field: string | undefined): number | undefined {
  if (field == null || field.trim() === '') return undefined;
  const v = Number(field);
  return Number.isFinite(v) ? v : undefined;
}

function compact<T extends object>(o: T): T | null {
  const out = {} as T;
  let any = false;
  for (const k of Object.keys(o) as Array<keyof T>) {
    if (o[k] !== undefined) {
      out[k] = o[k];
      any = true;
    }
  }
  return any ? out : null;
}

/** Readings from one sentence, or null if it is damaged or not one we use. */
export function parseSentence(raw: string): BoatReadings | null {
  const line = raw.trim();
  if (!line.startsWith('$') || !checksumOk(line)) return null;
  const star = line.lastIndexOf('*');
  const f = (star < 0 ? line : line.slice(0, star)).split(',');
  // The first two letters say which instrument is talking; the type is what matters.
  const type = f[0].slice(-3);
  switch (type) {
    case 'DPT':
      return compact({ depthM: num(f[1]), depthOffsetM: num(f[2]) });
    case 'DBT':
      return compact({ depthM: num(f[3]) });
    case 'VHW':
      return compact({ stwKn: num(f[5]) });
    case 'MTW':
      return compact({ waterTempC: f[2] === 'F' && num(f[1]) != null ? ((num(f[1])! - 32) * 5) / 9 : num(f[1]) });
    case 'VLW':
      return compact({ logNm: num(f[1]) });
    case 'XDR': {
      const out: BoatReadings = {};
      // Groups of four: kind, value, unit, name.
      for (let i = 1; i + 3 < f.length + 1; i += 4) {
        const value = num(f[i + 1]);
        const name = (f[i + 3] ?? '').toUpperCase();
        if (value == null) continue;
        if (name === 'ROLL' || name === 'HEEL') out.heelDeg = value;
        else if (name === 'PTCH' || name === 'PITCH') out.pitchDeg = value;
      }
      return compact(out);
    }
    default:
      return null;
  }
}

/**
 * Bluetooth delivers text in arbitrary pieces. Feed them in and get back whole
 * sentences, however they were split.
 */
export class SentenceBuffer {
  private pending = '';

  push(chunk: string): string[] {
    this.pending += chunk;
    const lines = this.pending.split(/\r\n|\n|\r/);
    this.pending = lines.pop() ?? '';
    // A stream of junk with no line endings must not grow without limit.
    if (this.pending.length > 500) this.pending = '';
    return lines.filter((l) => l.length > 0);
  }
}

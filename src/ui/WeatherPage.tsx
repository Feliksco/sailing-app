import { useEffect, useRef, useState } from 'preact/hooks';
import { clockTime, degrees } from '../app/format';
import { compassPoint } from '../core/geo';
import { directionHistory, windCategory, type StationReport, type Swing } from '../core/station';
import { fetchStation, STATION, stationError, type StationSnapshot } from '../platform/station';
import { CloseButton } from './icons';

const REFRESH_MS = 60_000;
/** The station writes its files every minute; older than this and it has probably stopped. */
const STALE_MS = 6 * 60_000;

const whole = (v: number | null) => (v == null ? '--' : String(Math.round(v)));
const tenth = (v: number | null) => (v == null ? '--' : v.toFixed(1));
const signed = (v: number | null) => (v == null ? '--' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`);

function trendWord(v: number | null): string {
  if (v == null) return '';
  if (Math.abs(v) < 0.05) return 'steady';
  return v > 0 ? 'rising' : 'falling';
}

/** The club's weather station and harbour camera, full screen over the chart. */
export function WeatherPage({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = useState<StationSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    ref.current?.focus();
    let alive = true;
    let busy = false;
    const load = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const next = await fetchStation();
        if (alive) {
          setSnapshot(next);
          setError(null);
        }
      } catch (e) {
        if (alive) setError(stationError(e));
      } finally {
        busy = false;
        if (alive) {
          setLoading(false);
          setNow(Date.now());
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    const onVisible = () => void load();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const report = snapshot?.report ?? null;
  const updatedAt = snapshot?.updatedAt ?? null;
  const stale = updatedAt != null && now - updatedAt > STALE_MS;

  return (
    <div class="page" role="dialog" aria-modal="true" aria-label="Weather" tabIndex={-1} ref={ref}>
      <div class="page-head">
        <div>
          <h2>Weather</h2>
          <p class="page-sub">{STATION.name}</p>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <div class="page-body">
        <Camera />

        <h3>Station</h3>
        {error && (
          <p class="notice" role="status">
            {error}
            {report && ' Showing the last readings received.'}
          </p>
        )}
        {!error && stale && (
          <p class="notice" role="status">
            The station last reported at {clockTime(updatedAt!, now)}. These readings are old.
          </p>
        )}
        {report ? (
          <>
            <Readings r={report} />
            <p class="fineprint" role="status">
              {updatedAt != null ? `Station reported at ${clockTime(updatedAt, now)}.` : 'Report time unknown.'} Checked every minute while this page is open.
            </p>
            <SpeedChart series={report.speedSeries} />
            <DirectionChart series={report.dirSeries} />
          </>
        ) : (
          !error && <p role="status">{loading ? 'Loading station readings…' : 'No readings yet.'}</p>
        )}

        <h3>More</h3>
        <ul class="links card">
          <li>
            <a href={STATION.warnings} target="_blank" rel="noopener">
              Port Phillip marine warnings (Bureau of Meteorology)
            </a>
          </li>
          <li>
            <a href={STATION.page} target="_blank" rel="noopener">
              The club's own weather page
            </a>
          </li>
        </ul>
        <p class="fineprint">
          Weather station and harbour camera by {STATION.name}, shown with the club's permission. Readings are from the club at Mornington, not from where the
          boat is.
        </p>
      </div>
    </div>
  );
}

function Camera() {
  const [playing, setPlaying] = useState(false);
  const [still, setStill] = useState<string | null>(`https://i.ytimg.com/vi/${STATION.camera}/hqdefault_live.jpg`);
  return (
    <>
      <div class="camera">
        {playing ? (
          <iframe
            src={`https://www.youtube.com/embed/${STATION.camera}?autoplay=1&mute=1&playsinline=1&rel=0`}
            title="Mornington Yacht Club harbour camera, live"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerpolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button type="button" class="camera-start" onClick={() => setPlaying(true)}>
            {still && (
              <img
                src={still}
                alt=""
                onError={() => setStill(still.includes('_live') ? `https://i.ytimg.com/vi/${STATION.camera}/hqdefault.jpg` : null)}
              />
            )}
            <span class="camera-label">
              Play harbour camera
              <small>Live video uses mobile data</small>
            </span>
          </button>
        )}
      </div>
      <p class="camera-links">
        {playing && (
          <button type="button" class="quiet" onClick={() => setPlaying(false)}>
            Stop video
          </button>
        )}
        <a href={`https://www.youtube.com/live/${STATION.camera}`} target="_blank" rel="noopener">
          Open in YouTube
        </a>
      </p>
    </>
  );
}

function Readings({ r }: { r: StationReport }) {
  const category = windCategory(r.windKn);
  const maxCategory = windCategory(r.maxKn);
  return (
    <dl class="wx-grid">
      <div class={`wx-cell ${category ? 'wx-alert' : ''}`}>
        <dt>Wind now</dt>
        <dd>
          <span class="wx-value">{whole(r.windKn)}</span> kn
        </dd>
        {category && <dd class="wx-note">{category}</dd>}
      </div>
      <div class="wx-cell">
        <dt>10 min average</dt>
        <dd>
          <span class="wx-value">{whole(r.avg10Kn)}</span> kn
        </dd>
      </div>
      <div class="wx-cell">
        <dt>20 min average</dt>
        <dd>
          <span class="wx-value">{whole(r.avg20Kn)}</span> kn
        </dd>
      </div>

      <div class="wx-cell wx-wide">
        <dt>Wind from</dt>
        <dd class="wx-direction">
          <Arrow deg={r.dirDeg} />
          <span>
            <span class="wx-value">{r.dirDeg != null ? degrees(r.dirDeg) : '---°'}</span> {r.dirDeg != null ? compassPoint(r.dirDeg) : ''}
          </span>
        </dd>
        <dd class="wx-note">5 min average {r.dirAvg5Deg != null ? `${degrees(r.dirAvg5Deg)} ${compassPoint(r.dirAvg5Deg)}` : '--'}</dd>
      </div>
      <div class={`wx-cell ${maxCategory ? 'wx-alert' : ''}`}>
        <dt>Today's strongest</dt>
        <dd>
          <span class="wx-value">{whole(r.maxKn)}</span> kn
        </dd>
        <dd class="wx-note">
          {r.maxDirDeg != null && `from ${compassPoint(r.maxDirDeg)} `}
          {r.maxTime && `at ${r.maxTime}`}
          {maxCategory && ` · ${maxCategory}`}
        </dd>
      </div>

      <div class="wx-cell wx-wide">
        <dt>Pressure</dt>
        <dd>
          <span class="wx-value">{tenth(r.pressureHpa)}</span> hPa
        </dd>
        <dd class="wx-note">
          1 h {signed(r.trend1hHpa)} {trendWord(r.trend1hHpa)} · 3 h {signed(r.trend3hHpa)} {trendWord(r.trend3hHpa)}
        </dd>
      </div>
      <div class="wx-cell">
        <dt>Air</dt>
        <dd>
          <span class="wx-value">{tenth(r.tempC)}</span> °C
        </dd>
        <dd class="wx-note">
          {tenth(r.minTempC)} to {tenth(r.maxTempC)} today
        </dd>
      </div>
    </dl>
  );
}

/** Points the way the wind is blowing, like a wind arrow on a weather map. */
function Arrow({ deg }: { deg: number | null }) {
  if (deg == null) return null;
  return (
    <svg class="wx-arrow" viewBox="-12 -12 24 24" aria-hidden="true" style={{ transform: `rotate(${deg + 180}deg)` }}>
      <path d={ARROW} />
    </svg>
  );
}

const W = 300;
const H = 96;

function SpeedChart({ series }: { series: (number | null)[] }) {
  const values = series.filter((v): v is number => v != null);
  if (values.length < 2) return null;
  const top = Math.max(10, Math.ceil(Math.max(...values) / 5) * 5);
  const x = (i: number) => (i / (series.length - 1)) * W;
  const y = (v: number) => H - (v / top) * H;
  // Break the line at gaps rather than drawing across them.
  const runs: string[] = [];
  let run: string[] = [];
  series.forEach((v, i) => {
    if (v == null) {
      if (run.length > 1) runs.push(run.join(' '));
      run = [];
    } else run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });
  if (run.length > 1) runs.push(run.join(' '));
  return (
    <figure class="wx-chart">
      <figcaption>Wind speed, last hour</figcaption>
      <div class="wx-plot">
        <span class="wx-axis wx-axis-top">{top} kn</span>
        <span class="wx-axis wx-axis-mid">{top / 2}</span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Wind speed over the last hour, between ${whole(Math.min(...values))} and ${whole(Math.max(...values))} knots`}>
          <line class="wx-grid-line" x1="0" x2={W} y1={H / 2} y2={H / 2} />
          {runs.map((points) => (
            <polyline class="wx-line" points={points} />
          ))}
        </svg>
      </div>
      <div class="wx-time">
        <span>1 h ago</span>
        <span>30 min</span>
        <span>now</span>
      </div>
    </figure>
  );
}

/** Wind steadier than this over the hour is called steady. */
const STEADY_DEG = 15;
const RIM = 80;

/** A point on the compass dial: bearing clockwise from north, distance from the centre. */
function onDial(bearing: number, r: number): string {
  const a = (bearing * Math.PI) / 180;
  return `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
}

function wedgePath(s: Swing): string {
  // A very steady wind would give a sliver too thin to see.
  const width = Math.max(s.widthDeg, 6);
  if (width >= 359.9) return `M0 ${-RIM} A${RIM} ${RIM} 0 1 1 0 ${RIM} A${RIM} ${RIM} 0 1 1 0 ${-RIM} Z`;
  const from = s.midDeg - width / 2;
  return `M0 0 L${onDial(from, RIM)} A${RIM} ${RIM} 0 ${width > 180 ? 1 : 0} 1 ${onDial(from + width, RIM)} Z`;
}

function swingWords(s: Swing | null): string {
  if (!s) return '--';
  if (s.widthDeg > 270) return 'All round';
  const from = compassPoint(s.fromDeg);
  const to = compassPoint(s.toDeg);
  return from === to ? compassPoint(s.midDeg) : `${from} to ${to}`;
}

const ARROW = 'M0 -10 L6 4 L0 1 L-6 4 Z';
const DIAL_TICKS = Array.from({ length: 12 }, (_, i) => i * 30);
const DIAL_LETTERS: [string, number][] = [
  ['N', 0],
  ['E', 90],
  ['S', 180],
  ['W', 270],
];

/**
 * A compass for where the wind is from and how far it has swung, over a row of
 * arrows for how it got there. Arrows point the way the wind is blowing.
 */
function DirectionChart({ series }: { series: (number | null)[] }) {
  const h = directionHistory(series);
  if (!h) return null;
  const now = h.nowDeg;
  const steady = h.changeDeg != null && Math.abs(h.changeDeg) < STEADY_DEG;
  return (
    <figure class="wx-chart">
      <figcaption>Wind direction, last hour</figcaption>
      <div class="wx-wind">
        <div class="wx-rose">
          <svg viewBox="-102 -102 204 204" role="img" aria-label={now != null ? `Compass. Wind from ${compassPoint(now)}, ${degrees(now)}` : 'Compass'}>
            <circle class="wx-rose-face" r={RIM} />
            {DIAL_TICKS.map((b) => {
              const [x1, y1] = onDial(b, RIM).split(' ');
              const [x2, y2] = onDial(b, b % 90 ? 74 : 69).split(' ');
              return <line class="wx-rose-tick" x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
            <path class="wx-rose-hour" d={wedgePath(h.hour)} />
            {h.recent && <path class="wx-rose-recent" d={wedgePath(h.recent)} />}
            {now != null && (
              <g>
                <line class="wx-rose-shaft" x1={onDial(now, RIM).split(' ')[0]} y1={onDial(now, RIM).split(' ')[1]} x2={onDial(now + 180, 40).split(' ')[0]} y2={onDial(now + 180, 40).split(' ')[1]} />
                <path class="wx-rose-head" d="M0 -13 L9 6 L0 2 L-9 6 Z" transform={`translate(${onDial(now + 180, 46)}) rotate(${(now + 180).toFixed(1)})`} />
                <circle class="wx-rose-tail" cx={onDial(now, RIM).split(' ')[0]} cy={onDial(now, RIM).split(' ')[1]} r="5.5" />
              </g>
            )}
            {DIAL_LETTERS.map(([letter, b]) => {
              const [x, y] = onDial(b, 92).split(' ');
              return (
                <text class={b ? 'wx-rose-letter' : 'wx-rose-letter wx-rose-north'} x={x} y={y}>
                  {letter}
                </text>
              );
            })}
          </svg>
          <dl class="wx-facts">
            <div>
              <span class="wx-key wx-key-now" aria-hidden="true">
                {now != null && (
                  <svg viewBox="-12 -12 24 24">
                    <path d={ARROW} transform={`rotate(${(now + 180).toFixed(1)})`} />
                  </svg>
                )}
              </span>
              <dt>Last 5 min, from</dt>
              <dd class="wx-facts-main">{now != null ? `${compassPoint(now)} ${degrees(now)}` : '--'}</dd>
            </div>
            <div>
              <span class="wx-key wx-key-recent" aria-hidden="true" />
              <dt>Last 10 min</dt>
              <dd>{swingWords(h.recent)}</dd>
            </div>
            <div>
              <span class="wx-key wx-key-hour" aria-hidden="true" />
              <dt>Last hour</dt>
              <dd>{swingWords(h.hour)}</dd>
            </div>
            {h.changeDeg != null && (
              <div>
                <span class="wx-key" aria-hidden="true" />
                <dt>Over the hour</dt>
                <dd>
                  {steady ? 'Steady' : `${h.changeDeg > 0 ? 'Veered' : 'Backed'} ${Math.round(Math.abs(h.changeDeg))}°`}
                  {!steady && h.startDeg != null && h.endDeg != null && (
                    <small>
                      {compassPoint(h.startDeg)} round to {compassPoint(h.endDeg)}
                    </small>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </div>
        <div class="wx-trail" role="img" aria-label="Wind direction every five minutes over the last hour, oldest on the left">
          {h.fives.map((deg, i) => (
            <svg viewBox="-13 -13 26 26" class={i === 11 ? 'wx-trail-now' : undefined}>
              {i === 11 && deg != null && <circle r="11.5" />}
              {deg != null && <path d={ARROW} transform={`scale(${i === 11 ? 0.82 : 1.02}) rotate(${(deg + 180).toFixed(1)})`} />}
            </svg>
          ))}
        </div>
        <div class="wx-time wx-trail-time">
          <span>1 h ago</span>
          <span>30 min</span>
          <span>now</span>
        </div>
      </div>
      <p class="fineprint">Arrows point the way the wind is blowing, with north up. Each small arrow is five minutes.</p>
    </figure>
  );
}

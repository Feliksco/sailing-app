import { useState } from 'preact/hooks';
import { clearRoute, clearTrack, describeWind, removeTackPoints, startTracking, stopDemo, stopTracking, suggestTurns } from '../app/actions';
import { clockTime, degrees, duration, knots, nm } from '../app/format';
import { setState, useStore } from '../app/store';
import type { LegPlan } from '../core/eta';
import { averageSog, trackLengthNm, type SpeedBucket } from '../core/track';

export function PlanSheet({ onSettings }: { onSettings: () => void }) {
  const s = useStore((x) => x);
  const [open, setOpen] = useState(false);
  const { plan, route, now } = s;
  const hasRoute = route.marks.length > 0 && route.next < route.marks.length;
  const tackPoints = route.marks.filter((m, i) => m.kind === 'tack' && i >= route.next).length;

  return (
    <footer class={`sheet ${open ? 'sheet-open' : ''}`}>
      {open && (
        <div class="sheet-body">
          <h2>Passage plan</h2>
          {!hasRoute && <p class="empty">No route yet. Choose Edit route, then tap the chart where you are going.</p>}
          {hasRoute && !s.planFromBoat && plan.legs.length === 0 && (
            <p class="empty">Start tracking to time this from where the boat is, or add a second point to plan between two places.</p>
          )}
          {plan.legs.length > 0 && (
            <ol class="legs">
              {plan.legs.map((leg) => (
                <Leg key={leg.markId} leg={leg} now={now} />
              ))}
            </ol>
          )}
          {hasRoute && (
            <div class="row-actions">
              {tackPoints > 0 && (
                <button type="button" class="quiet" onClick={removeTackPoints}>
                  Remove tack points
                </button>
              )}
              <button
                type="button"
                class="quiet danger"
                onClick={() => {
                  if (confirm('Clear the whole route?')) clearRoute();
                }}
              >
                Clear route
              </button>
            </div>
          )}

          <h2>Speed</h2>
          <SpeedLog history={s.history} now={now} trackNm={trackLengthNm(s.track)} perf={s.perf.live} perfLong={s.perf.longTerm} perfFresh={s.perf.updatedAt > 0 && now - s.perf.updatedAt < 20 * 60_000} />
          {s.track.length > 0 && !s.demo && (
            <div class="row-actions">
              <button
                type="button"
                class="quiet danger"
                onClick={() => {
                  if (confirm('Clear the track line and speed log?')) clearTrack();
                }}
              >
                Clear track and speed log
              </button>
            </div>
          )}
          <p class="fineprint">
            Tack suggestions and ETA know nothing about land, depth, tide or traffic. Check every leg on a proper chart.
          </p>
        </div>
      )}

      <nav class="bar">
        {s.demo ? (
          <button type="button" class="primary" onClick={() => stopDemo()}>
            Stop demo
          </button>
        ) : s.tracking === 'off' ? (
          <button type="button" class="primary" onClick={() => void startTracking()}>
            Start tracking
          </button>
        ) : (
          <button type="button" class="primary primary-on" onClick={() => void stopTracking()}>
            {s.tracking === 'starting' ? 'Finding GPS…' : 'Stop tracking'}
          </button>
        )}
        <button type="button" aria-pressed={s.editing} onClick={() => setState({ editing: !s.editing })}>
          {s.editing ? 'Done' : 'Edit route'}
        </button>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide plan' : 'Plan'}
        </button>
        <button type="button" onClick={onSettings}>
          Settings
        </button>
      </nav>
    </footer>
  );
}

function Leg({ leg, now }: { leg: LegPlan; now: number }) {
  const [added, setAdded] = useState<string | null>(null);
  const turn = leg.mode === 'beat' ? 'tack' : 'gybe';
  const suggest = (n: number) => {
    const count = suggestTurns(leg.markId, n);
    setAdded(count === 0 ? `No ${turn} needed in the wind expected here.` : null);
  };
  return (
    <li class="leg">
      <div class="leg-head">
        <span class="leg-name">{leg.name}</span>
        <span class="leg-eta">{leg.eta != null ? clockTime(leg.eta, now) : '--:--'}</span>
      </div>
      <dl class="leg-facts">
        <div>
          <dt>Course</dt>
          <dd>{degrees(leg.bearing)}</dd>
        </div>
        <div>
          <dt>Distance</dt>
          <dd>{nm(leg.distNm)} nm</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd>{leg.speedKn != null ? `${knots(leg.speedKn)} kn` : '--'}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{leg.durationMs != null ? duration(leg.durationMs) : '--'}</dd>
        </div>
        <div>
          <dt>Wind</dt>
          <dd>{leg.wind ? describeWind(leg.wind) : '--'}</dd>
        </div>
        <div>
          <dt>Off the bow</dt>
          <dd>
            {leg.twa != null && leg.tack ? (
              <span class={`tack tack-${leg.tack}`}>
                {leg.tack === 'port' ? 'Port' : 'Stbd'} {Math.round(leg.twa)}°
              </span>
            ) : (
              '--'
            )}
          </dd>
        </div>
      </dl>
      {(leg.mode === 'beat' || leg.mode === 'run') && (
        <div class="leg-warning">
          <p>
            {leg.mode === 'beat'
              ? `Too close to the wind to sail straight. The time assumes you tack your way up.`
              : `Nearly dead downwind. The time assumes you gybe down at a faster angle.`}
          </p>
          <div class="suggest">
            <span>Add {turn} points:</span>
            {[1, 3, 5].map((n) => (
              <button type="button" key={n} onClick={() => suggest(n)} aria-label={`Add ${n} ${turn} point${n > 1 ? 's' : ''}`}>
                {n}
              </button>
            ))}
          </div>
          {added && <p>{added}</p>}
        </div>
      )}
      {leg.mode === 'motor' && <p class="leg-note">Light wind: the time assumes you motor.</p>}
    </li>
  );
}

function SpeedLog({ history, now, trackNm, perf, perfLong, perfFresh }: { history: SpeedBucket[]; now: number; trackNm: number; perf: number; perfLong: number; perfFresh: boolean }) {
  const windowMs = 2 * 3600_000;
  const recent = history.filter((b) => b.t >= now - windowMs);
  if (recent.length < 2) {
    return <p class="empty">Your speed over the last two hours shows here once you are tracking.</p>;
  }
  const max = Math.max(...recent.map((b) => b.kn));
  const top = Math.max(4, Math.ceil(max));
  const W = 320;
  const H = 72;
  const x = (t: number) => ((t - (now - windowMs)) / windowMs) * W;
  const y = (kn: number) => H - (kn / top) * H;
  const points = recent.map((b) => `${x(b.t).toFixed(1)},${y(b.kn).toFixed(1)}`).join(' ');
  const avg = averageSog(history, now, windowMs) ?? 0;
  return (
    <div class="speedlog">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Speed over the last two hours, average ${knots(avg)} knots, top ${knots(max)} knots`}>
        <line x1="0" x2={W} y1={y(avg)} y2={y(avg)} class="speedlog-avg" />
        <polyline points={points} class="speedlog-line" />
      </svg>
      <div class="speedlog-scale">
        <span>2 h ago</span>
        <span>top of chart {top} kn</span>
        <span>now</span>
      </div>
      <dl class="leg-facts">
        <div>
          <dt>Average</dt>
          <dd>{knots(avg)} kn</dd>
        </div>
        <div>
          <dt>Fastest</dt>
          <dd>{knots(max)} kn</dd>
        </div>
        <div>
          <dt>Logged</dt>
          <dd>{nm(trackNm)} nm</dd>
        </div>
      </dl>
      <p class="leg-note">
        {perfFresh
          ? `Right now you are sailing at ${Math.round(perf * 100)}% of what the boat model expects; your long-run figure is ${Math.round(perfLong * 100)}%. The ETA uses both.`
          : `Your long-run figure is ${Math.round(perfLong * 100)}% of what the boat model expects. The ETA uses it until you are moving.`}
      </p>
    </div>
  );
}

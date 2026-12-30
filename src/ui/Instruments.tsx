import { currentWind } from '../app/actions';
import { ago, clockTime, degrees, duration, knots, nm } from '../app/format';
import { fresh, useStore, type AppState } from '../app/store';
import { tackFor } from '../core/eta';
import { angleDiff, bearingDeg, compassPoint, distanceNm } from '../core/geo';
import { markName } from '../core/route';
import { averageSog } from '../core/track';
import { manualActive } from '../core/wind';
import { isNative, openLocationSettings } from '../platform/native';

interface EtaInfo {
  /** Short label above the time, e.g. "Arrive" or "Arrive Sun". */
  label: string;
  /** The time itself, or a stand-in when there is none. */
  time: string;
  detail: string;
  basis: string | null;
  /** Plain distance-over-speed arrival time, as a cross-check. */
  simple: string | null;
  arrived: boolean;
}

function etaInfo(s: AppState): EtaInfo {
  const { plan, route, now } = s;
  const hasRoute = route.marks.length > 0;
  const arrived = hasRoute && route.next >= route.marks.length;
  const recent = averageSog(s.history, now, 3 * 60_000);
  const simpleEta = plan.totalNm > 0 && recent != null && recent > 0.5 ? now + (plan.totalNm / recent) * 3600_000 : null;

  let label = 'Arrive';
  let time = '--:--';
  let detail = 'Plot a route to see when you will arrive.';
  if (arrived) {
    time = 'Arrived';
    detail = `${markName(route, route.marks.length - 1)} reached.`;
  } else if (hasRoute && plan.eta != null) {
    const [hm, day] = clockTime(plan.eta, now).split(' ');
    time = hm;
    if (day) label = `Arrive ${day}`;
    detail = `in ${duration(plan.eta - now)}, ${nm(plan.totalNm)} nm to go`;
  } else if (hasRoute && plan.legs.length === 0) {
    detail = 'Start tracking to get an ETA from where the boat is.';
  } else if (hasRoute) {
    detail = `${nm(plan.totalNm)} nm to go. No wind data or speed yet to time it.`;
  }

  const basis =
    arrived || !hasRoute || plan.eta == null
      ? null
      : plan.basis === 'wind'
        ? s.planFromBoat
          ? 'From the wind forecast and how you are sailing'
          : 'From the wind forecast, leaving the first point now'
        : 'From your average speed (no wind data)';

  return {
    label,
    time,
    detail,
    basis,
    simple: simpleEta != null && plan.basis === 'wind' && !arrived ? clockTime(simpleEta, now) : null,
    arrived,
  };
}

/** The slim strip across the top of the chart. */
export function Instruments({ onWind, onPlan }: { onWind: () => void; onPlan: () => void }) {
  const s = useStore((x) => x);
  const { route, fix, now } = s;
  const eta = etaInfo(s);
  const wind = currentWind(fix, now);
  const manual = manualActive(s.manualWind, now);
  const target = route.marks[route.next];
  const fixAge = fix ? now - fix.t : 0;
  const fixLost = s.tracking === 'on' && fix != null && fixAge > 60_000;
  const live = s.tracking === 'on' && fix != null && !fixLost;
  const demoDone = s.demo && eta.arrived;
  const heading = target != null && fix != null;

  // Always say in words what the app is doing, except while the line below
  // (where you are heading) is live and says it for itself.
  const status: { tone: 'good' | 'soft' | 'bad'; text: string } | null = s.gpsError
    ? { tone: 'bad', text: s.gpsError }
    : fixLost
      ? { tone: 'bad', text: `GPS fix lost ${ago(fixAge)}. Figures are from the last fix.` }
      : s.demo
        ? { tone: 'soft', text: demoDone ? 'Demo finished. Stop it to go back to your own position.' : 'Demo at 20× speed, not your position' }
        : s.tracking === 'off'
          ? { tone: 'soft', text: heading ? 'Not tracking. Figures are from your last position.' : 'Not tracking' }
          : !live
            ? { tone: 'soft', text: 'Finding GPS…' }
            : heading
              ? null
              : { tone: 'good', text: 'Tracking' };

  return (
    <header class="instruments">
      <section class="gauges">
        <button type="button" class="gauge gauge-button" onClick={onPlan} aria-label={`${eta.label} ${eta.time}. ${eta.detail} Open the passage plan.`}>
          <span class="label">{eta.label}</span>
          <span class={`value ${eta.arrived ? 'value-word' : ''}`}>{eta.time}</span>
        </button>
        <div class="gauge">
          <span class="label">Speed</span>
          <span class="value">
            {live ? knots(s.sogKn) : '--'}
            <small> kn</small>
          </span>
        </div>
        <div class="gauge">
          <span class="label">Course</span>
          <span class="value">{live && fix.cogDeg != null && s.sogKn > 0.3 ? degrees(fix.cogDeg) : '---°'}</span>
        </div>
        <button type="button" class="gauge gauge-button" onClick={onWind} aria-label="Wind: open wind details">
          <span class="label">{manual ? 'Your wind' : 'Wind'}</span>
          <span class="value">
            {wind ? Math.round(wind.speedKn) : '--'}
            <small> kn {wind ? compassPoint(wind.dirDeg) : ''}</small>
          </span>
        </button>
      </section>

      <BoatRow s={s} />

      {status && (
        <p class={`status tone-${status.tone}`} role="status">
          <span class="status-body">
            {status.text}
            {s.gpsDenied && isNative && (
              <button type="button" class="quiet status-action" onClick={openLocationSettings}>
                Open settings
              </button>
            )}
          </span>
        </p>
      )}

      {target && fix && (
        <section class={`next tone-${live && !s.demo ? 'good' : fixLost ? 'bad' : 'soft'}`} aria-label={`${live ? 'Tracking. ' : ''}Next: ${markName(route, route.next)}`}>
          <span class="dot" />
          <span class="next-name">{markName(route, route.next)}</span>
          {wind && <TackChip windDir={wind.dirDeg} heading={bearingDeg(fix, target)} />}
          <span class="next-figure">{degrees(bearingDeg(fix, target))}</span>
          <span class="next-figure">{nm(distanceNm(fix, target))} nm</span>
        </section>
      )}

    </header>
  );
}

/** Readings from the boat's own sensor. Only there once a sensor has been set up. */
function BoatRow({ s }: { s: AppState }) {
  const at = Date.now();
  const depth = fresh(s.instruments.depth, at);
  const water = fresh(s.instruments.waterSpeed, at);
  const heel = fresh(s.instruments.heel, at);
  const temp = fresh(s.instruments.waterTemp, at);
  const any = depth != null || water != null || heel != null || temp != null;
  const sensor = s.settings.sensor;
  if (!sensor && !any) return null;
  if (!any) {
    return (
      <p class="status tone-soft" role="status">
        {s.sensorStatus === 'connected' ? `${sensor?.name ?? 'Sensor'} connected, waiting for readings` : `Looking for ${sensor?.name ?? 'the sensor'}…`}
      </p>
    );
  }
  return (
    <section class="gauges gauges-boat" aria-label="Boat instruments">
      <div class="gauge">
        <span class="label">Depth</span>
        <span class="value">
          {depth != null ? depth.toFixed(depth < 20 ? 1 : 0) : '--'}
          <small> m</small>
        </span>
      </div>
      <div class="gauge">
        <span class="label">Water speed</span>
        <span class="value">
          {water != null ? water.toFixed(1) : '--'}
          <small> kn</small>
        </span>
      </div>
      <div class="gauge">
        <span class="label">Heel</span>
        <span class="value">{heel != null ? `${Math.round(Math.abs(heel))}°` : '--°'}</span>
      </div>
      <div class="gauge">
        <span class="label">Water temp</span>
        <span class="value">
          {temp != null ? temp.toFixed(1) : '--'}
          <small> °C</small>
        </span>
      </div>
    </section>
  );
}

/** The arrival time spelled out in full, shown at the top of the plan drawer. */
export function EtaSummary() {
  const eta = etaInfo(useStore((x) => x));
  return (
    <section class="eta" aria-live="polite">
      <div class="eta-main">
        <span class="label">{eta.label}</span>
        <strong class="eta-time">{eta.time}</strong>
      </div>
      <div class="eta-side">
        <p class="eta-detail">{eta.detail}</p>
        {eta.basis && <p class="eta-basis">{eta.basis}</p>}
        {eta.simple && <p class="eta-basis">At your current speed: {eta.simple}</p>}
      </div>
    </section>
  );
}

function TackChip({ windDir, heading }: { windDir: number; heading: number }) {
  const off = Math.abs(angleDiff(windDir, heading));
  const tack = tackFor(windDir, heading);
  return (
    <span class={`tack tack-${tack}`} title={`Wind ${Math.round(off)}° off the bow, ${tack} tack`}>
      {tack === 'port' ? 'Port' : 'Stbd'} {Math.round(off)}°
    </span>
  );
}

import { useState } from 'preact/hooks';
import { clearManualWind, describeWind, refreshWind, setManualWind } from '../app/actions';
import { ago, duration } from '../app/format';
import { useStore } from '../app/store';
import { compassPoint } from '../core/geo';
import { forecastAt, MANUAL_WIND_TTL_MS, manualActive } from '../core/wind';
import { Modal } from './Modal';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function WindDialog({ onClose }: { onClose: () => void }) {
  const s = useStore((x) => x);
  const pos = s.fix ?? s.route.marks[s.route.next] ?? s.mapCenter;
  const forecast = pos ? forecastAt(s.wind, pos, s.now) : null;
  const manual = manualActive(s.manualWind, s.now) ? s.manualWind : null;
  const seed = manual ?? forecast;
  const [speed, setSpeed] = useState(seed ? String(Math.round(seed.speedKn)) : '');
  const [dir, setDir] = useState(seed ? String(Math.round(seed.dirDeg)) : '');

  const speedKn = Number(speed);
  const dirDeg = Number(dir);
  const valid = speed !== '' && dir !== '' && speedKn >= 0 && speedKn <= 80 && dirDeg >= 0 && dirDeg <= 360;

  return (
    <Modal title="Wind" onClose={onClose}>
      <h3>Forecast where you are</h3>
      <div class="card card-text">
      {forecast ? (
        <p>
          {describeWind(forecast)} ({Math.round(forecast.dirDeg)}°){forecast.gustKn != null ? `, gusts ${Math.round(forecast.gustKn)} kn` : ''}. Updated{' '}
          {s.wind ? ago(Date.now() - s.wind.fetchedAt) : ''}.
        </p>
      ) : (
        <p>{pos ? 'No forecast loaded yet.' : 'Start tracking or plot a route, and the forecast for that area loads here.'}</p>
      )}
      {s.windError && <p class="notice">{s.windError}</p>}
      <p class="fineprint">A model forecast on a grid of a few kilometres, updated hourly. Near land the real wind is often different.</p>
      <div class="button-row">
        <button type="button" disabled={s.windStatus === 'loading' || !pos} onClick={() => void refreshWind()}>
          {s.windStatus === 'loading' ? 'Loading forecast…' : 'Refresh forecast'}
        </button>
      </div>
      </div>

      <h3>What you see on the water</h3>
      <div class="card">
      <div class="card-text">
      {manual ? (
        <p>
          Using your wind: {describeWind(manual)} ({Math.round(manual.dirDeg)}°), set {ago(s.now - manual.setAt)}. Back to the forecast in{' '}
          {duration(MANUAL_WIND_TTL_MS - (s.now - manual.setAt))}.
        </p>
      ) : (
        <p>If the real wind differs, enter it here. The ETA uses it for three hours, then goes back to the forecast.</p>
      )}
      </div>
        <label class="row">
          <span class="row-label">Speed, knots</span>
          <input type="number" inputMode="decimal" min="0" max="80" value={speed} onInput={(e) => setSpeed(e.currentTarget.value)} />
        </label>
        <label class="row">
          <span class="row-label">From, degrees true</span>
          <input type="number" inputMode="numeric" min="0" max="360" value={dir} onInput={(e) => setDir(e.currentTarget.value)} />
        </label>
      <div class="compass" role="group" aria-label="Wind from">
        {POINTS.map((p, i) => (
          <button type="button" key={p} aria-pressed={dir !== '' && compassPoint(dirDeg) === p} onClick={() => setDir(String(i * 45))}>
            {p}
          </button>
        ))}
      </div>
      </div>
      <div class="row-actions">
        <button
          type="button"
          class="primary"
          disabled={!valid}
          onClick={() => {
            setManualWind(speedKn, dirDeg % 360);
            onClose();
          }}
        >
          Use this wind
        </button>
        {manual && (
          <button
            type="button"
            onClick={() => {
              clearManualWind();
              onClose();
            }}
          >
            Go back to the forecast
          </button>
        )}
      </div>
    </Modal>
  );
}

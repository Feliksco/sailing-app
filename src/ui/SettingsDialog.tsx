import { useState } from 'preact/hooks';
import { forgetSensor, pairSensor, resetPerformance, startDemo, stopDemo, updateSettings } from '../app/actions';
import { useStore, type BaseLayer, type Look } from '../app/store';
import { isNative } from '../platform/native';
import { Modal } from './Modal';
import { Segmented } from './Segmented';

const SENSOR_STATUS = {
  off: 'Not connected.',
  connecting: 'Connecting…',
  connected: 'Connected.',
  reconnecting: 'Out of reach. Still trying.',
} as const;

const SENSOR_TONE = { off: 'soft', connecting: 'soft', connected: 'good', reconnecting: 'bad' } as const;

function SensorSettings() {
  const sensor = useStore((s) => s.settings.sensor);
  const status = useStore((s) => s.sensorStatus);
  const error = useStore((s) => s.sensorError);
  const [busy, setBusy] = useState(false);

  const pair = (showAll: boolean) => async () => {
    setBusy(true);
    await pairSensor(showAll);
    setBusy(false);
  };

  return (
    <div class="card card-text">
      {sensor ? (
        <>
          <p>
            <strong>{sensor.name}</strong>
          </p>
          <p class={`status tone-${SENSOR_TONE[status]}`} role="status">
            {SENSOR_STATUS[status]}
          </p>
          <div class="button-row">
            <button type="button" class="quiet" onClick={() => void forgetSensor()}>
              Forget this sensor
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Show depth, water speed and heel from an Airmar Bluetooth sensor such as the DST810.</p>
          <div class="button-row">
            <button type="button" disabled={busy} onClick={pair(false)}>
              Find my sensor
            </button>
            <button type="button" class="quiet" disabled={busy} onClick={pair(true)}>
              List every Bluetooth device
            </button>
          </div>
        </>
      )}
      {error && (
        <p class="notice" role="status">
          {error}
        </p>
      )}
      <p class="fineprint">
        Close the Airmar CAST app first: the sensor talks to one app at a time. This app only listens and never changes the sensor's settings. Depth is as the
        sensor reports it, which is below the transducer unless an offset was set in CAST. Wind instruments are not on this link.
      </p>
    </div>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.settings);
  const demo = useStore((s) => s.demo);
  const perf = useStore((s) => s.perf.longTerm);
  const [message, setMessage] = useState<string | null>(null);

  const number = (key: 'boatLengthFt' | 'arrivalM' | 'motorBelowKn' | 'motorSpeedKn', min: number, max: number) => (e: Event) => {
    const v = Number((e.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(v) && v >= min && v <= max) updateSettings({ [key]: v });
  };

  return (
    <Modal title="Settings" onClose={onClose}>
      <h3>Boat</h3>
      <div class="card">
        <label class="row">
          <span class="row-label">Length, feet</span>
          <input type="number" inputMode="decimal" min="16" max="80" value={settings.boatLengthFt} onChange={number('boatLengthFt', 16, 80)} />
        </label>
        <label class="row">
          <span class="row-label">Count a mark as reached within, metres</span>
          <input type="number" inputMode="numeric" min="20" max="1000" step="10" value={settings.arrivalM} onChange={number('arrivalM', 20, 1000)} />
        </label>
        <div class="card-foot">
          <p class="fineprint">
            Speeds come from a typical cruising keelboat scaled to this length, then corrected by how you actually sail (currently {Math.round(perf * 100)}% of
            the model).
          </p>
          <button
            type="button"
            class="quiet"
            onClick={() => {
              resetPerformance();
              setMessage('Learned performance reset.');
            }}
          >
            Reset what it has learned
          </button>
        </div>
      </div>

      <h3>Light wind</h3>
      <div class="card">
        <label class="row">
          <span class="row-label">Assume I motor when sailing would be too slow</span>
          <input type="checkbox" role="switch" class="toggle" checked={settings.motorEnabled} onChange={(e) => updateSettings({ motorEnabled: e.currentTarget.checked })} />
        </label>
        {settings.motorEnabled && (
          <>
            <label class="row">
              <span class="row-label">Motor when under, knots</span>
              <input type="number" inputMode="decimal" min="0.5" max="6" step="0.5" value={settings.motorBelowKn} onChange={number('motorBelowKn', 0.5, 6)} />
            </label>
            <label class="row">
              <span class="row-label">Motoring speed, knots</span>
              <input type="number" inputMode="decimal" min="2" max="12" step="0.5" value={settings.motorSpeedKn} onChange={number('motorSpeedKn', 2, 12)} />
            </label>
          </>
        )}
      </div>

      <h3>Boat instruments</h3>
      {isNative ? (
        <SensorSettings />
      ) : (
        <p class="fineprint">Connecting to the boat's Bluetooth sensor needs the Android app.</p>
      )}

      <h3>Chart</h3>
      <div class="card">
        <div class="row-stack">
          <span class="row-label">Background</span>
          <Segmented<BaseLayer>
            label="Chart background"
            value={settings.baseLayer}
            onChange={(baseLayer) => updateSettings({ baseLayer })}
            options={[
              { value: 'chart', label: 'Map' },
              { value: 'depth', label: 'Depth' },
              { value: 'satellite', label: 'Satellite' },
            ]}
          />
        </div>
        <label class="row">
          <span class="row-label">Show buoys, lights and other sea marks</span>
          <input type="checkbox" role="switch" class="toggle" checked={settings.seamarks} onChange={(e) => updateSettings({ seamarks: e.currentTarget.checked })} />
        </label>
      </div>

      <h3>Screen</h3>
      <div class="card">
        <div class="row-stack">
          <span class="row-label">Colours</span>
          <Segmented<Look>
            label="Colours"
            value={settings.look}
            onChange={(look) => updateSettings({ look })}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'night', label: 'Night' },
            ]}
          />
          <p class="fineprint">Light is easier to read in bright sun. Night is red on black, to keep your eyes adjusted to the dark.</p>
        </div>
        <label class="row">
          <span class="row-label">Keep the screen on while tracking</span>
          <input type="checkbox" role="switch" class="toggle" checked={settings.keepAwake} onChange={(e) => updateSettings({ keepAwake: e.currentTarget.checked })} />
        </label>
      </div>

      <h3>Try it ashore</h3>
      <div class="card card-text">
        <p>The demo sails a simulated boat along your route at 20× speed, tacking where it has to, so you can watch the ETA work.</p>
        <div class="button-row">
          <button
            type="button"
            class={demo ? 'primary-on' : ''}
            onClick={async () => {
              if (demo) {
                stopDemo();
                return;
              }
              const problem = await startDemo();
              if (problem) setMessage(problem);
              else onClose();
            }}
          >
            {demo ? 'Stop demo' : 'Run demo'}
          </button>
        </div>
      </div>
      {message && (
        <p class="notice notice-info" role="status">
          {message}
        </p>
      )}

      <h3>Before you rely on it</h3>
      <p class="fineprint">
        This is an aid, not a certified chart plotter. The maps are not official nautical charts and can be missing depths, rocks and marks. Wind is a
        forecast. Keep proper charts and a lookout.
      </p>
      {!isNative && (
        <p class="fineprint">You are using the browser version, which only tracks while this page is open with the screen on. The Android app tracks in the background.</p>
      )}
    </Modal>
  );
}

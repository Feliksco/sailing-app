import { useState } from 'preact/hooks';
import { forgetSensor, pairSensor, resetPerformance, startDemo, stopDemo, updateSettings } from '../app/actions';
import { useStore, type BaseLayer } from '../app/store';
import { isNative } from '../platform/native';
import { Modal } from './Modal';

const SENSOR_STATUS = {
  off: 'Not connected.',
  connecting: 'Connecting…',
  connected: 'Connected.',
  reconnecting: 'Out of reach. Still trying.',
} as const;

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
    <>
      {sensor ? (
        <>
          <p>
            <strong>{sensor.name}</strong>: {SENSOR_STATUS[status]}
          </p>
          <button type="button" class="quiet" onClick={() => void forgetSensor()}>
            Forget this sensor
          </button>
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
    </>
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
      <div class="fields">
        <label>
          Length, feet
          <input type="number" inputMode="decimal" min="16" max="80" value={settings.boatLengthFt} onChange={number('boatLengthFt', 16, 80)} />
        </label>
        <label>
          Count a mark as reached within, metres
          <input type="number" inputMode="numeric" min="20" max="1000" step="10" value={settings.arrivalM} onChange={number('arrivalM', 20, 1000)} />
        </label>
      </div>
      <p class="fineprint">
        Speeds come from a typical cruising keelboat scaled to this length, then corrected by how you actually sail (currently {Math.round(perf * 100)}% of the
        model).
      </p>
      <button
        type="button"
        class="quiet"
        onClick={() => {
          resetPerformance();
          setMessage('Learned performance reset.');
        }}
      >
        Reset what it has learned about your boat
      </button>

      <h3>Light wind</h3>
      <label class="check">
        <input type="checkbox" checked={settings.motorEnabled} onChange={(e) => updateSettings({ motorEnabled: e.currentTarget.checked })} />
        Assume I motor when sailing would be too slow
      </label>
      {settings.motorEnabled && (
        <div class="fields">
          <label>
            Motor when under, knots
            <input type="number" inputMode="decimal" min="0.5" max="6" step="0.5" value={settings.motorBelowKn} onChange={number('motorBelowKn', 0.5, 6)} />
          </label>
          <label>
            Motoring speed, knots
            <input type="number" inputMode="decimal" min="2" max="12" step="0.5" value={settings.motorSpeedKn} onChange={number('motorSpeedKn', 2, 12)} />
          </label>
        </div>
      )}

      <h3>Boat instruments</h3>
      {isNative ? (
        <SensorSettings />
      ) : (
        <p class="fineprint">Connecting to the boat's Bluetooth sensor needs the Android app.</p>
      )}

      <h3>Chart</h3>
      <label>
        Background
        <select value={settings.baseLayer} onChange={(e) => updateSettings({ baseLayer: e.currentTarget.value as BaseLayer })}>
          <option value="chart">Map (OpenStreetMap)</option>
          <option value="depth">Ocean depth shading</option>
          <option value="satellite">Satellite</option>
        </select>
      </label>
      <label class="check">
        <input type="checkbox" checked={settings.seamarks} onChange={(e) => updateSettings({ seamarks: e.currentTarget.checked })} />
        Show buoys, lights and other sea marks
      </label>
      <label class="check">
        <input type="checkbox" checked={settings.night} onChange={(e) => updateSettings({ night: e.currentTarget.checked })} />
        Night colours
      </label>
      <label class="check">
        <input type="checkbox" checked={settings.keepAwake} onChange={(e) => updateSettings({ keepAwake: e.currentTarget.checked })} />
        Keep the screen on while tracking
      </label>

      <h3>Try it ashore</h3>
      <p>The demo sails a simulated boat along your route at 20× speed, tacking where it has to, so you can watch the ETA work.</p>
      <button
        type="button"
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

// Bluetooth link to the boat's instruments. Airmar smart sensors (DST810 and
// family) send plain NMEA 0183 text over the Nordic UART service.

import { BleClient, dataViewToText } from '@capacitor-community/bluetooth-le';

const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
/** The characteristic the sensor talks on. The app never writes to the sensor. */
const UART_FROM_SENSOR = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

export interface SensorDevice {
  id: string;
  name: string;
}

let ready: Promise<void> | null = null;

function initialize(): Promise<void> {
  if (!ready) {
    ready = BleClient.initialize().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/** Plain-language reason for a Bluetooth failure. Empty when the user just cancelled. */
export function sensorError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/cancel/i.test(text)) return '';
  if (/denied|permission|not authorized/i.test(text)) return 'Bluetooth permission is off. Allow Nearby devices for this app in the phone settings.';
  if (/disabled|not enabled|turned off|unsupported|not available/i.test(text)) return 'Bluetooth is off or not available on this phone.';
  if (/no device found/i.test(text)) return 'No sensor found nearby. Check it has power and that the Airmar CAST app is closed.';
  if (/timeout|timed out|connection failed/i.test(text)) {
    return 'The sensor did not answer. Check it has power, and close the Airmar CAST app: the sensor talks to one app at a time.';
  }
  return 'Could not reach the sensor (' + text + ').';
}

/**
 * Show the phone's list of nearby sensors and return the one picked.
 * `showAll` lists every Bluetooth device, for sensors with unexpected names.
 */
export async function chooseSensor(showAll: boolean): Promise<SensorDevice> {
  await initialize();
  if (!(await BleClient.isEnabled())) throw new Error('Bluetooth is disabled');
  const device = await BleClient.requestDevice(
    showAll ? { optionalServices: [UART_SERVICE] } : { namePrefix: 'DST', optionalServices: [UART_SERVICE] },
  );
  return { id: device.deviceId, name: device.name ?? 'Sensor' };
}

/** Connect and start receiving text. Resolves once the sensor is connected. */
export async function openSensor(id: string, onText: (text: string) => void, onLost: () => void): Promise<void> {
  await initialize();
  // Clear any half-open link left from a previous attempt.
  await BleClient.disconnect(id).catch(() => {});
  await BleClient.connect(id, () => onLost(), { timeout: 15_000 });
  await BleClient.startNotifications(id, UART_SERVICE, UART_FROM_SENSOR, (value) => onText(dataViewToText(value)));
}

export async function closeSensor(id: string): Promise<void> {
  try {
    await BleClient.stopNotifications(id, UART_SERVICE, UART_FROM_SENSOR);
  } catch {
    // Already stopped.
  }
  await BleClient.disconnect(id).catch(() => {});
}

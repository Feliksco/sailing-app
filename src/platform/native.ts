// Everything that depends on the phone: GPS, background running, alerts, screen.

import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { RawFix } from '../core/track';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export const isNative = Capacitor.isNativePlatform();

export interface LocationWatch {
  stop(): Promise<void>;
}

export type LocationError = { kind: 'denied' | 'unavailable'; message: string };

/**
 * Start GPS updates. In the Android app this runs as a foreground service with
 * a notification, so fixes keep arriving with the screen off. In a browser it
 * only works while the page is open and visible.
 */
export async function watchLocation(
  onFix: (fix: RawFix) => void,
  onError: (error: LocationError) => void,
): Promise<LocationWatch> {
  if (isNative) {
    await askForNotifications();
    const id = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: 'Tracking your passage',
        backgroundMessage: 'Logging speed and keeping your ETA up to date.',
        requestPermissions: true,
        stale: false,
        distanceFilter: 0,
      },
      (location, error) => {
        if (error) {
          onError(
            error.code === 'NOT_AUTHORIZED'
              ? { kind: 'denied', message: 'Location permission is off. Allow it in Settings to track.' }
              : { kind: 'unavailable', message: error.message || 'No GPS fix.' },
          );
          return;
        }
        if (!location) return;
        onFix({
          lat: location.latitude,
          lon: location.longitude,
          t: location.time ?? Date.now(),
          accuracy: location.accuracy,
          speedMps: location.speed,
          bearing: location.bearing,
        });
      },
    );
    return { stop: () => BackgroundGeolocation.removeWatcher({ id }) };
  }

  if (!('geolocation' in navigator)) {
    onError({ kind: 'unavailable', message: 'This device has no GPS the browser can use.' });
    return { stop: async () => {} };
  }
  const id = navigator.geolocation.watchPosition(
    (p) =>
      onFix({
        lat: p.coords.latitude,
        lon: p.coords.longitude,
        t: p.timestamp,
        accuracy: p.coords.accuracy,
        speedMps: p.coords.speed,
        bearing: p.coords.heading != null && !Number.isNaN(p.coords.heading) ? p.coords.heading : null,
      }),
    (e) =>
      onError(
        e.code === e.PERMISSION_DENIED
          ? { kind: 'denied', message: 'Location permission is off. Allow it for this site to track.' }
          : { kind: 'unavailable', message: 'No GPS fix yet. Move somewhere with a clear view of the sky.' },
      ),
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 30_000 },
  );
  return { stop: async () => navigator.geolocation.clearWatch(id) };
}

export function openLocationSettings(): void {
  if (isNative) void BackgroundGeolocation.openSettings();
}

let notificationsAllowed = false;
let notificationId = 1;

async function askForNotifications(): Promise<void> {
  try {
    let status = await LocalNotifications.checkPermissions();
    if (status.display !== 'granted') status = await LocalNotifications.requestPermissions();
    notificationsAllowed = status.display === 'granted';
    if (notificationsAllowed) {
      await LocalNotifications.createChannel({
        id: 'marks',
        name: 'Marks and tack points',
        description: 'Alerts when you reach a tack point or your destination',
        importance: 4,
        vibration: true,
      });
    }
  } catch {
    notificationsAllowed = false;
  }
}

/** Buzz and, in the Android app, post an alert that shows with the screen off. */
export function alertUser(title: string, body: string): void {
  try {
    navigator.vibrate?.([300, 150, 300]);
  } catch {
    // Vibration is optional.
  }
  if (!isNative || !notificationsAllowed) return;
  notificationId = (notificationId % 1000) + 1;
  void LocalNotifications.schedule({
    notifications: [{ id: notificationId, title, body, channelId: 'marks' }],
  }).catch(() => {});
}

let wakeLock: { release(): Promise<void> } | null = null;

export async function setKeepAwake(on: boolean): Promise<void> {
  try {
    if (isNative) {
      await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
      return;
    }
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (on && nav.wakeLock && !wakeLock) wakeLock = await nav.wakeLock.request('screen');
    if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    // Not supported here; the screen follows the phone's normal timeout.
  }
}

/** Make the phone's own status icons readable over the app: pale on the dark looks, dark on the light one. */
export function setSystemBars(darkBackground: boolean): void {
  if (!isNative) return;
  SystemBars.setStyle({ style: darkBackground ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {
    // Cosmetic only.
  });
}

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sailingapp.passage',
  appName: 'Passage',
  webDir: 'dist',
  // Identifies the app to the map tile servers, as their usage policies ask.
  appendUserAgent: 'PassageSailingApp/0.1',
  // Shown for a moment before the app draws, so match the app's dark panels.
  backgroundColor: '#161616',
  plugins: {
    LocalNotifications: { smallIcon: 'ic_tracking', iconColor: '#00E2C8' },
    SystemBars: { style: 'DARK' },
  },
  android: {
    // Without this Android stops delivering GPS fixes to the app about five
    // minutes after the screen turns off.
    useLegacyBridge: true,
  },
};

export default config;

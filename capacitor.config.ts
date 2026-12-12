import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sailingapp.passage',
  appName: 'Passage',
  webDir: 'dist',
  // Identifies the app to the map tile servers, as their usage policies ask.
  appendUserAgent: 'PassageSailingApp/0.1',
  plugins: {
    LocalNotifications: { smallIcon: 'ic_tracking', iconColor: '#B4147E' },
  },
  android: {
    // Without this Android stops delivering GPS fixes to the app about five
    // minutes after the screen turns off.
    useLegacyBridge: true,
  },
};

export default config;

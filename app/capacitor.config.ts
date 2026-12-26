import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.local.nutrition',
  appName: '营养',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;

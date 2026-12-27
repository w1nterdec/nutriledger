import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.local.nutrition',
  appName: '营养',
  webDir: 'dist',
  // 纯白底：WebView 首帧与安全区不露奶油色
  backgroundColor: '#FFFFFF',
  android: {
    allowMixedContent: false,
  },
};

export default config;

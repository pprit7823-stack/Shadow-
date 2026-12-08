interface ShadowCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    androidScheme?: string;
    url?: string;
  };
  android?: {
    allowMixedContent?: boolean;
    webContentsDebuggingEnabled?: boolean;
    backgroundColor?: string;
  };
}

const config: ShadowCapacitorConfig = {
  appId: 'com.pritamdolui.shadowstrike',
  appName: 'SHADOW STRIKE',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#070B12',
  },
};

export default config;

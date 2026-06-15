import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.f150tune.app",
  appName: "F150//TUNE",
  webDir: "build",
  // Allow the app to connect to the production backend
  server: {
    androidScheme: "https",
    // Uncomment & set to point the native shell at a hosted backend in production
    // url: "https://truck-tune-builder.preview.emergentagent.com",
    // cleartext: false,
  },
  plugins: {
    BluetoothLe: {
      displayStrings: {
        scanning: "Scanning for OBD-II adapters…",
        cancel: "Cancel",
        availableDevices: "Compatible adapters",
        noDeviceFound: "No OBD-II adapter found",
      },
    },
  },
  android: {
    backgroundColor: "#0A0A0B",
  },
};

export default config;

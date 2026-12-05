import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ai.trana.companion",
  appName: "Trana",
  webDir: "mobile/dist",
  android: { allowMixedContent: true },
  plugins: {
    // Native HTTP: the app talks to the Trana server without browser CORS limits.
    CapacitorHttp: { enabled: true },
    LocalNotifications: { iconColor: "#F7C11E" },
    // Dark status-bar icons on the light app background; insets exposed as CSS variables.
    SystemBars: { insetsHandling: "css", style: "LIGHT" },
  },
};

export default config;

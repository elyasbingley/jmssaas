// Standalone trial branch. No production entry point, maps, push, or update service.
const kotlinVersion = "2.2.0";
module.exports = { expo: {
  name: "JMS Beta", slug: "jmssaas-mobile", version: "1.11.0",
  scheme: "jmssaas-beta", platforms: ["android"], orientation: "portrait",
  userInterfaceStyle: "dark",
  android: {
    package: "au.bingley.jmssaas.beta", versionCode: 14, allowBackup: false, permissions: ["android.permission.VIBRATE"],
    adaptiveIcon: { foregroundImage: "./assets/android-icon-foreground.png", backgroundColor: "#04D8B2" },
    blockedPermissions: ["INTERNET","SYSTEM_ALERT_WINDOW","RECORD_AUDIO","READ_CONTACTS","ACCESS_FINE_LOCATION","ACCESS_COARSE_LOCATION","POST_NOTIFICATIONS","READ_MEDIA_IMAGES","READ_EXTERNAL_STORAGE","WRITE_EXTERNAL_STORAGE"].map(key => "android.permission." + key)
  },
  updates: { enabled: false },
  plugins: [
    ["./plugins/withBetaKotlin.js", { kotlinVersion }],
    ["expo-camera", { recordAudioAndroid: false, barcodeScannerEnabled: false }],
    ["expo-build-properties", { android: { minSdkVersion: 26, buildArchs: ["arm64-v8a"], kotlinVersion } }]
  ],
  extra: { eas: { projectId: "71ee6d2f-cd5f-48b9-b557-5c96fd1d50b0" } }
} };

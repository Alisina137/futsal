// Keep native Google Maps credentials out of source control. Expo Go already includes
// Google Maps; standalone Android APK/AAB builds need a restricted build-time key.
module.exports = ({config}) => {
  const androidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim();
  return {
    ...config,
    // EAS CLI cannot automatically write a dynamic app.config.js.
    // Keep project linkage and the updates URL in the resolved config.
    extra: {
      ...(config.extra ?? {}),
      eas: {
        ...(config.extra?.eas ?? {}),
        projectId: "dd58e582-f44c-499d-b0a4-6ddeef88ba6c",
      },
    },
    updates: {
      ...(config.updates ?? {}),
      url: "https://u.expo.dev/dd58e582-f44c-499d-b0a4-6ddeef88ba6c",
    },
    plugins: [
      ...(config.plugins ?? []),
      androidKey
        ? ["react-native-maps", {androidGoogleMapsApiKey: androidKey}]
        : "react-native-maps",
    ],
  };
};

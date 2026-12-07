// Keep native Google Maps credentials out of source control. Expo Go already includes
// Google Maps; standalone Android APK/AAB builds need a restricted build-time key.
module.exports = ({config}) => {
  // EAS supplies its selected environment at bundle time. Keep local Expo dev usable.
  if(process.env.EAS_BUILD==="true"||process.env.FUTSAL_RELEASE_PREFLIGHT==="true"){
    const raw=process.env.EXPO_PUBLIC_API_URL?.trim();
    let valid=false;try{const url=new URL(raw??"");valid=url.protocol==="https:"&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==="/"&&!["localhost","127.0.0.1","[::1]"].includes(url.hostname);}catch{}
    if(!valid)throw Error("Release requires a valid public HTTPS EXPO_PUBLIC_API_URL.");
  }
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

import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const staticExpo = require("../apps/mobile/app.json").expo;
const resolveConfig = require("../apps/mobile/app.config.js");
const projectId = "dd58e582-f44c-499d-b0a4-6ddeef88ba6c";
const updateUrl = `https://u.expo.dev/${projectId}`;

assert.equal(staticExpo.extra?.eas?.projectId, projectId, "EAS project ID must be stored in app.json");
assert.equal(staticExpo.updates?.url, updateUrl, "EAS URL must be stored in app.json");
assert.equal(staticExpo.runtimeVersion?.policy, "appVersion", "OTA runtime version policy must be explicit");

const result = resolveConfig({ config: staticExpo });
assert.equal(result.extra?.eas?.projectId, projectId, "Dynamic config must preserve EAS project ID");
assert.equal(result.updates?.url, updateUrl, "Dynamic config must preserve EAS Update URL");
assert.equal(result.updates?.checkAutomatically, "ON_LOAD", "Existing update behavior must remain enabled");
assert.equal(result.runtimeVersion?.policy, "appVersion", "Dynamic config must preserve runtime version");
assert.ok(result.plugins.includes("react-native-maps"), "Existing Google Maps plugin must remain configured");

const withMapsKey = (() => {
  const old = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  process.env.GOOGLE_MAPS_ANDROID_API_KEY = "test-restricted-build-key";
  try { return resolveConfig({ config: staticExpo }); }
  finally {
    if (old === undefined) delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    else process.env.GOOGLE_MAPS_ANDROID_API_KEY = old;
  }
})();
assert.ok(withMapsKey.plugins.some(plugin =>
  Array.isArray(plugin) && plugin[0] === "react-native-maps" &&
  plugin[1]?.androidGoogleMapsApiKey === "test-restricted-build-key"
), "Google Maps build-time key must be retained");
assert.equal(staticExpo.version,"1.1.0","New native map runtime must be isolated from 1.0.0");
assert.ok(staticExpo.plugins.includes("@maplibre/maplibre-react-native")&&staticExpo.plugins.includes("./plugins/with-offline-map"));
assert.ok(staticExpo.plugins.some(p=>Array.isArray(p)&&p[0]==="expo-location"));
console.log("EAS project, update URL, isolated native map runtime and maps config verified.");

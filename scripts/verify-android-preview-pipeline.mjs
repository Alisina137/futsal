import assert from "node:assert/strict";import fs from "node:fs";
const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
const profile=JSON.parse(read("apps/mobile/eas.json")).build["preview-ci-arm64"];
assert.equal(profile.extends,"preview");assert.equal(profile.credentialsSource,"remote");assert.equal(profile.android.gradleCommand,":app:assembleRelease -PreactNativeArchitectures=arm64-v8a");
const w=read(".github/workflows/android-preview-apk.yml");
assert.ok(w.includes("eas build --local --platform android --profile preview-ci-arm64")&&w.includes("pnpm verify")&&w.includes("verify-android-preview-apk.py")&&w.includes("gh release create"));
assert.ok(!w.includes("--no-wait")&&w.includes("test \"$(git rev-parse HEAD)\" = \"$(git ls-remote origin refs/heads/main | cut -f1)\""));
console.log("SDW v10 Android local Gradle pipeline: explicit candidate, same Expo signing, ARM64, regression and binary evidence.");

import assert from "node:assert/strict";
import {existsSync,readFileSync,statSync} from "node:fs";
const root=new URL("../",import.meta.url);
const read=(path)=>readFileSync(new URL(path,root),"utf8");
const app=JSON.parse(read("apps/mobile/app.json"));
const netlify=read("netlify.toml");

assert.equal(app.expo.web.output,"single",
  "Expo Router must export a single-page web app for Netlify SPA routing.");
assert.equal(app.expo.web.bundler,"metro",
  "Expo web export must use Metro.");
assert.match(netlify,/publish\s*=\s*"apps\/mobile\/dist-web"/,
  "Netlify must publish the Expo web export rather than the Android build or repository root.");
assert.match(netlify,/command\s*=\s*"pnpm --filter @leaguekick\/mobile exec expo export --platform web --output-dir dist-web"/,
  "Netlify must build the Expo web app within the pnpm workspace.");
assert.match(netlify,/from\s*=\s*"\/\*"[\s\S]*?to\s*=\s*"\/index\.html"[\s\S]*?status\s*=\s*200/,
  "Netlify needs an SPA rewrite so nested Expo Router links load index.html.");

const target="apps/mobile/dist-web/index.html";
const url=new URL(target,root);
assert.ok(existsSync(url),"No web index.html was produced. Run: pnpm --filter @leaguekick/mobile exec expo export --platform web --output-dir dist-web");
assert.ok(statSync(url).size>100,"Web index.html is missing or unexpectedly empty.");
const html=read(target);
assert.match(html,/<html[\s>]/i,"Expo web export did not create an HTML document.");
console.log("Netlify web deployment verified: Expo single-page export, publish path, SPA rewrite, and index.html.");

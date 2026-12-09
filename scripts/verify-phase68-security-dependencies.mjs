import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";

// Exercise the real package graph, not a mocked decoder or a different
// version from the root pnpm store. This catches transitive major API drift.
const mobile = createRequire(new URL("../apps/mobile/package.json",import.meta.url));
const from = (parent,name) => createRequire(parent.resolve(name));
const router = from(mobile,"expo-router/package.json");
const query = router("query-string");
assert.equal(query.parse("q=%DA%A9%D8%A7%D8%A8%D9%84").q,"کابل");
assert.equal(query.parse("q=a%2Bb&n=0").q,"a+b");
assert.equal(query.parse("q=a%2Bb&n=0").n,"0");
assert.doesNotThrow(()=>query.parse("q=%E0%A4%A"));
const expo = from(mobile,"expo/package.json");
const cli = from(expo,"@expo/cli/package.json");
const zod = cli("zod");
assert.equal(zod.object({value:zod.string()}).safeParse({value:"ok"}).success,true);
assert.equal(zod.object({value:zod.string()}).safeParse({value:123}).success,false);
const glob = cli("glob");
const cwd=fileURLToPath(new URL("../",import.meta.url));
assert.ok(glob.globSync("package.json",{cwd}).includes("package.json"));
const config = from(expo,"@expo/config/package.json");
const plugins = from(config,"@expo/config-plugins/package.json");
const xcode = from(plugins,"xcode");
assert.match(xcode("uuid").v4(),/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
console.log("Phase 68 security compatibility: actual Expo Router decoder, Expo CLI Zod/glob and Xcode UUID APIs passed.");

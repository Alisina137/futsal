// Smoke-test the compiled API's Node ESM/CommonJS interop without connecting to
// production Postgres or opening a server port.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const entry = resolve(root, "apps/api/dist/server.js");
assert.ok(existsSync(entry), "Build the API first: pnpm --filter @leaguekick/api build");

const probe = `
  try {
    await import(${JSON.stringify(pathToFileURL(entry).href)});
    console.error("Expected the missing DATABASE_URL environment to block startup.");
    process.exitCode = 1;
  } catch (error) {
    if (
      error?.name === "ZodError" &&
      error.issues?.some(issue => issue.path?.[0] === "DATABASE_URL")
    ) {
      console.log("API bundle loaded correctly; startup reached environment validation.");
    } else {
      console.error("API ESM bundle startup failed before environment validation:", error);
      process.exitCode = 1;
    }
  }
`;

const result = spawnSync(process.execPath, ["--input-type=module", "--eval", probe], {
  encoding: "utf8",
  timeout: 20_000,
  env: { ...process.env, NODE_ENV: "test", DATABASE_URL: "", DATABASE_DIRECT_URL: "" },
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, "The compiled API must load its imports without a dynamic require failure.");

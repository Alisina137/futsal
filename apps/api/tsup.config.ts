import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts","src/push-worker.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  bundle: true,
  noExternal: ["@leaguekick/contracts", "@leaguekick/database"],
  // tsup's ESM bundle includes CommonJS code from pg via the database workspace.
  // Give esbuild's require bridge a real Node require for built-ins like "events".
  // Without it the bundle builds but crashes immediately in Render.
  banner: {
    js: "import { createRequire as __leaguekickCreateRequire } from 'node:module'; const require = __leaguekickCreateRequire(import.meta.url);",
  },
});

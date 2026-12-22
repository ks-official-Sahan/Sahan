import { defineConfig } from "tsup";

// One entry per package.json `exports` subpath, emitted at the same relative
// path under dist/ so publishConfig.exports lines up. ESM only; node: builtins
// and every dependency stay external, never bundled.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/env.ts",
    "src/models.ts",
    "src/providers.ts",
    "src/adapters.ts",
    "src/vertex.ts",
    "src/image.ts",
    "src/guard.ts",
    "src/availability.ts",
    "src/config.ts",
    "src/log.ts",
    "src/limits.ts",
    "src/strict-limits.ts",
    "src/chain.ts",
    "src/catalog.ts",
    "src/catalog-merge.ts",
    "src/credentials.ts",
    "src/live-models.ts",
    "src/policy.ts",
    "src/seal.ts",
    "src/incidents.ts",
  ],
  format: ["esm"],
  dts: { resolve: false },
  tsconfig: "tsconfig.build.json",
  outDir: "dist",
  // Shared modules go to chunks, so every subpath sees one copy of each class
  // and module-level state (instanceof and caches work across subpaths).
  splitting: true,
  sourcemap: false,
  clean: true,
  target: "es2022",
  platform: "node",
  external: ["next","react"],
  skipNodeModulesBundle: true,
});

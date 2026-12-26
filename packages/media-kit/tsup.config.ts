import { defineConfig } from "tsup";

// One entry per package.json `exports` subpath, emitted at the same relative
// path under dist/ so publishConfig.exports lines up. ESM only; node: builtins
// and every dependency stay external, never bundled.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/config.ts",
    "src/validation.ts",
    "src/signature.ts",
    "src/delivery.ts",
    "src/cloudinary.ts",
    "src/upload-client.ts",
    "src/env.ts",
    "src/accounts.ts",
    "src/storage.ts",
    "src/bucket.ts",
    "src/sigv4.ts",
    "src/usage.ts",
    "src/seal.ts",
    "src/build-account.ts",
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

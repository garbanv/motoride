// Bundles the operational scripts (migrations, storage setup, create-user) into plain .mjs files
// for the production image, which has no TypeScript runner. Output: dist-tools/
import { build } from "esbuild";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
await build({
  entryPoints: ["scripts/migrate.ts", "scripts/storage-init.ts", "scripts/create-user.ts"].map((f) => path.join(root, f)),
  outdir: path.join(root, "dist-tools"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // Native module: resolved from the app's node_modules at runtime.
  external: ["@node-rs/argon2"],
  alias: { "@": path.join(root, "src") },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
});
console.log("tools → dist-tools/");

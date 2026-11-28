// Copies browser assets that must be served as standalone files (MapLibre's web worker).
// Runs before `next dev` / `next build` (predev / prebuild).
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("node_modules/maplibre-gl/package.json", "utf8"));
mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", `public/vendor/maplibre-gl-worker-${version}.mjs`);
console.log(`vendor: maplibre-gl-worker-${version}.mjs`);

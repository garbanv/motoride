import { layers, namedFlavor } from "@protomaps/basemaps";
import { setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import pkg from "maplibre-gl/package.json";

import { MAP_SOURCE, TILE_MAX_ZOOM, TILE_URL_TEMPLATE } from "./sources";

export { MAP_SOURCE, TILESET, TILE_MAX_ZOOM, TILE_URL_TEMPLATE } from "./sources";

const OPENFREEMAP = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/liberty",
};

export function mapStyle(theme: "dark" | "light"): string | StyleSpecification {
  if (MAP_SOURCE === "openfreemap") return OPENFREEMAP[theme];
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return {
    version: 8,
    glyphs: `${origin}/map-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map-assets/sprites/${theme}`,
    sources: {
      protomaps: {
        type: "vector",
        tiles: [`${origin}${TILE_URL_TEMPLATE}`],
        maxzoom: TILE_MAX_ZOOM,
        attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: layers("protomaps", namedFlavor(theme), { lang: "en" }),
  };
}

/** Alps-centred default view (current riding region). */
export const DEFAULT_VIEW = { center: [10.5, 46.6] as [number, number], zoom: 6 };

let configured = false;
export function configureMapLibre() {
  if (configured) return;
  configured = true;
  // Served from /public/vendor (copied by scripts/copy-vendor.mjs) so bundlers don't need to resolve it.
  setWorkerUrl(`/vendor/maplibre-gl-worker-${pkg.version}.mjs`);
}

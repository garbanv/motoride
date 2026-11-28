"use client";

import { LngLatBounds, type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef } from "react";
import type { LngLat } from "@/lib/routing/types";
import { useMap } from "./map-view";

const lineFeature = (coords: LngLat[], props: Record<string, unknown> = {}) => ({
  type: "Feature" as const,
  properties: props,
  geometry: { type: "LineString" as const, coordinates: coords },
});

/**
 * Read a theme token as `rgb()`. Tokens are oklch(), which MapLibre's style spec can't parse,
 * so we let the browser convert by painting one pixel.
 */
function readVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  try {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = fallback;
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${(a! / 255).toFixed(3)})`;
  } catch {
    return fallback;
  }
}

/**
 * Main route (casing + amber line) and tappable alternatives (muted).
 * Colors come from CSS tokens so they follow the theme.
 */
export function RouteLayers({
  main,
  alternatives = [],
  onSelectAlternative,
  highlight,
  done,
  detour,
}: {
  main: LngLat[] | null;
  alternatives?: LngLat[][];
  onSelectAlternative?: (index: number) => void;
  /** Optional point to highlight (e.g. elevation chart hover). */
  highlight?: LngLat | null;
  /** Part of the route already ridden (drawn muted on top of the main line). */
  done?: LngLat[] | null;
  /** Temporary detour while off route (dashed). */
  detour?: LngLat[] | null;
}) {
  const { map, styleVersion } = useMap();
  const selectAlternative = useEffectEvent((i: number) => onSelectAlternative?.(i));

  // Create sources/layers once per loaded style.
  useEffect(() => {
    if (!map || !styleVersion) return;
    // A new style may be loading (theme switch). Its "style.load" bumps styleVersion and this
    // effect runs again, so skip quietly instead of throwing "Style is not done loading".
    if (!styleReady(map)) return;
    const empty = { type: "FeatureCollection" as const, features: [] };
    const primary = readVar("--primary", "#f4a12a");
    const bg = readVar("--background", "#121317");
    const muted = readVar("--muted-foreground", "#9aa0aa");

    if (!map.getSource("mr-alts")) {
      map.addSource("mr-alts", { type: "geojson", data: empty });
      map.addLayer({
        id: "mr-alts-line",
        type: "line",
        source: "mr-alts",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muted, "line-width": 6, "line-opacity": 0.7 },
      });
    }
    if (!map.getSource("mr-route")) {
      map.addSource("mr-route", { type: "geojson", data: empty });
      map.addLayer({
        id: "mr-route-casing",
        type: "line",
        source: "mr-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": bg, "line-width": 10 },
      });
      map.addLayer({
        id: "mr-route-line",
        type: "line",
        source: "mr-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": primary, "line-width": 5 },
      });
    }
    if (!map.getSource("mr-done")) {
      map.addSource("mr-done", { type: "geojson", data: empty });
      map.addLayer({
        id: "mr-done-line",
        type: "line",
        source: "mr-done",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muted, "line-width": 5, "line-opacity": 0.85 },
      });
    }
    if (!map.getSource("mr-detour")) {
      map.addSource("mr-detour", { type: "geojson", data: empty });
      map.addLayer({
        id: "mr-detour-line",
        type: "line",
        source: "mr-detour",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: { "line-color": readVar("--via", "#7cc6f0"), "line-width": 5, "line-dasharray": [1.2, 1] },
      });
    }
    if (!map.getSource("mr-highlight")) {
      map.addSource("mr-highlight", { type: "geojson", data: empty });
      map.addLayer({
        id: "mr-highlight-pt",
        type: "circle",
        source: "mr-highlight",
        paint: { "circle-radius": 7, "circle-color": primary, "circle-stroke-color": bg, "circle-stroke-width": 3 },
      });
    }

    const click = (e: MapLayerMouseEvent) => {
      const idx = e.features?.[0]?.properties?.index;
      if (typeof idx === "number") {
        e.preventDefault();
        selectAlternative(idx);
      }
    };
    const enter = () => (map.getCanvas().style.cursor = "pointer");
    const leave = () => (map.getCanvas().style.cursor = "");
    map.on("click", "mr-alts-line", click);
    map.on("mouseenter", "mr-alts-line", enter);
    map.on("mouseleave", "mr-alts-line", leave);
    return () => {
      map.off("click", "mr-alts-line", click);
      map.off("mouseenter", "mr-alts-line", enter);
      map.off("mouseleave", "mr-alts-line", leave);
    };
  }, [map, styleVersion]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    (map.getSource("mr-route") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: main && main.length > 1 ? [lineFeature(main)] : [],
    });
    (map.getSource("mr-alts") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: alternatives.map((a, i) => lineFeature(a, { index: i })),
    });
  }, [map, styleVersion, main, alternatives]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    (map.getSource("mr-done") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: done && done.length > 1 ? [lineFeature(done)] : [],
    });
    (map.getSource("mr-detour") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: detour && detour.length > 1 ? [lineFeature(detour)] : [],
    });
  }, [map, styleVersion, done, detour]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    (map.getSource("mr-highlight") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: highlight ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: highlight } }] : [],
    });
  }, [map, styleVersion, highlight]);

  return null;
}

/** True when the map's current style has finished parsing (sources/layers can be added). */
function styleReady(map: import("maplibre-gl").Map) {
  try {
    map.getLayer("__probe__"); // throws only if there is no style object at all
    return (map.style as unknown as { _loaded?: boolean })?._loaded !== false;
  } catch {
    return false;
  }
}

/** Fit the camera to coordinates (once per `fitKey`). */
type Padding = number | { top: number; bottom: number; left: number; right: number };

export function FitBounds({ coords, fitKey, padding = 60 }: { coords: LngLat[]; fitKey: string | number; padding?: Padding | (() => Padding) }) {
  const { map } = useMap();
  const last = useRef<string | number | null>(null);
  useEffect(() => {
    if (!map || last.current === fitKey) return;
    // Consume the key even with nothing to show, so later map taps don't move the camera.
    last.current = fitKey;
    if (coords.length === 0) return;
    if (coords.length === 1) {
      map.easeTo({ center: coords[0], zoom: Math.max(map.getZoom(), 11), duration: 600 });
      return;
    }
    const b = new LngLatBounds(coords[0], coords[0]);
    for (const c of coords) b.extend(c);
    map.fitBounds(b, { padding: typeof padding === "function" ? padding() : padding, duration: 700, maxZoom: 14 });
  }, [map, coords, fitKey, padding]);
  return null;
}

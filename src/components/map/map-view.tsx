"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MlMap, NavigationControl, ScaleControl, AttributionControl, GeolocateControl } from "maplibre-gl";
import { useTheme } from "next-themes";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { configureMapLibre, DEFAULT_VIEW, mapStyle } from "./config";
import { COVERAGE_NAME, MAP_SOURCE, inCoverage } from "./sources";

const LAST_LOCATION_KEY = "mr-last-location";

function lastLocation(): [number, number] | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_LOCATION_KEY) ?? "null");
    return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? (v as [number, number]) : null;
  } catch {
    return null;
  }
}

function rememberLocation(lng: number, lat: number) {
  try {
    localStorage.setItem(LAST_LOCATION_KEY, JSON.stringify([Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000]));
  } catch {}
}

type MapCtx = { map: MlMap | null; styleVersion: number };
const MapContext = createContext<MapCtx>({ map: null, styleVersion: 0 });

/**
 * Hook for layers/markers. `styleVersion` increments whenever a style finishes loading
 * (first load and theme switches), so layer effects can re-add their sources.
 */
export function useMap() {
  return useContext(MapContext);
}

export function MapView({
  className,
  children,
  initialView = DEFAULT_VIEW,
  interactive = true,
  controls = true,
  allowPitch = false,
  startAtUser = false,
  onReady,
}: {
  className?: string;
  children?: ReactNode;
  initialView?: { center: [number, number]; zoom: number };
  interactive?: boolean;
  controls?: boolean;
  /** Navigation uses a tilted, heading-up camera. */
  allowPitch?: boolean;
  /** Open where the rider is (last known spot at once, then a fresh GPS fix) instead of `initialView`. */
  startAtUser?: boolean;
  onReady?: (map: MlMap) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const [styleVersion, setStyleVersion] = useState(0);
  const { resolvedTheme } = useTheme();
  const theme: "dark" | "light" = resolvedTheme === "light" ? "light" : "dark";
  const handleReady = useEffectEvent((m: MlMap) => onReady?.(m));
  // Read the props current at creation time (the map is created once).
  const getInitial = useEffectEvent(() => ({ view: initialView, inter: interactive, ctl: controls, theme, pitch: allowPitch, atUser: startAtUser }));
  const lastStyle = useRef<string | null>(null);
  // next-themes only knows the theme after mount. Waiting for it means the map starts with the
  // right style instead of loading dark and immediately swapping (which raced with layer setup).
  const themeKnown = resolvedTheme !== undefined;

  useEffect(() => {
    if (!themeKnown) return;
    configureMapLibre();
    const { view, inter, ctl, theme: initialTheme, pitch, atUser } = getInitial();
    lastStyle.current = initialTheme;
    const known = atUser ? lastLocation() : null;
    const m = new MlMap({
      container: container.current!,
      style: mapStyle(initialTheme),
      center: known ?? view.center,
      zoom: known ? 11 : view.zoom,
      interactive: inter,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: pitch ? 60 : 0,
    });
    if (!pitch) m.touchZoomRotate.disableRotation();
    m.addControl(new AttributionControl({ compact: true }), "bottom-right");
    if (ctl) {
      m.addControl(new NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
      if ("geolocation" in navigator) {
        const geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: false, timeout: 10_000 }, fitBoundsOptions: { maxZoom: 12 } });
        geo.on("geolocate", (p) => rememberLocation(p.coords.longitude, p.coords.latitude));
        m.addControl(geo, "top-right");
      }
    }
    if (atUser && "geolocation" in navigator) {
      let moved = false;
      m.once("dragstart", () => (moved = true));
      m.once("zoomstart", (e) => { if ((e as { originalEvent?: unknown }).originalEvent) moved = true; });
      navigator.geolocation.getCurrentPosition(
        (p) => {
          rememberLocation(p.coords.longitude, p.coords.latitude);
          // Don't yank the camera if the rider already started looking around.
          if (!moved) m.jumpTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 11 });
        },
        () => {},
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
      );
    }
    m.on("style.load", () => setStyleVersion((v) => v + 1));
    m.once("load", () => handleReady(m));
    setMap(m);
    return () => {
      setMap(null);
      m.remove();
    };
  }, [themeKnown]);

  // Theme switch → swap the base style. diff: false guarantees a "style.load", after which the
  // layer hooks re-add their sources/layers (a diffed swap would silently drop them).
  useEffect(() => {
    if (!map || lastStyle.current === theme) return;
    lastStyle.current = theme;
    map.setStyle(mapStyle(theme), { diff: false });
  }, [map, theme]);

  return (
    <div className={cn("relative overflow-hidden", className)}>
      {/* h-full/w-full, not absolute: maplibre-gl.css forces .maplibregl-map to position: relative */}
      <div ref={container} className="h-full w-full" />
      <MapContext value={{ map, styleVersion }}>
        {map ? children : null}
        {map && MAP_SOURCE === "self" && <CoverageNotice />}
      </MapContext>
    </div>
  );
}

/** Says so when the map is looking at an area this server has no map data for (instead of a blank grey map). */
function CoverageNotice() {
  const { map } = useMap();
  const [outside, setOutside] = useState(false);
  useEffect(() => {
    if (!map) return;
    const check = () => {
      const c = map.getCenter();
      setOutside(map.getZoom() >= 5 && !inCoverage(c.lng, c.lat));
    };
    check();
    map.on("moveend", check);
    return () => {
      map.off("moveend", check);
    };
  }, [map]);
  if (!outside) return null;
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-14">
      <p className="rounded-full bg-background/95 px-4 py-2 text-center text-sm shadow-lg ring-1 ring-border">
        No map data here yet. This server has maps and routing for {COVERAGE_NAME}.
      </p>
    </div>
  );
}

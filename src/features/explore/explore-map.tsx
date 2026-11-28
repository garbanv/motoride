"use client";

import { LngLatBounds, type GeoJSONSource, type MapLayerMouseEvent, type Map as MlMap } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef } from "react";
import { MapView, useMap } from "@/components/map/map-view";
import { DEFAULT_VIEW } from "@/components/map/config";

export type ExplorePin = { id: string; name: string; start: [number, number]; sketch: [number, number][] | null };

/** Route starts as pins (+ the selected route's shape); reports the visible bounds on move. */
export default function ExploreMap({
  pins,
  selectedId,
  onSelect,
  onMoveEnd,
  fitKey,
}: {
  pins: ExplorePin[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMoveEnd: (bbox: [number, number, number, number]) => void;
  fitKey: string;
}) {
  return (
    <MapView className="h-full w-full" initialView={DEFAULT_VIEW} startAtUser>
      <Pins pins={pins} selectedId={selectedId} onSelect={onSelect} onMoveEnd={onMoveEnd} fitKey={fitKey} />
    </MapView>
  );
}

function Pins({ pins, selectedId, onSelect, onMoveEnd, fitKey }: Omit<Parameters<typeof ExploreMap>[0], never>) {
  const { map, styleVersion } = useMap();
  const select = useEffectEvent((id: string) => onSelect(id));
  const moved = useEffectEvent((m: MlMap) => {
    const b = m.getBounds();
    onMoveEnd([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((v) => Math.round(v * 1e4) / 1e4) as [number, number, number, number]);
  });

  useEffect(() => {
    if (!map || !styleVersion || map.getSource("ex-pins")) return;
    const css = getComputedStyle(document.documentElement);
    const toRgb = (v: string, fb: string) => {
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.fillStyle = fb;
      ctx.fillStyle = css.getPropertyValue(v).trim() || fb;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return `rgb(${r},${g},${b})`;
    };
    const primary = toRgb("--primary", "#f4a12a");
    const bg = toRgb("--background", "#121317");
    try {
      map.addSource("ex-shape", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "ex-shape-line", type: "line", source: "ex-shape", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": primary, "line-width": 4 } });
      map.addSource("ex-pins", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "ex-pins-circle",
        type: "circle",
        source: "ex-pins",
        paint: {
          "circle-radius": ["case", ["boolean", ["get", "selected"], false], 10, 7],
          "circle-color": primary,
          "circle-stroke-color": bg,
          "circle-stroke-width": 3,
        },
      });
    } catch {
      return; // style mid-swap; next style.load retries
    }
    const click = (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === "string") select(id);
    };
    map.on("click", "ex-pins-circle", click);
    map.on("mouseenter", "ex-pins-circle", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "ex-pins-circle", () => (map.getCanvas().style.cursor = ""));
  }, [map, styleVersion]);

  useEffect(() => {
    if (!map) return;
    const onEnd = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) moved(map); // only user-driven moves
    };
    map.on("moveend", onEnd);
    return () => {
      map.off("moveend", onEnd);
    };
  }, [map]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    (map.getSource("ex-pins") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: pins.map((p) => ({ type: "Feature", properties: { id: p.id, selected: p.id === selectedId }, geometry: { type: "Point", coordinates: p.start } })),
    });
    const sel = pins.find((p) => p.id === selectedId);
    (map.getSource("ex-shape") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: sel?.sketch && sel.sketch.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: sel.sketch } }] : [],
    });
  }, [map, styleVersion, pins, selectedId]);

  // Fit to results when the search itself changes (not when the user pans).
  const lastFit = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !pins.length || lastFit.current === fitKey) return;
    lastFit.current = fitKey;
    const b = new LngLatBounds(pins[0]!.start, pins[0]!.start);
    pins.forEach((p) => b.extend(p.start));
    map.fitBounds(b, { padding: 60, maxZoom: 10, duration: 600 });
  }, [map, pins, fitKey]);

  return null;
}

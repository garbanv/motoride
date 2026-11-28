"use client";

import { Marker } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef } from "react";
import type { WaypointType } from "@/lib/routing/types";
import { useMap } from "./map-view";

export type MarkerWaypoint = { id: string; type: WaypointType; lng: number; lat: number; name: string };

/**
 * One DOM marker per waypoint. Shapes differ by type (not only color):
 * START ○, VIA ◇ (small), STOP ■ (large pin), DESTINATION ◉.
 */
export function WaypointMarkers({
  waypoints,
  selectedId,
  doneIds,
  draggable = false,
  onMove,
  onSelect,
}: {
  waypoints: MarkerWaypoint[];
  selectedId?: string | null;
  /** Waypoints already passed (shown faded). */
  doneIds?: ReadonlySet<string>;
  draggable?: boolean;
  onMove?: (id: string, lng: number, lat: number) => void;
  onSelect?: (id: string) => void;
}) {
  const { map } = useMap();
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLDivElement }>());
  const handleSelect = useEffectEvent((id: string) => onSelect?.(id));
  const selectable = !!onSelect;
  const handleMove = useEffectEvent((id: string, lng: number, lat: number) => onMove?.(id, lng, lat));

  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    waypoints.forEach((w, i) => {
      seen.add(w.id);
      let entry = markers.current.get(w.id);
      if (!entry) {
        const el = document.createElement("div");
        const marker = new Marker({ element: el, draggable, anchor: "center" }).setLngLat([w.lng, w.lat]).addTo(map);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          handleSelect(w.id);
        });
        marker.on("dragend", () => {
          const p = marker.getLngLat();
          handleMove(w.id, p.lng, p.lat);
        });
        entry = { marker, el };
        markers.current.set(w.id, entry);
      }
      const { marker, el } = entry;
      if (!marker.isDraggable() !== !draggable) marker.setDraggable(draggable);
      const cur = marker.getLngLat();
      if (cur.lng !== w.lng || cur.lat !== w.lat) marker.setLngLat([w.lng, w.lat]);
      // MapLibre owns the root element's `transform` (positioning), so visuals live on an inner shape.
      // add (not assign): MapLibre puts its own positioning classes on this element.
      el.classList.add("mr-marker-root");
      // Only tappable where something happens on tap (builder/overview); in navigation they are labels.
      el.setAttribute("role", selectable ? "button" : "img");
      el.setAttribute("aria-label", `${i + 1}. ${w.name || w.type.toLowerCase()} (${w.type.toLowerCase()})`);
      el.title = w.name || w.type;
      const label = w.type === "STOP" ? String(i + 1) : "";
      el.innerHTML = `<span class="mr-marker mr-marker--${w.type.toLowerCase()}${selectedId === w.id ? " is-selected" : ""}${doneIds?.has(w.id) ? " is-done" : ""}"><span class="mr-marker__label">${label}</span></span>`;
      el.style.zIndex = w.type === "STOP" ? "3" : w.type === "VIA" ? "1" : "2";
    });
    for (const [id, { marker }] of markers.current) {
      if (!seen.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
  }, [map, waypoints, selectedId, doneIds, draggable, selectable]);

  useEffect(() => {
    const all = markers.current;
    return () => {
      for (const { marker } of all.values()) marker.remove();
      all.clear();
    };
  }, []);

  return null;
}

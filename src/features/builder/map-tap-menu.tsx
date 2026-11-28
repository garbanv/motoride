"use client";

import type { MapMouseEvent } from "maplibre-gl";
import { useEffect, useEffectEvent, useState } from "react";
import { FlagIcon, PlayIcon } from "lucide-react";
import { useMap } from "@/components/map/map-view";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import type { AddMode } from "./store";

/**
 * Tap the map: with fewer than two points, the point is added directly (start, then destination).
 * Afterwards a small menu asks how to add it — via point, stop, new start or new destination.
 */
export function MapTapMenu({
  pointCount,
  onAdd,
}: {
  pointCount: number;
  onAdd: (lng: number, lat: number, mode: AddMode) => void;
}) {
  const { map } = useMap();
  const [menu, setMenu] = useState<{ x: number; y: number; lng: number; lat: number } | null>(null);
  const handleClick = useEffectEvent((e: MapMouseEvent) => {
    if (e.defaultPrevented) return; // clicks on alternatives etc.
    if (pointCount < 2) {
      onAdd(e.lngLat.lng, e.lngLat.lat, "auto");
      return;
    }
    setMenu({ x: e.point.x, y: e.point.y, lng: e.lngLat.lng, lat: e.lngLat.lat });
  });

  useEffect(() => {
    if (!map) return;
    const onClick = (e: MapMouseEvent) => handleClick(e);
    const close = () => setMenu(null);
    map.on("click", onClick);
    map.on("movestart", close);
    return () => {
      map.off("click", onClick);
      map.off("movestart", close);
    };
  }, [map]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  if (!menu) return null;
  const choose = (mode: AddMode) => {
    onAdd(menu.lng, menu.lat, mode);
    setMenu(null);
  };
  const W = 208;
  const container = map!.getContainer();
  const left = Math.min(Math.max(8, menu.x - W / 2), container.clientWidth - W - 8);
  const top = menu.y + 220 > container.clientHeight ? Math.max(8, menu.y - 220) : menu.y + 14;

  return (
    <div
      role="menu"
      aria-label="Add point here"
      className="absolute z-20 grid gap-0.5 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-2xl"
      style={{ left, top, width: W }}
    >
      <MenuItem onClick={() => choose("via")} icon={<WaypointGlyph type="VIA" />} label="Via point" hint="Ride through" autoFocus />
      <MenuItem onClick={() => choose("stop")} icon={<WaypointGlyph type="STOP" />} label="Stop" hint="Halt here" />
      <div className="my-0.5 h-px bg-border" />
      <MenuItem onClick={() => choose("destination")} icon={<FlagIcon className="size-4" />} label="New destination" />
      <MenuItem onClick={() => choose("start")} icon={<PlayIcon className="size-4" />} label="New start" />
    </div>
  );
}

function MenuItem({ onClick, icon, label, hint, autoFocus }: { onClick: () => void; icon: React.ReactNode; label: string; hint?: string; autoFocus?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      autoFocus={autoFocus}
      onClick={onClick}
      className="flex h-11 items-center gap-3 rounded-lg px-2.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
    >
      <span className="flex size-5 items-center justify-center">{icon}</span>
      <span className="flex-1 font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </button>
  );
}

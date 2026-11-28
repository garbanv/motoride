"use client";

import { useMemo } from "react";
import { MapView } from "@/components/map/map-view";
import { FitBounds, RouteLayers } from "@/components/map/route-layers";
import { WaypointMarkers, type MarkerWaypoint } from "@/components/map/waypoint-markers";
import type { LngLat } from "@/lib/routing/types";

/** What was ridden (brand line) over what was planned (muted). */
export function RideMapInner({ track, planned, waypoints, doneIds }: { track: LngLat[]; planned: LngLat[]; waypoints: MarkerWaypoint[]; doneIds: string[] }) {
  const fit = track.length >= 2 ? track : planned;
  const done = useMemo(() => new Set(doneIds), [doneIds]);
  return (
    <MapView className="h-full w-full">
      <RouteLayers main={track.length >= 2 ? track : null} alternatives={planned.length ? [planned] : []} />
      <WaypointMarkers waypoints={waypoints} doneIds={done} />
      <FitBounds coords={fit} fitKey="ride" padding={40} />
    </MapView>
  );
}

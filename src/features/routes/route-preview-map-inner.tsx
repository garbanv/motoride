"use client";

import { MapView } from "@/components/map/map-view";
import { FitBounds, RouteLayers } from "@/components/map/route-layers";
import { WaypointMarkers } from "@/components/map/waypoint-markers";
import type { LngLat } from "@/lib/routing/types";
import type { PreviewWaypoint } from "./route-preview-map";

export function RoutePreviewMapInner({ geometry, waypoints }: { geometry: LngLat[]; waypoints: PreviewWaypoint[] }) {
  return (
    <MapView className="h-full w-full">
      <RouteLayers main={geometry} />
      <WaypointMarkers waypoints={waypoints} />
      <FitBounds coords={geometry.length ? geometry : waypoints.map((w) => [w.lng, w.lat])} fitKey="initial" padding={40} />
    </MapView>
  );
}

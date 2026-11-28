"use client";

import dynamic from "next/dynamic";
import { RouteSketch } from "@/components/routes/route-sketch";
import type { MarkerWaypoint } from "@/components/map/waypoint-markers";
import type { LngLat } from "@/lib/routing/types";

const Inner = dynamic(() => import("./ride-map-inner").then((m) => m.RideMapInner), { ssr: false, loading: () => null });

export function RideMap(props: { track: LngLat[]; planned: LngLat[]; waypoints: MarkerWaypoint[]; doneIds: string[]; className?: string }) {
  return (
    <div className={`relative ${props.className ?? ""}`}>
      <RouteSketch coords={props.track.length >= 2 ? props.track : props.planned} className="absolute inset-0 h-full w-full rounded-none" />
      <div className="absolute inset-0">
        <Inner {...props} />
      </div>
    </div>
  );
}

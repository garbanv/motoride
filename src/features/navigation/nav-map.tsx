"use client";

import { Marker } from "maplibre-gl";
import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import { MapView, useMap } from "@/components/map/map-view";
import { FitBounds, RouteLayers } from "@/components/map/route-layers";
import { WaypointMarkers } from "@/components/map/waypoint-markers";
import { indexAt, pointAt } from "@/lib/nav-engine/geo";
import type { NavState, RouteSnapshot } from "@/lib/nav-engine";
import type { LngLat } from "@/lib/routing/types";

/** Full-screen navigation map: progress, detour, waypoint states, rider and follow camera. */
export function NavMap({
  route,
  nav,
  follow,
  onUserPan,
}: {
  route: RouteSnapshot;
  nav: NavState | null;
  follow: boolean;
  onUserPan: () => void;
}) {
  const progressBucket = nav ? Math.round(nav.progressS / 25) : 0;
  const done = useMemo<LngLat[] | null>(() => {
    if (!nav || nav.progressS <= 0) return null;
    const i = indexAt(route.cum, nav.progressS);
    return [...route.line.slice(0, i), pointAt(route.line, route.cum, nav.progressS)];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute every ~25 m, not on every fix
  }, [route, progressBucket]);

  const doneIds = useMemo(() => {
    const set = new Set<string>();
    nav?.wp.forEach((w, i) => {
      if (w.status === "completed" || w.status === "skipped") set.add(route.waypoints[i]!.id);
    });
    return set;
  }, [nav?.wp, route.waypoints]);

  const markers = useMemo(
    () => route.waypoints.map((w) => ({ id: w.id, type: w.type, lng: w.point[0], lat: w.point[1], name: w.name })),
    [route.waypoints],
  );

  return (
    <MapView className="absolute inset-0" allowPitch controls={false} initialView={{ center: route.line[0]!, zoom: 13 }}>
      <RouteLayers main={route.line} done={done} detour={nav?.offRoute.detour?.line ?? null} />
      <WaypointMarkers waypoints={markers} doneIds={doneIds} selectedId={nav ? route.waypoints[nav.activeIndex]?.id : null} />
      {nav?.position && <RiderMarker position={[nav.position.fix.lng, nav.position.fix.lat]} heading={nav.position.heading} stale={!nav.position.qualifying} />}
      {!nav && <FitBounds coords={route.line} fitKey="overview" padding={{ top: 120, bottom: 220, left: 40, right: 40 }} />}
      <CameraFollow nav={nav} follow={follow} onUserPan={onUserPan} />
    </MapView>
  );
}

function RiderMarker({ position, heading, stale }: { position: LngLat; heading: number | null; stale: boolean }) {
  const { map } = useMap();
  const marker = useRef<Marker | null>(null);

  useEffect(() => {
    if (!map) return;
    const el = document.createElement("div");
    el.className = "mr-rider";
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", "Your position");
    el.innerHTML =
      '<div class="mr-rider__arrow"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2 4.5 20.3l.7.7L12 18l6.8 3 .7-.7z"/></svg></div>';
    marker.current = new Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat(position).addTo(map);
    return () => {
      marker.current?.remove();
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create once; updates below
  }, [map]);

  useEffect(() => {
    const m = marker.current;
    if (!m) return;
    m.setLngLat(position);
    if (heading != null) m.setRotation(heading);
    m.getElement().classList.toggle("is-stale", stale);
  }, [position, heading, stale]);

  return null;
}

/** Heading-up follow camera; any manual pan hands control back to the rider until "recenter". */
function CameraFollow({ nav, follow, onUserPan }: { nav: NavState | null; follow: boolean; onUserPan: () => void }) {
  const { map } = useMap();
  const handlePan = useEffectEvent(() => onUserPan());

  useEffect(() => {
    if (!map) return;
    const onDrag = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) handlePan();
    };
    map.on("dragstart", onDrag);
    map.on("zoomstart", onDrag);
    return () => {
      map.off("dragstart", onDrag);
      map.off("zoomstart", onDrag);
    };
  }, [map]);

  const pos = nav?.position;
  const lastMove = useRef<number | null>(null);
  useEffect(() => {
    if (!map || !follow || !pos) return;
    // Animate over the real gap between updates so the camera keeps up (and stays smooth)
    // whether fixes arrive every second or many times per second.
    const t = performance.now();
    const duration = lastMove.current == null ? 600 : Math.min(1000, Math.max(80, t - lastMove.current));
    lastMove.current = t;
    const speed = pos.speed ?? 0;
    const zoom = speed > 25 ? 14 : speed > 12 ? 15 : 16;
    map.easeTo({
      center: [pos.fix.lng, pos.fix.lat],
      bearing: pos.heading != null && speed > 2 ? pos.heading : map.getBearing(),
      zoom,
      pitch: 50,
      // Keep the rider in the lower third so more road ahead is visible.
      padding: { top: Math.round(map.getContainer().clientHeight * 0.35), bottom: 0, left: 0, right: 0 },
      duration,
      easing: (x) => x,
    });
  }, [map, follow, pos]);

  return null;
}

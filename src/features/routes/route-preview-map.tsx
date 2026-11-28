"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { RouteSketch } from "@/components/routes/route-sketch";
import type { LngLat, WaypointType } from "@/lib/routing/types";

const Inner = dynamic(() => import("./route-preview-map-inner").then((m) => m.RoutePreviewMapInner), {
  ssr: false,
  loading: () => null,
});

export type PreviewWaypoint = { id: string; type: WaypointType; lng: number; lat: number; name: string };

/**
 * The route page paints a light SVG sketch of the route at once, then swaps in the interactive
 * map (MapLibre is ~300 KB gzipped and costly to parse on a phone) once the browser is idle and
 * the map is on screen, or straight away if the rider touches it.
 */
export function RoutePreviewMap(props: { geometry: LngLat[]; waypoints: PreviewWaypoint[]; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || live) return;
    const canIdle = typeof window.requestIdleCallback === "function";
    let idle: number | undefined;
    const go = () => setLive(true);
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      idle = canIdle ? window.requestIdleCallback(go, { timeout: 2500 }) : Number(setTimeout(go, 800));
    });
    io.observe(el);
    return () => {
      io.disconnect();
      if (idle !== undefined) {
        if (canIdle) window.cancelIdleCallback(idle);
        else clearTimeout(idle);
      }
    };
  }, [live]);

  return (
    <div ref={ref} className={`relative ${props.className ?? ""}`} onPointerDown={() => setLive(true)}>
      <RouteSketch coords={props.geometry} className="absolute inset-0 h-full w-full rounded-none" />
      {live && (
        <div className="absolute inset-0">
          <Inner {...props} />
        </div>
      )}
    </div>
  );
}

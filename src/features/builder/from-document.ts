import type { RouteDocument } from "@/server/repositories/route-documents";
import { DEFAULT_ROUTING_OPTIONS } from "@/lib/routing/types";
import type { BuilderInitial } from "./route-builder";

/** Map a stored route into the builder's initial state (includes the stored geometry, so no re-route on open). */
export function builderInitialFromDocument(doc: RouteDocument): BuilderInitial {
  const offsets = doc.waypoints.map((w) => w.offsetM ?? 0);
  return {
    routeId: doc.id,
    version: doc.version,
    name: doc.name,
    description: doc.description ?? "",
    visibility: doc.visibility,
    options: { ...DEFAULT_ROUTING_OPTIONS, ...doc.routingOptions },
    waypoints: doc.waypoints.map((w) => ({
      id: w.id,
      type: w.type,
      lng: w.lng,
      lat: w.lat,
      name: w.name,
      description: w.description ?? undefined,
      category: w.category,
      stopDurationS: w.stopDurationS,
      notes: w.notes ?? undefined,
      metadata: w.metadata,
    })),
    stored:
      doc.legs.length === doc.waypoints.length - 1 && doc.legs.length > 0
        ? {
            route: {
              provider: doc.provider ?? "unknown",
              distanceM: doc.distanceM ?? 0,
              durationS: doc.durationS ?? 0,
              geometry: doc.geometry,
              legs: doc.legs.map(({ distanceM, durationS, geometry, maneuvers }) => ({ distanceM, durationS, geometry, maneuvers })),
              snapped: doc.waypoints.map((w) => w.snapped ?? [w.lng, w.lat]),
              offsetsM: offsets,
            },
            elevation: doc.elevation,
          }
        : null,
  };
}

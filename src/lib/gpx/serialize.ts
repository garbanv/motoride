import type { LngLat, StopCategory, WaypointType } from "@/lib/routing/types";

export type GpxWaypoint = {
  type: WaypointType;
  lng: number;
  lat: number;
  name: string;
  notes?: string | null;
  category?: StopCategory | null;
  stopDurationS?: number | null;
};

export const MR_NS = "https://motoride.app/xmlschemas/gpx/v1";
export const TRP_NS = "http://www.garmin.com/xmlschemas/TripExtensions/v1";

const esc = (s: string) =>
  s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const num = (n: number) => n.toFixed(6);

/**
 * GPX 1.1 with:
 *  - <rte>: every waypoint in order. VIA → Garmin ShapingPoint (pass through silently),
 *    STOP → Garmin ViaPoint (announced stop), plus MotoRide's own type/category/duration.
 *  - <wpt>: stops, so devices without route support still show them.
 *  - <trk>: the full computed geometry, so other apps follow the exact roads.
 */
export function routeToGpx(route: {
  name: string;
  description?: string | null;
  waypoints: GpxWaypoint[];
  geometry: LngLat[];
}): string {
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="MotoRide" xmlns="http://www.topografix.com/GPX/1/1" xmlns:trp="${TRP_NS}" xmlns:mr="${MR_NS}">`,
    `  <metadata>`,
    `    <name>${esc(route.name)}</name>`,
    ...(route.description ? [`    <desc>${esc(route.description)}</desc>`] : []),
    `  </metadata>`,
  ];

  for (const w of route.waypoints.filter((w) => w.type === "STOP")) {
    lines.push(
      `  <wpt lat="${num(w.lat)}" lon="${num(w.lng)}">`,
      `    <name>${esc(w.name || "Stop")}</name>`,
      ...(w.notes ? [`    <desc>${esc(w.notes)}</desc>`] : []),
      `    <type>${esc(w.category ?? "stop")}</type>`,
      `  </wpt>`,
    );
  }

  lines.push(`  <rte>`, `    <name>${esc(route.name)}</name>`);
  for (const w of route.waypoints) {
    const garmin = w.type === "VIA" ? "<trp:ShapingPoint/>" : "<trp:ViaPoint/>";
    const attrs = [`type="${w.type}"`];
    if (w.category) attrs.push(`category="${w.category}"`);
    if (w.stopDurationS != null) attrs.push(`stopDurationS="${w.stopDurationS}"`);
    lines.push(
      `    <rtept lat="${num(w.lat)}" lon="${num(w.lng)}">`,
      `      <name>${esc(w.name || w.type)}</name>`,
      ...(w.notes ? [`      <desc>${esc(w.notes)}</desc>`] : []),
      `      <extensions>${garmin}<mr:waypoint ${attrs.join(" ")}/></extensions>`,
      `    </rtept>`,
    );
  }
  lines.push(`  </rte>`);

  if (route.geometry.length > 1) {
    lines.push(`  <trk>`, `    <name>${esc(route.name)}</name>`, `    <trkseg>`);
    for (const [lng, lat] of route.geometry) lines.push(`      <trkpt lat="${num(lat)}" lon="${num(lng)}"/>`);
    lines.push(`    </trkseg>`, `  </trk>`);
  }
  lines.push(`</gpx>`, ``);
  return lines.join("\n");
}

export function gpxFilename(name: string) {
  return (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "route") + ".gpx";
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A recorded ride as a GPX 1.1 track (time and elevation per point). */
export function rideToGpx(ride: { name: string; startedAt: Date; points: { lng: number; lat: number; ele: number; m: number }[] }): string {
  const t0 = ride.startedAt.getTime();
  const pts = ride.points
    .map((p) => {
      const ele = p.ele ? `<ele>${p.ele.toFixed(1)}</ele>` : "";
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}<time>${new Date(t0 + p.m * 1000).toISOString()}</time></trkpt>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MotoRide" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(ride.name)}</name><time>${ride.startedAt.toISOString()}</time></metadata>
  <trk>
    <name>${xml(ride.name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

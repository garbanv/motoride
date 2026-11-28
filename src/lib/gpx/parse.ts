import { bestInsertIndex, normalizeTypes, newWaypointId, type DraftWaypoint } from "@/lib/routing/waypoints";
import { lineLength, simplify } from "@/lib/geo/measure";
import { STOP_CATEGORIES, type LngLat, type StopCategory } from "@/lib/routing/types";

export type GpxImport = {
  name: string;
  description: string;
  waypoints: DraftWaypoint[];
  /** What the importer did, shown to the user. */
  notes: string[];
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TRACK_POINTS = 200_000;
/** A track becomes this many points at most, so the router can re-create the line. */
const MAX_TRACK_VIAS = 25;

export class GpxError extends Error {}

/**
 * Parse a GPX file (browser: uses DOMParser). Priority: <rte> (planned route) → <trk> (recorded
 * or exported line, simplified to via points) → <wpt> list. Stand-alone <wpt>s next to a track
 * become stops, inserted where they fit best.
 */
export function parseGpx(xml: string): GpxImport {
  if (xml.length > MAX_FILE_BYTES) throw new GpxError("GPX file is larger than 5 MB");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new GpxError("GPX files with DTDs aren't supported");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length || doc.documentElement.localName !== "gpx") {
    throw new GpxError("That file isn't valid GPX");
  }

  // Match by local name regardless of namespace prefix (gpx:, trp:, mr: …). Avoids relying on
  // getElementsByTagNameNS("*") which some DOM implementations don't support.
  const localName = (e: Element) => (e.localName || e.nodeName).split(":").pop()!;
  const all = (el: Document | Element, tag: string) =>
    Array.from(el.getElementsByTagName("*")).filter((e) => localName(e) === tag);
  const child = (el: Element, tag: string) => all(el, tag).find((c) => c.parentElement === el);
  const text = (el: Element | undefined) => el?.textContent?.trim() ?? "";
  const pt = (el: Element): LngLat | null => {
    const lat = Number(el.getAttribute("lat")), lng = Number(el.getAttribute("lon"));
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;
  };

  const meta = all(doc, "metadata")[0];
  const notes: string[] = [];
  let name = text(meta && child(meta, "name"));
  const description = text(meta && child(meta, "desc"));
  let waypoints: DraftWaypoint[] = [];

  const rte = all(doc, "rte")[0];
  const rtepts = rte ? all(rte, "rtept") : [];
  const trkpts = all(doc, "trkpt");
  const wpts = all(doc, "wpt");

  if (rtepts.length >= 2) {
    name ||= text(child(rte!, "name"));
    for (const el of rtepts) {
      const p = pt(el);
      if (!p) continue;
      const mr = all(el, "waypoint")[0];
      const mrType = mr?.getAttribute("type");
      const isGarminVia = all(el, "ViaPoint").length > 0;
      const category = mr?.getAttribute("category");
      const duration = mr?.getAttribute("stopDurationS");
      const type = mrType === "STOP" || (!mrType && isGarminVia) ? "STOP" : "VIA";
      waypoints.push({
        id: newWaypointId(),
        type,
        lng: p[0],
        lat: p[1],
        name: text(child(el, "name")),
        notes: text(child(el, "desc")) || undefined,
        category: type === "STOP" && STOP_CATEGORIES.includes(category as StopCategory) ? (category as StopCategory) : type === "STOP" ? "other" : null,
        stopDurationS: type === "STOP" && duration != null && Number.isFinite(Number(duration)) ? Number(duration) : null,
      });
    }
    notes.push(`Imported the planned route with ${waypoints.length} points.`);
  } else if (trkpts.length >= 2) {
    if (trkpts.length > MAX_TRACK_POINTS) throw new GpxError("Track has too many points");
    const track = trkpts.map(pt).filter((p): p is LngLat => !!p);
    name ||= text(all(doc, "trk")[0] && child(all(doc, "trk")[0]!, "name"));
    // Increase tolerance until the track is described by few enough points.
    let tol = 50, pts = simplify(track, tol);
    while (pts.length > MAX_TRACK_VIAS && tol < 50_000) pts = simplify(track, (tol *= 1.6));
    waypoints = pts.map(([lng, lat], i) => ({
      id: newWaypointId(),
      type: "VIA",
      lng,
      lat,
      name: i === 0 ? "Start" : i === pts.length - 1 ? "Finish" : "",
    }));
    notes.push(
      `Converted a ${(lineLength(track) / 1000).toFixed(0)} km track into ${pts.length} points; the route will follow roads between them.`,
    );
    for (const el of wpts) {
      const p = pt(el);
      if (!p) continue;
      const at = bestInsertIndex(waypoints, p);
      waypoints.splice(at, 0, {
        id: newWaypointId(),
        type: "STOP",
        lng: p[0],
        lat: p[1],
        name: text(child(el, "name")),
        notes: text(child(el, "desc")) || undefined,
        category: "other",
      });
    }
    if (wpts.length) notes.push(`Added ${wpts.length} waypoint(s) from the file as stops.`);
  } else if (wpts.length >= 2) {
    waypoints = wpts
      .map((el) => ({ el, p: pt(el) }))
      .filter((x): x is { el: Element; p: LngLat } => !!x.p)
      .map(({ el, p }) => ({ id: newWaypointId(), type: "VIA" as const, lng: p[0], lat: p[1], name: text(child(el, "name")) }));
    notes.push(`Imported ${waypoints.length} waypoints in file order.`);
  } else {
    throw new GpxError("No route, track or waypoints found in this file");
  }

  if (waypoints.length < 2) throw new GpxError("The file needs at least two usable points");
  if (waypoints.length > 500) throw new GpxError("The file has more than 500 points");
  return { name: name || "Imported route", description, waypoints: normalizeTypes(waypoints), notes };
}

// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { GpxError, parseGpx } from "@/lib/gpx/parse";
import { routeToGpx, type GpxWaypoint } from "@/lib/gpx/serialize";

const waypoints: GpxWaypoint[] = [
  { type: "START", lng: 10.3707, lat: 46.4669, name: "Bormio" },
  { type: "VIA", lng: 10.4527, lat: 46.5287, name: "Passo dello Stelvio" },
  { type: "STOP", lng: 10.5552, lat: 46.6716, name: "Lunch & coffee <Glurns>", category: "food", stopDurationS: 3600, notes: "Park by the gate" },
  { type: "VIA", lng: 10.5317, lat: 46.8352, name: "Reschenpass" },
  { type: "DESTINATION", lng: 10.5654, lat: 47.1394, name: "Landeck" },
];

describe("GPX export → import", () => {
  it("round-trips types, names, stop metadata and order", () => {
    const xml = routeToGpx({ name: "Alps day", description: "Two passes", waypoints, geometry: waypoints.map((w) => [w.lng, w.lat]) });
    expect(xml).toContain("<trp:ShapingPoint/>");
    expect(xml).toContain("<trp:ViaPoint/>");
    expect(xml).toContain("&lt;Glurns&gt;");

    const imported = parseGpx(xml);
    expect(imported.name).toBe("Alps day");
    expect(imported.description).toBe("Two passes");
    expect(imported.waypoints.map((w) => [w.type, w.name, w.lng, w.lat])).toEqual(waypoints.map((w) => [w.type, w.name, w.lng, w.lat]));
    expect(imported.waypoints[2]).toMatchObject({ category: "food", stopDurationS: 3600, notes: "Park by the gate" });
  });

  it("reads Garmin via/shaping points from other apps", () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:trp="http://www.garmin.com/xmlschemas/TripExtensions/v1">
      <rte><name>Garmin trip</name>
        <rtept lat="46" lon="10"><name>A</name></rtept>
        <rtept lat="46.1" lon="10.1"><name>Shape</name><extensions><trp:ShapingPoint/></extensions></rtept>
        <rtept lat="46.2" lon="10.2"><name>Cafe</name><extensions><trp:ViaPoint/></extensions></rtept>
        <rtept lat="46.3" lon="10.3"><name>B</name></rtept>
      </rte></gpx>`;
    expect(parseGpx(xml).waypoints.map((w) => w.type)).toEqual(["START", "VIA", "STOP", "DESTINATION"]);
  });

  it("turns a dense track into a handful of via points and stand-alone waypoints into stops", () => {
    const pts = Array.from({ length: 2000 }, (_, i) => {
      const t = i / 1999;
      return `<trkpt lat="${(46 + t * 0.6 + Math.sin(t * 20) * 0.02).toFixed(6)}" lon="${(10 + t * 0.8).toFixed(6)}"/>`;
    }).join("");
    const xml = `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="46.3" lon="10.4"><name>Fuel</name></wpt><trk><name>Recorded</name><trkseg>${pts}</trkseg></trk></gpx>`;
    const r = parseGpx(xml);
    expect(r.waypoints.length).toBeLessThanOrEqual(26);
    expect(r.waypoints.length).toBeGreaterThan(3);
    expect(r.waypoints[0]!.type).toBe("START");
    expect(r.waypoints.at(-1)!.type).toBe("DESTINATION");
    expect(r.waypoints.filter((w) => w.type === "STOP").map((w) => w.name)).toEqual(["Fuel"]);
  });

  it("rejects non-GPX and entity tricks", () => {
    expect(() => parseGpx("<html></html>")).toThrow(GpxError);
    expect(() => parseGpx(`<!DOCTYPE gpx [<!ENTITY x "y">]><gpx/>`)).toThrow(GpxError);
  });
});

import { describe, expect, it } from "vitest";
import { RegionalRoutingProvider } from "@/server/providers/routing";
import { RoutingError, type RoutingProvider } from "@/server/providers/routing/types";
import { parseCoverage } from "@/components/map/sources";
import type { ComputedRoute } from "@/lib/routing/types";

const IBERIA = parseCoverage("-9.8,35.1,4.6,44.0;-18.4,27.5,-13.2,29.6");
const opts = { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false };
const wp = (lng: number, lat: number) => ({ lng, lat, type: "START" as const });
const route = { provider: "x" } as unknown as ComputedRoute;

function fake(id: string, behaviour: "ok" | RoutingError["code"] = "ok") {
  const calls: number[] = [];
  const p: RoutingProvider = {
    id,
    async route(w) {
      calls.push(w.length);
      if (behaviour !== "ok") throw new RoutingError(behaviour, id);
      return [{ ...route, provider: id }];
    },
  };
  return { p, calls };
}

describe("home region + worldwide routing", () => {
  it("routes inside Spain locally and anything else worldwide", async () => {
    const local = fake("local"), world = fake("world");
    const r = new RegionalRoutingProvider(local.p, IBERIA, world.p);
    expect((await r.route([wp(2.17, 41.39), wp(2.82, 41.98)], opts))[0]!.provider).toBe("local"); // Barcelona → Girona
    expect((await r.route([wp(-16.25, 28.46), wp(-16.6, 28.3)], opts))[0]!.provider).toBe("local"); // Tenerife
    expect((await r.route([wp(2.17, 41.39), wp(2.35, 48.86)], opts))[0]!.provider).toBe("world"); // Barcelona → Paris
    expect((await r.route([wp(11.35, 46.5), wp(10.45, 46.53)], opts))[0]!.provider).toBe("world"); // the Alps
  });

  it("asks the worldwide service when the edge of the home box has no road in our data", async () => {
    const local = fake("local", "unreachable_point"), world = fake("world");
    const r = new RegionalRoutingProvider(local.p, IBERIA, world.p);
    expect((await r.route([wp(2.17, 41.39), wp(2.9, 42.7)], opts))[0]!.provider).toBe("world"); // → Perpignan
    expect(local.calls).toHaveLength(1);
  });

  it("explains instead of failing obscurely when there is no worldwide service", async () => {
    const r = new RegionalRoutingProvider(fake("local").p, IBERIA, null);
    await expect(r.route([wp(2.17, 41.39), wp(2.35, 48.86)], opts)).rejects.toMatchObject({ code: "outside_area" });
  });

  it("keeps routing through the worldwide service while the home engine is down", async () => {
    const r = new RegionalRoutingProvider(fake("local", "unavailable").p, IBERIA, fake("world").p);
    expect((await r.route([wp(2.17, 41.39), wp(2.82, 41.98)], opts))[0]!.provider).toBe("world");
  });

  it("does not hide real errors from the home engine", async () => {
    const r = new RegionalRoutingProvider(fake("local", "bad_request").p, IBERIA, fake("world").p);
    await expect(r.route([wp(2.17, 41.39), wp(2.82, 41.98)], opts)).rejects.toMatchObject({ code: "bad_request" });
  });

  it("reports a home-engine outage when there is no worldwide service", async () => {
    const r = new RegionalRoutingProvider(fake("local", "unavailable").p, IBERIA, null);
    await expect(r.route([wp(2.17, 41.39), wp(2.82, 41.98)], opts)).rejects.toMatchObject({ code: "unavailable" });
  });
});

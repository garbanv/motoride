import { describe, expect, it } from "vitest";
import { remainingDistance, remainingSeconds, type NavState } from "@/lib/nav-engine";
import { makeRoute, outAndBackLine, Ride, stay, T0, track, windingLine } from "../support/nav-sim";

const line = windingLine(20_000);
/** START 0 · VIA 4 km · VIA 8 km · VIA 12 km · DEST 20 km */
const threeVias = () =>
  makeRoute(line, [
    { at: 0, type: "START", name: "Home" },
    { at: 4000, type: "VIA", name: "Pass A" },
    { at: 8000, type: "VIA", name: "Pass B" },
    { at: 12000, type: "VIA", name: "Pass C" },
    { at: 20000, type: "DESTINATION", name: "Hotel" },
  ]);
/** START · VIA 4 km · STOP 9 km (lunch) · VIA 14 km · DEST 20 km */
const withStop = () =>
  makeRoute(line, [
    { at: 0, type: "START", name: "Home" },
    { at: 4000, type: "VIA", name: "Pass A" },
    { at: 9000, type: "STOP", name: "Lunch", stopMin: 45 },
    { at: 14000, type: "VIA", name: "Pass C" },
    { at: 20000, type: "DESTINATION", name: "Hotel" },
  ]);

/** Invariants 1 & 2 over a whole ride history. */
function assertInvariants(ride: Ride) {
  const finishedAt = new Map<number, number>();
  ride.history.forEach((s, step) => {
    s.wp.forEach((w, i) => {
      const done = w.status === "completed" || w.status === "skipped";
      if (done && !finishedAt.has(i)) finishedAt.set(i, step);
      if (!done && finishedAt.has(i)) throw new Error(`waypoint ${i} re-activated at step ${step}`);
    });
  });
  for (const r of ride.reroutes()) {
    // Reconstruct: the state right before the reroute effect must have had this target unfinished.
    expect(["completed", "skipped"]).not.toContain(ride.history.find((s) => s.activeIndex === r.targetIndex)?.wp[r.targetIndex]?.status);
  }
}

describe("Scenario 1 — passing through via points", () => {
  it("completes vias in order without confirmation or rerouting", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 13_000 }));
    expect([1, 2, 3].map((i) => ride.status(i))).toEqual(["completed", "completed", "completed"]);
    expect(ride.state.wp.slice(1, 4).map((w) => w.completion)).toEqual(["passed", "passed", "passed"]);
    expect(ride.state.activeIndex).toBe(4);
    expect(ride.reroutes()).toHaveLength(0);
    // activeIndex never decreases
    const seq = ride.history.map((s) => s.activeIndex);
    expect(seq.every((v, i) => i === 0 || v >= seq[i - 1]!)).toBe(true);
    expect(ride.effects.filter((e) => e.type === "announce" && e.kind === "via_passed")).toHaveLength(3);
    assertInvariants(ride);
  });

  it("works with noisy GPS (σ 8 m) and never completes early", () => {
    const route = threeVias();
    const ride = new Ride(route);
    for (const fix of track(route, { from: 0, to: 13_000, noise: 8, accuracy: 12, seed: 42 })) {
      ride.send({ type: "GPS_FIX", fix });
      const s = ride.state.position!.s;
      // A via may only be completed once the rider is actually beyond it.
      [1, 2, 3].forEach((i) => {
        if (ride.status(i) === "completed") expect(s).toBeGreaterThan(route.waypoints[i]!.offsetM - 60);
      });
    }
    expect([1, 2, 3].map((i) => ride.status(i))).toEqual(["completed", "completed", "completed"]);
    expect(ride.state.status).not.toBe("OFF_ROUTE");
    assertInvariants(ride);
  });

  it("completes a via placed off the road by closest approach", () => {
    const route = makeRoute(line, [
      { at: 0, type: "START", name: "A" },
      { at: 5000, type: "VIA", name: "Village square", offRoadM: 30 },
      { at: 20000, type: "DESTINATION", name: "B" },
    ]);
    const ride = new Ride(route).feed(track(route, { from: 0, to: 5300 }));
    expect(ride.status(1)).toBe("completed");
  });

  it("ignores poor-accuracy fixes (invariant 4)", () => {
    const route = threeVias();
    const ride = new Ride(route)
      .feed(track(route, { from: 0, to: 3900 }))
      .feed(track(route, { from: 3915, to: 4500, accuracy: 120, t0: T0 + 400_000 }));
    expect(ride.status(1)).toBe("active");
    ride.feed(track(route, { from: 4515, to: 4600, accuracy: 8, t0: T0 + 600_000 }));
    expect(ride.status(1)).toBe("completed");
  });

  it("does not jump ahead on an out-and-back road", () => {
    const route = makeRoute(outAndBackLine(6000), [
      { at: 0, type: "START", name: "Town" },
      { at: 5000, type: "VIA", name: "Turnaround side" },
      { at: 7000, type: "VIA", name: "Return leg" }, // same road, other direction
      { at: 12000, type: "DESTINATION", name: "Town" },
    ]);
    // Ride out to 4.9 km: we are physically next to the "Return leg" via (7 km = 5 km from the far end… back at 5 km)
    const ride = new Ride(route).feed(track(route, { from: 0, to: 4900 }));
    expect(ride.status(1)).toBe("active");
    expect(ride.status(2)).toBe("pending");
    ride.feed(track(route, { from: 4915, to: 7300, t0: ride.lastT + 1000 }));
    expect([ride.status(1), ride.status(2)]).toEqual(["completed", "completed"]);
  });
});

describe("Scenario 2 — mandatory stop", () => {
  it("announces, detects arrival and keeps the stop active until departure is confirmed", () => {
    const route = withStop();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 8200 }));
    expect(ride.state.status).toBe("APPROACHING_STOP");
    expect(ride.effects.some((e) => e.type === "announce" && e.kind === "approaching_stop")).toBe(true);

    ride.feed(track(route, { from: 8215, to: 9000, t0: ride.lastT + 1000 }));
    expect(ride.state.status).toBe("STOP_REACHED");
    expect(ride.status(2)).toBe("reached");

    // Rider parks: dwell → STOPPED automatically.
    ride.feed(stay(route.waypoints[2]!.point, 25, ride.lastT + 1000));
    expect(ride.state.status).toBe("STOPPED");

    // Even riding on, the stop stays active until the rider says so (invariant 3).
    ride.feed(track(route, { from: 9015, to: 10_500, t0: ride.lastT + 1000 }));
    expect(ride.state.activeIndex).toBe(2);
    expect(ride.status(3)).toBe("pending");

    ride.send({ type: "CONFIRM_DEPARTURE", now: ride.lastT + 500 });
    expect(ride.status(2)).toBe("completed");
    expect(ride.state.wp[2]!.completion).toBe("manual_confirm");
    expect(ride.state.activeIndex).toBe(3);
    ride.feed(track(route, { from: 10_515, to: 14_500, t0: ride.lastT + 1000 }));
    expect(ride.status(3)).toBe("completed");
    assertInvariants(ride);
  });

  it("riding past without stopping still never skips the stop", () => {
    const route = withStop();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 15_000, speed: 25 }));
    expect(ride.state.activeIndex).toBe(2);
    expect(ride.state.status).toBe("STOP_REACHED");
    expect(ride.status(3)).toBe("pending"); // via after the stop is not completed either
  });

  it("a sparse jump past the stop raises the overshoot prompt; skipping is explicit", () => {
    const route = withStop();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 8500 }));
    ride.send({ type: "APP_RESUMED", now: ride.lastT + 60_000, gapMs: 60_000 });
    ride.feed(track(route, { from: 9600, to: 9700, t0: ride.lastT + 60_000 }));
    expect(ride.state.status).toBe("STOP_REACHED");
    expect(ride.state.stop.overshoot).toBe(true);
    ride.send({ type: "SKIP_STOP", now: ride.lastT + 1000 });
    expect(ride.status(2)).toBe("skipped");
    expect(ride.state.wp[2]!.completion).toBe("manual_skip");
    expect(ride.state.activeIndex).toBe(3);
  });

  it("reaching the destination completes the ride", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 20_000 }));
    expect(ride.state.status).toBe("ROUTE_COMPLETED");
    expect(ride.effects.some((e) => e.type === "wakeLock" && !e.on)).toBe(true);
  });
});

describe("Scenario 3 — route deviation", () => {
  it("reroutes to the next relevant waypoint, never back to completed vias", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 9000 }));
    expect([ride.status(1), ride.status(2)]).toEqual(["completed", "completed"]);

    // Leave the road 400 m sideways between 9.2 km and 13 km.
    const detour = (s: number) => (s > 9200 && s < 13_000 ? 400 : 0);
    const off = track(route, { from: 9015, to: 10_000, lateral: detour, t0: ride.lastT + 1000 });
    ride.feed(off);
    expect(ride.state.status).toBe("OFF_ROUTE");
    const reroutes = ride.reroutes();
    expect(reroutes.length).toBeGreaterThanOrEqual(1);
    for (const r of reroutes) {
      expect(r.targetIndex).toBe(3);
      expect(r.to).toMatchObject({ lng: route.waypoints[3]!.point[0], lat: route.waypoints[3]!.point[1] });
    }

    // The router answers with a detour; the rider follows it and rejoins after via 3.
    ride.send({
      type: "REROUTE_RESULT",
      detour: { line: [route.waypoints[3]!.point, route.waypoints[3]!.point], targetIndex: 3, distanceM: 3000, durationS: 200, maneuvers: [], rejoinS: null },
      now: ride.lastT,
    });
    ride.feed(track(route, { from: 10_015, to: 12_900, lateral: detour, t0: ride.lastT + 1000 }));
    ride.feed(track(route, { from: 13_100, to: 13_400, t0: ride.lastT + 1000 }));

    expect(ride.state.status).not.toBe("OFF_ROUTE");
    expect(ride.status(3)).toBe("completed");
    expect(ride.state.wp[3]!.completion).toBe("rejoined_ahead");
    expect([ride.status(1), ride.status(2)]).toEqual(["completed", "completed"]);
    expect(ride.state.offRoute.detour).toBeNull();
    assertInvariants(ride);
  });

  it("brief GPS jitter does not trigger off-route (hysteresis)", () => {
    const route = threeVias();
    const blip = (s: number) => (s > 2000 && s < 2040 ? 120 : 0);
    const ride = new Ride(route).feed(track(route, { from: 0, to: 3000, lateral: blip }));
    expect(ride.history.some((s) => s.status === "OFF_ROUTE")).toBe(false);
  });

  it("falls back to crow-flies guidance when rerouting fails (offline)", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 5000 }));
    ride.feed(track(route, { from: 5015, to: 5400, lateral: () => 500, t0: ride.lastT + 1000 }));
    expect(ride.state.status).toBe("OFF_ROUTE");
    ride.send({ type: "REROUTE_FAILED", reason: "offline", now: ride.lastT });
    expect(ride.state.offRoute.fallback).toBe(true);
    // Keeps working with the stored route: rejoin and carry on.
    ride.feed(track(route, { from: 5400, to: 8300, t0: ride.lastT + 1000 }));
    expect(ride.status(2)).toBe("completed");
    expect(ride.state.status).not.toBe("OFF_ROUTE");
  });
});

describe("Scenario 4 — pause and resume", () => {
  it("snapshot round-trips and resume restores waypoint, progress and state", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 5500 }));
    const before = ride.state;
    ride.send({ type: "PAUSE", now: ride.lastT + 100 });
    expect(ride.state.status).toBe("PAUSED");
    expect(ride.state.pausedFrom).toBe(before.status);

    // Persist → restore (what IndexedDB / the server store).
    const restored = JSON.parse(JSON.stringify(ride.state)) as NavState;
    expect(restored).toEqual(ride.state);
    ride.state = restored;

    // GPS keeps updating the position while paused, but nothing advances.
    ride.feed(track(route, { from: 5515, to: 8500, t0: ride.lastT + 1000 }));
    expect(ride.state.activeIndex).toBe(before.activeIndex);
    expect(ride.state.progressS).toBe(before.progressS);
    expect(ride.status(2)).toBe("active");
    expect(ride.state.position!.s).toBeGreaterThan(8000);

    ride.send({ type: "RESUME", now: ride.lastT + 100 });
    // Catch-up on resume: the via passed while paused completes now.
    expect(ride.status(2)).toBe("completed");
    expect(ride.state.wp[2]!.completion).toBe("catch_up");
    expect(ride.state.activeIndex).toBe(3);
    expect(["NAVIGATING", "APPROACHING_WAYPOINT"]).toContain(ride.state.status);
  });

  it("tracks remaining distance and time", () => {
    const route = withStop();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 10_000 / 2 }));
    expect(remainingDistance(ride.state)).toBeCloseTo(route.totalM - 5000, -2);
    // ride ~15 000 m at 15 m/s = 1000 s, plus the 45 min stop still ahead
    expect(remainingSeconds(ride.state)).toBeGreaterThan(45 * 60 + 900);
  });
});

describe("robustness", () => {
  it("ignores a physically impossible jump", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 3000 }));
    const far = track(route, { from: 15_000, to: 15_000, t0: ride.lastT + 1000 });
    ride.feed(far);
    expect(ride.state.activeIndex).toBe(1);
    expect(ride.state.progressS).toBeLessThan(3100);
  });

  it("undo is the only way back to a finished waypoint", () => {
    const route = threeVias();
    const ride = new Ride(route).feed(track(route, { from: 0, to: 4500 }));
    expect(ride.status(1)).toBe("completed");
    ride.send({ type: "UNDO_LAST", now: ride.lastT + 1 });
    expect(ride.status(1)).toBe("active");
    expect(ride.state.activeIndex).toBe(1);
  });

  it("randomised rides never violate the invariants", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const route = withStop();
      const ride = new Ride(route);
      ride.feed(track(route, { from: 0, to: 9000, noise: 15, accuracy: 20, seed, speed: 10 + seed }));
      ride.send({ type: "CONFIRM_ARRIVAL", now: ride.lastT + 1 });
      ride.send({ type: "CONFIRM_DEPARTURE", now: ride.lastT + 2 });
      ride.feed(track(route, { from: 9100, to: 20_000, noise: 15, accuracy: 20, seed: seed + 100, lateral: (s) => (s > 15_000 && s < 16_000 ? 300 : 0), t0: ride.lastT + 1000 }));
      assertInvariants(ride);
    }
  });
});

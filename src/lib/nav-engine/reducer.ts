/**
 * The navigation engine: a pure, deterministic reducer.
 *
 *   reduce(state, event) → { state, effects }
 *
 * No clock, no I/O, no React. Time arrives through events (fix timestamps, `now`).
 * Side effects (speech, persistence, rerouting) are returned as data for a runner to execute.
 *
 * Invariants (see docs/03-navigation-engine.md §1), all covered by tests:
 *  1. A completed/skipped waypoint never becomes active again automatically (only UNDO_LAST).
 *  2. Reroute requests never target completed/skipped waypoints.
 *  3. Stops are never auto-skipped: they need arrival or an explicit skip.
 *  4. Fixes with poor accuracy update the displayed position but never change waypoint state.
 */
import { DEFAULT_NAV_CONFIG } from "./config";
import { angleDiff, bearing, cumulative, distance, matchOnLine, pointAt } from "./geo";
import type {
  Completion,
  Fix,
  MatchedPosition,
  NavConfig,
  NavEffect,
  NavEvent,
  NavState,
  NavStatus,
  RouteSnapshot,
  SpokenTarget,
} from "./types";

const MAX_LOG = 300;

export type ReduceResult = { state: NavState; effects: NavEffect[] };

export function createNavState(route: RouteSnapshot, config: Partial<NavConfig> = {}, now: number): NavState {
  const wp = route.waypoints.map(() => ({ status: "pending" as const }));
  const state: NavState = {
    schemaVersion: 1,
    status: "NAVIGATING",
    pausedFrom: null,
    route,
    config: { ...DEFAULT_NAV_CONFIG, ...config },
    activeIndex: 0,
    wp,
    position: null,
    progressS: 0,
    detector: freshDetector(),
    stop: freshStop(),
    offRoute: freshOffRoute(),
    catchUp: true, // the first fix may be anywhere along the route
    lastFixAt: null,
    flash: null,
    stats: { startedAt: now, movingS: 0, pausedS: 0, distanceM: 0, lastAt: now },
    eventLog: [],
  };
  // The start point is where the ride begins: it's done as soon as we start.
  state.wp[0] = { status: "completed", completion: "passed", completedAt: now };
  setActive(state, 1);
  return state;
}

/** Copy-on-write: share the (large, immutable) route; copy the small mutable parts. */
function draft(prev: NavState): NavState {
  return {
    ...prev,
    wp: prev.wp.map((w) => ({ ...w })),
    detector: { ...prev.detector },
    stop: { ...prev.stop },
    offRoute: { ...prev.offRoute },
    stats: { ...prev.stats },
    eventLog: prev.eventLog.length >= MAX_LOG ? prev.eventLog.slice(-MAX_LOG + 1) : prev.eventLog.slice(),
    flash: null,
  };
}

export function reduce(prev: NavState | null, event: NavEvent): ReduceResult {
  const effects: NavEffect[] = [];

  if (event.type === "START") {
    const s = createNavState(event.route, event.config, event.now);
    log(s, event.now, "START");
    const next = s.route.waypoints[s.activeIndex];
    effects.push(
      { type: "wakeLock", on: true },
      { type: "announce", kind: "start", say: { kind: "start", next: next ? target(s, s.activeIndex) : null } },
      { type: "persist", immediate: true },
      { type: "sync" },
    );
    return { state: s, effects };
  }
  if (!prev) return { state: prev as unknown as NavState, effects };
  const s = draft(prev);

  switch (event.type) {
    case "GPS_FIX":
      onFix(s, event.fix, effects);
      break;

    case "TICK": {
      const dt = Math.max(0, (event.now - s.stats.lastAt) / 1000);
      if (s.status === "PAUSED") s.stats.pausedS += dt;
      s.stats.lastAt = event.now;
      return { state: s, effects };
    }

    case "PAUSE":
      if (isActive(s.status)) {
        s.pausedFrom = s.status;
        s.status = "PAUSED";
        log(s, event.now, "PAUSE");
        effects.push({ type: "wakeLock", on: false }, { type: "persist", immediate: true }, { type: "sync" });
      }
      break;

    case "RESUME":
      if (s.status === "PAUSED") {
        s.status = s.pausedFrom ?? "NAVIGATING";
        s.pausedFrom = null;
        s.catchUp = true;
        log(s, event.now, "RESUME");
        effects.push({ type: "wakeLock", on: true });
        // Catch up on whatever happened while paused, using the latest position.
        if (s.position) rematch(s, s.position.fix, effects);
        effects.push({ type: "persist", immediate: true }, { type: "sync" });
      }
      break;

    case "STOP_NAV":
      s.status = "IDLE";
      log(s, event.now, "STOP_NAV");
      effects.push({ type: "wakeLock", on: false }, { type: "persist", immediate: true }, { type: "sync" });
      break;

    case "APP_RESUMED":
      if (event.gapMs >= s.config.catchUpGapMs) {
        s.catchUp = true;
        log(s, event.now, `APP_RESUMED gap=${Math.round(event.gapMs / 1000)}s`);
      }
      break;

    case "CONFIG_CHANGED":
      s.config = { ...s.config, ...event.config };
      break;

    case "CONFIRM_ARRIVAL":
      if (s.status === "STOP_REACHED") {
        s.status = "STOPPED";
        s.stop.confirmedAt = event.now;
        s.stop.overshoot = false;
        log(s, event.now, "CONFIRM_ARRIVAL");
        effects.push({ type: "persist", immediate: true }, { type: "sync" });
      }
      break;

    case "CONFIRM_DEPARTURE":
      if (s.status === "STOPPED" || s.status === "STOP_REACHED") {
        log(s, event.now, "CONFIRM_DEPARTURE");
        completeActive(s, "manual_confirm", event.now, effects);
      }
      break;

    case "SKIP_STOP":
      if (s.route.waypoints[s.activeIndex]?.type === "STOP") {
        log(s, event.now, "SKIP_STOP");
        completeActive(s, "manual_skip", event.now, effects);
      }
      break;

    case "SKIP_WAYPOINT":
      if (isActive(s.status)) {
        log(s, event.now, "SKIP_WAYPOINT");
        completeActive(s, "manual_skip", event.now, effects);
      }
      break;

    case "UNDO_LAST": {
      // The only way a finished waypoint becomes active again (invariant 1): an explicit rider action.
      let i = s.activeIndex - 1;
      while (i > 0 && s.wp[i]!.status !== "completed" && s.wp[i]!.status !== "skipped") i--;
      if (i <= 0) break;
      for (let j = i; j < s.wp.length; j++) if (j !== i && s.wp[j]!.status === "active") s.wp[j] = { status: "pending" };
      s.wp[i] = { status: "pending" };
      setActive(s, i);
      s.progressS = Math.min(s.progressS, Math.max(0, s.route.waypoints[i]!.offsetM - s.config.matchWindowBackM));
      s.status = "NAVIGATING";
      s.offRoute = freshOffRoute();
      log(s, event.now, `UNDO_LAST → ${i}`);
      effects.push({ type: "persist", immediate: true }, { type: "sync" });
      break;
    }

    case "TURN_BACK_TO_STOP": {
      const w = s.route.waypoints[s.activeIndex];
      if (!w || w.type === "VIA" || !s.position) break;
      // Let the matcher look behind again so arriving at the stop is detected.
      s.progressS = Math.min(s.progressS, Math.max(0, w.offsetM - 250));
      s.stop = freshStop();
      s.status = "OFF_ROUTE";
      s.offRoute = { ...freshOffRoute(), since: event.now };
      log(s, event.now, "TURN_BACK_TO_STOP");
      requestReroute(s, event.now, effects, true);
      break;
    }

    case "REQUEST_REROUTE":
      if (s.status === "OFF_ROUTE" && s.position) requestReroute(s, event.now, effects, true);
      break;

    case "REROUTE_RESULT": {
      if (s.status !== "OFF_ROUTE") {
        s.offRoute.rerouteInFlight = false;
        break; // back on route already; ignore stale result
      }
      const first = !s.offRoute.detour;
      s.offRoute.detour = { ...event.detour, cum: cumulative(event.detour.line), createdAt: event.now };
      s.offRoute.detourS = 0;
      s.offRoute.rerouteInFlight = false;
      s.offRoute.rerouteFailures = 0;
      s.offRoute.fallback = false;
      log(s, event.now, `REROUTE_RESULT → ${event.detour.targetIndex}`);
      if (first) {
        effects.push({ type: "announce", kind: "rerouted", say: { kind: "rerouted", name: s.route.waypoints[event.detour.targetIndex]?.name ?? "" } });
      }
      effects.push({ type: "persist", immediate: false });
      break;
    }

    case "REROUTE_FAILED":
      s.offRoute.rerouteInFlight = false;
      s.offRoute.rerouteFailures += 1;
      s.offRoute.fallback = true; // UI: bearing arrow + crow-flies distance to the target
      log(s, event.now, `REROUTE_FAILED ${event.reason}`);
      break;
  }

  return { state: s, effects };
}

// ───────────────────────────── fixes & matching ─────────────────────────────

function onFix(s: NavState, fix: Fix, effects: NavEffect[]) {
  if (s.status === "IDLE" || s.status === "ROUTE_COMPLETED") return;
  if (s.lastFixAt != null && fix.timestamp <= s.lastFixAt) return; // duplicate / out of order

  const prevFix = s.position?.fix ?? null;
  const dt = prevFix ? (fix.timestamp - prevFix.timestamp) / 1000 : null;
  if (s.lastFixAt != null && fix.timestamp - s.lastFixAt >= s.config.catchUpGapMs) s.catchUp = true;

  const moved = prevFix ? distance([prevFix.lng, prevFix.lat], [fix.lng, fix.lat]) : 0;
  const implausible = dt != null && dt > 0 && moved / dt > s.config.maxPlausibleSpeed && !s.catchUp;

  if (dt != null && dt > 0 && dt < 30 && s.status !== "PAUSED" && !implausible) {
    const v = fix.speed ?? moved / dt;
    if (v > 1.5) {
      s.stats.movingS += dt;
      s.stats.distanceM += moved;
    }
  }
  s.lastFixAt = fix.timestamp;
  rematch(s, fix, effects, { implausible, dt, moved });
}

/** Match a fix against the route and, unless paused, run the detectors. */
function rematch(
  s: NavState,
  fix: Fix,
  effects: NavEffect[],
  ctx: { implausible?: boolean; dt?: number | null; moved?: number } = {},
) {
  const cfg = s.config;
  const prev = s.position;
  const derivedSpeed = ctx.dt && ctx.dt > 0 && ctx.moved != null ? ctx.moved / ctx.dt : null;
  const speed = fix.speed ?? derivedSpeed ?? prev?.speed ?? null;
  const heading =
    fix.heading != null && (speed ?? 0) > 1
      ? fix.heading
      : prev && ctx.moved != null && ctx.moved > 5
        ? bearing([prev.fix.lng, prev.fix.lat], [fix.lng, fix.lat])
        : (prev?.heading ?? null);

  const qualifying = fix.accuracy <= cfg.maxAccuracyForCompletion && !ctx.implausible;
  const onRouteDist = cfg.onRouteDistBase + fix.accuracy;
  const p: [number, number] = [fix.lng, fix.lat];
  const matchHeading = (speed ?? 0) > 3 ? heading : null;
  const { line, cum, totalM } = s.route;

  // Windowed match around current progress: robust to loops, hairpins and out-and-back roads.
  const ahead = Math.max(2000, (speed ?? 15) * 60);
  let m = matchOnLine(line, cum, p, s.progressS - cfg.matchWindowBackM, s.progressS + ahead, matchHeading);
  let global = false;
  // Global re-acquisition (only forward of progress): after a gap, while off route, or while
  // paused (progress is frozen then, so the window would stop following the rider).
  if ((!m || m.dist > onRouteDist) && (s.catchUp || s.status === "OFF_ROUTE" || s.status === "PAUSED") && qualifying) {
    const g = matchOnLine(line, cum, p, s.progressS - cfg.matchWindowBackM, totalM, matchHeading);
    if (g && g.dist <= onRouteDist) {
      m = g;
      global = true;
    }
  }
  if (!m) return;

  const position: MatchedPosition = {
    fix,
    s: m.s,
    lateralM: m.dist,
    segIndex: m.segIndex,
    qualifying,
    onRoute: m.dist <= onRouteDist,
    heading,
    speed,
  };
  s.position = position;

  if (s.status === "PAUSED") return; // position only; no state changes while paused
  if (!qualifying) return; // invariant 4

  const before = s.progressS;
  if (position.onRoute) s.progressS = Math.max(s.progressS, position.s);
  const jumpedAhead = global && s.progressS - before > 100;
  const jumpKind: Completion | null = jumpedAhead ? (s.status === "OFF_ROUTE" ? "rejoined_ahead" : "catch_up") : null;
  s.catchUp = false;

  runDetectors(s, effects, jumpKind);
}

// ───────────────────────────── detectors ─────────────────────────────

function runDetectors(s: NavState, effects: NavEffect[], jumpKind: Completion | null) {
  const pos = s.position!;
  const t = pos.fix.timestamp;

  const atStop = s.status === "STOP_REACHED" || s.status === "STOPPED";
  if (atStop) {
    if (stopPhase(s, effects)) return; // still at the stop
  } else {
    const wasOff = s.status === "OFF_ROUTE";
    offRoutePhase(s, effects);
    if (s.status === "OFF_ROUTE") {
      trackDetour(s);
      return;
    }
    if (wasOff && !jumpKind && s.progressS > (s.route.waypoints[s.activeIndex]?.offsetM ?? Infinity) + 100) {
      jumpKind = "rejoined_ahead"; // came back onto the route beyond the target
    }
  }

  targetsPhase(s, effects, jumpKind, t);
}

/** Off-route entry/exit with hysteresis; reroute requests while off route. */
function offRoutePhase(s: NavState, effects: NavEffect[]) {
  const pos = s.position!;
  const cfg = s.config;
  const t = pos.fix.timestamp;
  const off = s.offRoute;
  const offRouteDist = Math.max(cfg.offRouteDistMin, 2 * pos.fix.accuracy);

  if (pos.lateralM > offRouteDist) {
    off.onCount = 0;
    if (s.status !== "OFF_ROUTE") {
      off.count += 1;
      off.since ??= t;
      if (off.count >= cfg.offRouteMinFixes && t - off.since >= cfg.offRouteMinSeconds * 1000) {
        s.status = "OFF_ROUTE";
        log(s, t, "OFF_ROUTE");
        const target = s.route.waypoints[s.activeIndex];
        effects.push(
          { type: "announce", kind: "off_route", say: { kind: "off_route", target: target ? { name: target.name } : null } },
          { type: "vibrate", pattern: [400] },
        );
        if (cfg.autoReroute && cfg.offRouteStrategy !== "manual") requestReroute(s, t, effects, false);
        else off.fallback = true;
        effects.push({ type: "persist", immediate: true }, { type: "sync" });
      }
    } else if (cfg.autoReroute && cfg.offRouteStrategy !== "manual") {
      // Still off route: reroute again only if we've also left the detour (or have none yet).
      const leftDetour = off.detour
        ? (matchOnLine(off.detour.line, off.detour.cum, [pos.fix.lng, pos.fix.lat], 0, Infinity, null)?.dist ?? Infinity) > offRouteDist
        : true;
      if (leftDetour) requestReroute(s, t, effects, false);
    }
  } else if (pos.onRoute) {
    off.count = 0;
    off.since = null;
    if (s.status === "OFF_ROUTE") {
      off.onCount += 1;
      if (off.onCount >= 2) {
        s.status = "NAVIGATING";
        s.offRoute = freshOffRoute();
        s.flash = { kind: "back_on_route", at: t };
        log(s, t, "BACK_ON_ROUTE");
        effects.push({ type: "announce", kind: "back_on_route", say: { kind: "back_on_route" } }, { type: "persist", immediate: true });
      }
    }
  }
}

function requestReroute(s: NavState, t: number, effects: NavEffect[], force: boolean) {
  const off = s.offRoute;
  const pos = s.position;
  const target = s.route.waypoints[s.activeIndex];
  if (!pos || !target || off.rerouteInFlight) return;
  const backoff = s.config.rerouteMinIntervalS * 1000 * 2 ** Math.min(off.rerouteFailures, 5);
  if (!force && off.lastRerouteAt != null && t - off.lastRerouteAt < backoff) return;

  // Invariant 2: the active target is never completed/skipped; assert defensively.
  const st = s.wp[s.activeIndex]!.status;
  if (st === "completed" || st === "skipped") throw new Error("invariant: reroute towards a finished waypoint");

  let to = { lng: target.point[0], lat: target.point[1], type: target.type };
  let rejoinS: number | null = null;
  if (s.config.offRouteStrategy === "rejoin_route" && target.type === "VIA") {
    rejoinS = Math.min(s.progressS + 2000, target.offsetM);
    const [lng, lat] = pointAt(s.route.line, s.route.cum, rejoinS);
    to = { lng, lat, type: "VIA" };
  }
  off.rerouteInFlight = true;
  off.lastRerouteAt = t;
  effects.push({
    type: "reroute",
    from: { lng: pos.fix.lng, lat: pos.fix.lat, heading: pos.heading },
    to,
    targetIndex: s.activeIndex,
    rejoinS,
  });
}

/** Track progress along the detour (for distance-to-target and detour maneuvers). */
function trackDetour(s: NavState) {
  const d = s.offRoute.detour;
  if (!d) return;
  const pos = s.position!;
  const m = matchOnLine(d.line, d.cum, [pos.fix.lng, pos.fix.lat], s.offRoute.detourS - 300, s.offRoute.detourS + 3000, null);
  if (m) s.offRoute.detourS = Math.max(s.offRoute.detourS, m.s);
}

/** Stop arrival/dwell/departure. Returns true while the rider is still at the stop. */
function stopPhase(s: NavState, effects: NavEffect[]): boolean {
  const pos = s.position!;
  const cfg = s.config;
  const t = pos.fix.timestamp;
  const w = s.route.waypoints[s.activeIndex]!;
  const direct = distance([pos.fix.lng, pos.fix.lat], w.point);
  const arrivalR = Math.max(cfg.stopArrivalRadiusMin, 1.5 * pos.fix.accuracy);
  const speed = pos.speed ?? 0;

  if (s.status === "STOP_REACHED") {
    if (s.stop.overshoot && direct <= arrivalR) s.stop.overshoot = false; // came back to it
    if (!s.stop.overshoot && speed < 2 && direct <= arrivalR * 1.5) {
      s.stop.dwellSince ??= t;
      if (t - s.stop.dwellSince >= cfg.stopDwellSeconds * 1000) {
        s.status = "STOPPED";
        s.stop.confirmedAt = t;
        log(s, t, "STOPPED (dwell)");
        effects.push({ type: "persist", immediate: true }, { type: "sync" });
      }
    } else {
      s.stop.dwellSince = null;
    }
    return true; // invariant 3: never leave a stop without the rider
  }

  // STOPPED
  if (cfg.autoDepartStops && direct > 3 * arrivalR && speed > 5) {
    s.stop.departSince ??= t;
    if (t - s.stop.departSince >= 15_000) {
      log(s, t, "AUTO_DEPART");
      completeActive(s, "passed", t, effects);
      return false;
    }
  } else {
    s.stop.departSince = null;
  }
  return true;
}

/** Advance through VIA points, detect stop approach/arrival/overshoot and route completion. */
function targetsPhase(s: NavState, effects: NavEffect[], jumpKind: Completion | null, t: number) {
  const pos = s.position!;
  const cfg = s.config;
  const passed: number[] = [];

  for (let guard = 0; guard < s.route.waypoints.length; guard++) {
    const i = s.activeIndex;
    const w = s.route.waypoints[i];
    if (!w) break;
    const along = w.offsetM - s.progressS;
    const direct = distance([pos.fix.lng, pos.fix.lat], w.point);
    const acc = pos.fix.accuracy;

    if (w.type === "VIA") {
      // R3 — re-acquired on the route beyond this via (detour, shortcut, app in background).
      if (jumpKind && s.progressS > w.offsetM + 100) {
        markComplete(s, i, jumpKind, t);
        passed.push(i);
        continue;
      }
      // R1 — crossed it along the planned route (needs consecutive confirmations).
      const gate = Math.min(50, Math.max(10, acc));
      const d = s.detector;
      if (pos.onRoute && pos.s >= w.offsetM + gate) d.aheadCount += 1;
      else d.aheadCount = 0;
      const span = (pos.speed ?? 0) * 1; // ~1 s between fixes
      if (d.aheadCount >= (span > 150 ? 1 : 2)) {
        markComplete(s, i, "passed", t);
        passed.push(i);
        continue;
      }
      // R2 — closest approach to a point placed off the road (village centre, viewpoint).
      const r = Math.max(cfg.viaCaptureRadiusMin, 1.5 * acc);
      if (direct <= r || d.minDist != null) {
        if (d.minDist == null || direct < d.minDist) {
          d.minDist = direct;
          d.recedeCount = 0;
        } else if (direct > d.minDist + 2) {
          d.recedeCount += 1;
        }
        const movingAway = pos.heading == null || angleDiff(pos.heading, bearing([pos.fix.lng, pos.fix.lat], w.point)) > 90;
        if (d.minDist <= r && d.recedeCount >= 2 && movingAway) {
          markComplete(s, i, "proximity", t);
          passed.push(i);
          continue;
        }
      }
      s.status = along <= cfg.viaApproachDistance ? "APPROACHING_WAYPOINT" : "NAVIGATING";
      break;
    }

    // STOP or DESTINATION
    const arrivalR = Math.max(cfg.stopArrivalRadiusMin, 1.5 * acc);
    const arrived = direct <= arrivalR || (pos.onRoute && pos.s >= w.offsetM - 30 && pos.s <= w.offsetM + 200);
    const overshoot = !arrived && s.progressS >= w.offsetM + 200;

    if (w.type === "DESTINATION" && arrived) {
      markComplete(s, i, "passed", t);
      s.status = "ROUTE_COMPLETED";
      log(s, t, "ROUTE_COMPLETED");
      effects.push(
        { type: "announce", kind: "completed", say: { kind: "completed", destination: { name: w.name } } },
        { type: "vibrate", pattern: [200, 100, 200, 100, 400] },
        { type: "wakeLock", on: false },
        { type: "persist", immediate: true },
        { type: "sync" },
      );
      break;
    }
    if (arrived || overshoot) {
      s.status = "STOP_REACHED";
      s.wp[i] = { ...s.wp[i]!, status: "reached", reachedAt: t };
      s.stop = { ...freshStop(), arrivedAt: t, overshoot };
      log(s, t, overshoot ? `PASSED_STOP ${i}` : `ARRIVED ${i}`);
      effects.push(
        overshoot
          ? { type: "announce", kind: "passed_stop", say: { kind: "passed_stop", name: w.name } }
          : { type: "announce", kind: "arrived_stop", say: { kind: "arrived_stop", name: w.name } },
        { type: "vibrate", pattern: [200, 100, 200] },
        { type: "persist", immediate: true },
        { type: "sync" },
      );
      break;
    }
    if (along <= cfg.stopApproachNotice) {
      s.status = "APPROACHING_STOP";
      if (!s.detector.approachAnnounced) {
        s.detector.approachAnnounced = true;
        effects.push(
          { type: "announce", kind: "approaching_stop", say: { kind: "approaching_stop", target: target(s, i)! } },
          { type: "vibrate", pattern: [150, 100, 150] },
        );
      }
    } else {
      s.status = "NAVIGATING";
    }
    break;
  }

  if (passed.length) {
    const last = passed[passed.length - 1]!;
    s.flash = { kind: "via_passed", index: last, at: t };
    const names = passed.map((i) => s.route.waypoints[i]!.name).filter(Boolean);
    const next = s.route.waypoints[s.activeIndex];
    effects.push(
      {
        type: "announce",
        kind: "via_passed",
        say: { kind: "via_passed", names, next: next && s.status !== "ROUTE_COMPLETED" ? target(s, s.activeIndex) : null },
      },
      { type: "vibrate", pattern: [80] },
      { type: "persist", immediate: true },
      { type: "sync" },
    );
  }
}

// ───────────────────────────── helpers ─────────────────────────────

function markComplete(s: NavState, i: number, completion: Completion, t: number) {
  s.wp[i] = { ...s.wp[i]!, status: completion === "manual_skip" ? "skipped" : "completed", completion, completedAt: t };
  log(s, t, `${completion.toUpperCase()} ${i}`);
  setActive(s, nextPending(s, i));
}

/** Finish the active waypoint (stop departure, skip…) and move on. */
function completeActive(s: NavState, completion: Completion, t: number, effects: NavEffect[]) {
  const i = s.activeIndex;
  const w = s.route.waypoints[i];
  if (!w) return;
  markComplete(s, i, completion, t);
  s.stop = freshStop();
  if (w.type === "DESTINATION" || s.activeIndex >= s.route.waypoints.length) {
    s.status = "ROUTE_COMPLETED";
    effects.push({ type: "announce", kind: "completed", say: { kind: "completed", destination: null } }, { type: "wakeLock", on: false });
  } else {
    s.status = "NAVIGATING";
    s.flash = w.type === "STOP" ? { kind: "stop_completed", index: i, at: t } : { kind: "via_passed", index: i, at: t };
    effects.push({
      type: "announce",
      kind: "stop_completed",
      say: { kind: "stop_completed", skipped: completion === "manual_skip", name: w.name, next: target(s, s.activeIndex) },
    });
  }
  effects.push({ type: "persist", immediate: true }, { type: "sync" });
}

function nextPending(s: NavState, from: number) {
  for (let j = from + 1; j < s.wp.length; j++) if (s.wp[j]!.status === "pending" || s.wp[j]!.status === "active") return j;
  return s.wp.length;
}

function setActive(s: NavState, i: number) {
  s.activeIndex = i;
  if (s.wp[i] && s.wp[i]!.status === "pending") s.wp[i] = { ...s.wp[i]!, status: "active" };
  s.detector = freshDetector();
}

function isActive(st: NavStatus) {
  return st === "NAVIGATING" || st === "APPROACHING_WAYPOINT" || st === "APPROACHING_STOP" || st === "OFF_ROUTE" || st === "STOP_REACHED" || st === "STOPPED" || st === "WAYPOINT_REACHED";
}

function freshDetector(): NavState["detector"] {
  return { aheadCount: 0, minDist: null, recedeCount: 0, approachAnnounced: false };
}
function freshStop(): NavState["stop"] {
  return { arrivedAt: null, dwellSince: null, overshoot: false, departSince: null, confirmedAt: null };
}
function freshOffRoute(): NavState["offRoute"] {
  return { count: 0, since: null, onCount: 0, detour: null, detourS: 0, lastRerouteAt: null, rerouteInFlight: false, rerouteFailures: 0, fallback: false };
}

function log(s: NavState, t: number, e: string) {
  s.eventLog.push({ t, e });
}

function target(s: NavState, i: number): SpokenTarget | null {
  const w = s.route.waypoints[i];
  if (!w) return null;
  return { name: w.name, type: w.type, category: w.category ?? null, distM: Math.max(0, w.offsetM - s.progressS) };
}

# MotoRide — Navigation Engine Design

> Status: **Proposal for review**. This is the core of the product.

## 1. Invariants (non-negotiable, enforced by tests)

1. **Monotonic progress.** A waypoint that is `completed` or `skipped` never becomes `active` again automatically. The only way back is an explicit rider action ("Undo last waypoint").
2. **No routing towards completed waypoints.** Reroute requests are built only from `remaining` waypoints. This is checked by an assertion in the reducer and by a property test.
3. **Stops are never auto-skipped.** A STOP can only be left by rider confirmation (or the opt-in `auto_depart_stops` preference, which still requires that arrival was detected first).
4. **Uncertain GPS never advances state.** Fixes with poor accuracy can update the displayed position but cannot complete a waypoint or trigger OFF_ROUTE.
5. **Determinism.** The engine is a pure reducer. Same snapshot + same event sequence ⇒ same output, on any device. Time comes in via events (`fix.timestamp`, `TICK.now`), never `Date.now()`.

## 2. Layering

```
GeoSource (browser watchPosition | simulated GPX replay | native later)
   │  raw fixes {lat,lng,accuracy,heading?,speed?,timestamp}
   ▼
FixFilter            drop duplicates/out-of-order, reject impossible jumps (> 90 m/s),
   │                 derive heading/speed from successive fixes when the device doesn't
   ▼
navStore.dispatch({type:'GPS_FIX', fix})          ← GPS keeps flowing even while PAUSED
   ▼
reducer(state, event) → { state, effects[] }      ← pure, in src/lib/nav-engine
   ▼
Effect runner        persist snapshot · request reroute · speak · vibrate/notify ·
                     enqueue server sync · acquire/release Wake Lock
```

The UI renders from `navStore` selectors only; it never computes navigation logic.

## 3. Route model inside the engine

On `START`, the engine receives a frozen **RouteSnapshot**:

```ts
type NavWaypoint = {
  id: string; seq: number;
  type: 'START' | 'VIA' | 'STOP' | 'DESTINATION';
  name: string; category?: StopCategory; stopDurationS?: number; notes?: string;
  point: LngLat;            // snapped location
  offsetM: number;          // along-route distance from START (route_offset_m)
};
type RouteSnapshot = {
  routeId: string; version: number;
  line: LngLat[];           // full geometry
  cumDist: Float64Array;    // cumulative distance per vertex (precomputed)
  waypoints: NavWaypoint[];
  legs: { durationS: number; maneuvers: Maneuver[] }[];
};
```

Everything is expressed on a **1-D route axis** `s ∈ [0, totalLength]`. The rider's progress is `s_rider`; each waypoint sits at `offsetM`. "Has the rider passed point A?" becomes "is `s_rider` reliably beyond `A.offsetM`?" — which handles mountain-pass switchbacks, roads that pass near a waypoint twice, loops and out-and-back routes, where a pure radius test fails.

## 4. State

```ts
type NavStatus =
  | 'IDLE' | 'NAVIGATING' | 'APPROACHING_WAYPOINT' | 'WAYPOINT_REACHED'
  | 'APPROACHING_STOP' | 'STOP_REACHED' | 'STOPPED' | 'PAUSED'
  | 'ROUTE_COMPLETED' | 'OFF_ROUTE';

type NavState = {
  schemaVersion: 1;
  status: NavStatus;
  pausedFrom?: NavStatus;                 // state to restore on RESUME
  route: RouteSnapshot;
  activeIndex: number;                    // index into route.waypoints of the current target
  wpStatus: Record<string, { status: 'pending'|'active'|'reached'|'completed'|'skipped';
                             completion?: Completion; reachedAt?: number; completedAt?: number }>;
  position?: { fix: Fix; s: number; lateralM: number; segIndex: number; confidence: number };
  progressS: number;                      // max reliable s achieved (monotonic except explicit undo)
  offRoute?: { since: number; detour?: Detour; lastRerouteAt?: number; rerouteFailures: number };
  counters: { aheadOfTarget: number; offRouteFixes: number; onRouteFixes: number };
  eventLog: LoggedEvent[];                // ring buffer, last 500
  stats: { startedAt: number; movingTimeS: number; pausedTimeS: number; distanceRiddenM: number };
};
```

Derived (selectors, not stored): next waypoint, next stop, distance to next waypoint `= target.offsetM − s`, remaining distance `= total − s`, ETA (remaining leg durations scaled by progress within the current leg + remaining stop durations), current maneuver.

## 5. State machine

### Events

`START(route, config)`, `GPS_FIX(fix)`, `TICK(now)` (1 Hz, drives timeouts), `PAUSE`, `RESUME`, `STOP_NAV`,
`CONFIRM_ARRIVAL`, `CONFIRM_DEPARTURE`, `SKIP_STOP`, `SKIP_WAYPOINT` (manual, any type), `UNDO_LAST`,
`REROUTE_RESULT(detour)`, `REROUTE_FAILED(reason)`, `APP_RESUMED(gapMs)` (visibility regained), `CONFIG_CHANGED`.

### Diagram

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> NAVIGATING: START (PLAY)

  NAVIGATING --> APPROACHING_WAYPOINT: target=VIA and dist ≤ approachVia
  APPROACHING_WAYPOINT --> WAYPOINT_REACHED: via passed (see §6)
  NAVIGATING --> WAYPOINT_REACHED: via passed (fast rider / sparse fixes)
  WAYPOINT_REACHED --> NAVIGATING: immediately (same reducer call)\nactiveIndex++ , announce next
  WAYPOINT_REACHED --> APPROACHING_STOP: next target is STOP and already close

  NAVIGATING --> APPROACHING_STOP: target=STOP and dist ≤ stop_approach_notice_m
  APPROACHING_STOP --> STOP_REACHED: arrival detected
  APPROACHING_STOP --> STOP_REACHED: rider passes stop (overshoot) → prompt "Turn back / Skip"
  STOP_REACHED --> STOPPED: CONFIRM_ARRIVAL or dwell (speed<2 m/s for 20 s within arrival radius)
  STOPPED --> NAVIGATING: CONFIRM_DEPARTURE / SKIP_STOP\n(or auto_depart_stops: left radius at speed)
  STOP_REACHED --> NAVIGATING: SKIP_STOP (explicit)

  NAVIGATING --> OFF_ROUTE: lateral > offRouteDist for N fixes and T seconds
  APPROACHING_WAYPOINT --> OFF_ROUTE
  APPROACHING_STOP --> OFF_ROUTE
  OFF_ROUTE --> NAVIGATING: back on original route (re-acquired ahead)\nvias passed in between → completed (rejoined_ahead)
  OFF_ROUTE --> OFF_ROUTE: REROUTE_RESULT (follow detour)

  NAVIGATING --> ROUTE_COMPLETED: DESTINATION reached
  APPROACHING_STOP --> ROUTE_COMPLETED: DESTINATION reached (destination is treated as a stop)

  state "any active state" as ANY
  ANY --> PAUSED: PAUSE (pausedFrom := current)
  PAUSED --> ANY: RESUME → re-evaluate position, restore pausedFrom or better
  ANY --> IDLE: STOP_NAV (session ended, snapshot kept)
```

`WAYPOINT_REACHED` is a **transient** state: it's emitted (so the UI can flash a ✓ and voice can say "Passed Stelvio Pass — next: Bormio, 23 km") and resolved to `NAVIGATING`/`APPROACHING_*` in the same reducer step. The rider is never asked anything.

### Status vs. target matrix

| Active target type | Far | Within approach distance | At point |
|---|---|---|---|
| VIA | NAVIGATING | APPROACHING_WAYPOINT | WAYPOINT_REACHED → auto advance |
| STOP | NAVIGATING | APPROACHING_STOP (notify + show card) | STOP_REACHED → STOPPED (confirm) |
| DESTINATION | NAVIGATING | APPROACHING_STOP | ROUTE_COMPLETED |

## 6. Detection algorithms

### 6.1 Map matching (fix → route axis)

For each fix:
1. **Search window**: project the fix onto route segments whose `cumDist` lies in `[progressS − 300 m, progressS + max(2 km, speed × 60 s)]`. The window prevents snapping to a *different* pass of the same road (loops, out-and-back, hairpins stacked above each other).
2. Choose the projection minimizing `lateral + headingPenalty`, where `headingPenalty` grows when the fix heading disagrees with the segment bearing by > 60° (only applied when speed > 3 m/s, because heading is noise at low speed).
3. Output `s`, `lateralM`, `segIndex`, and `confidence ∈ [0,1]` from accuracy, lateral distance and heading agreement.
4. `progressS = max(progressS, s)` only if `confidence ≥ 0.6` **and** `lateralM ≤ onRouteDist`. (Monotonic.)

If no candidate in the window is within `offRouteDist`, a **global re-acquisition** search over the whole remaining route (`s ≥ progressS − 300 m`) runs — used for rejoining after a detour and for catch-up after a gap.

### 6.2 Via point passed (automatic, no confirmation)

Let `A` = active VIA, `acc` = fix accuracy, `gate = clamp(acc, 10, 50)`.

The via is **passed** when **any** of these holds for **2 consecutive qualifying fixes** (or 1 fix if speed × fixInterval would make 2 fixes span > 150 m):

| Rule | Condition | Handles |
|---|---|---|
| **R1 Crossed along route** (primary) | `s ≥ A.offsetM + gate` and `lateralM ≤ onRouteDist` and `confidence ≥ 0.6` | Normal riding past the point on the planned road |
| **R2 Closest approach** | rider entered `r = max(35 m, 1.5·acc)` around `A.point`, and distance to `A` has increased for 2 fixes since the minimum, and travel direction is away from `A` (bearing to A vs heading > 90°) | Waypoint placed slightly off the road (village center, viewpoint marker), roundabouts |
| **R3 Rejoined ahead** | while OFF_ROUTE or after a gap, the rider is re-acquired on the original route at `s > A.offsetM + 100 m` with high confidence | Rider took a shortcut/detour or the app was backgrounded |

**Qualifying fix**: `acc ≤ 50 m` (configurable `maxAccuracyForCompletion`) and not flagged by FixFilter. Bad fixes reset nothing and complete nothing — they just wait.

On pass: `wpStatus[A] = completed (completion = passed | proximity | rejoined_ahead)`, `activeIndex` moves to the first non-completed waypoint **with offset > progressS** (several vias can complete in one step if they're close together or were jumped over). Effects: `announce`, `persist`, `sync`. No routing call.

### 6.3 Stop arrival & departure

- **Approach**: when `distToStop ≤ stop_approach_notice_m` (default 1 km) → APPROACHING_STOP, show stop card (name, category, notes, planned duration), voice: "Lunch stop, Trattoria Da Mario, in 1 kilometer, on the right".
- **Arrival detected** (→ STOP_REACHED) when within `arrivalRadius = max(60 m, 1.5·acc)` of the stop **or** `s ≥ stop.offsetM − 30 m`. Big "I've arrived" button + "Skip stop" (small, secondary, requires long-press).
- **STOPPED** on tap, or automatically after dwelling (speed < 2 m/s for 20 s within radius — the rider parked). Stop timer starts; ETA for the rest of the trip uses actual elapsed stop time.
- **Departure**: big "Continue ride" button. If `auto_depart_stops` is on: leaving `3 × arrivalRadius` at > 5 m/s for 15 s completes the stop automatically (voice confirms). Default off, as per spec ("ask the rider").
- **Overshoot protection**: if the rider passes the stop without arrival (R1 condition with `s ≥ stop.offsetM + 200 m`), the stop stays **active** and the engine enters STOP_REACHED with an *overshoot* flag → "You passed *Trattoria Da Mario*. [Turn back] [Skip stop]". Turn back = reroute to the stop. **Vias are never treated this way; stops always are.**

### 6.4 Off-route

- **Enter OFF_ROUTE** when `lateralM > offRouteDist` where `offRouteDist = max(40 m, 2·acc)`, for ≥ 3 qualifying fixes **and** ≥ 8 s (hysteresis avoids flapping on GPS jitter, tunnels, parallel roads).
- **Exit** when re-acquired on the *original* route with `lateralM < onRouteDist (25 m + acc)` for 2 fixes. If re-acquired at `s` beyond some vias, those vias complete via R3. If beyond a stop → overshoot prompt (§6.3). Detour is discarded; original route unchanged.
- **Reroute strategy** (preference `off_route_strategy`):
  - `next_waypoint` (default): route from current position (with heading) to the **next relevant waypoint** = active target. Subsequent legs of the original route are kept.
  - `rejoin_route`: route to the best rejoin point on the original route between `progressS + 300 m` and the active target (candidates sampled every 500 m, cheapest by `router duration + remaining original duration` using one matrix call). Lets the rider keep riding the planned road.
  - `manual`: no automatic reroute; show bearing arrow + crow-flies distance to target and a "Reroute" button.
- **Request building**: `[current position (heading), activeTarget, …]` — completed/skipped waypoints are structurally excluded (invariant 2).
- **Rate limiting**: first reroute after OFF_ROUTE confirmed; then at most every 20 s, and only if the rider has also deviated from the *detour*; exponential backoff on failures; no calls while offline — fallback to bearing arrow + distance, using the stored geometry.
- The detour is drawn as a separate dashed layer; maneuvers come from the detour while on it.

### 6.5 Catch-up after a gap (app backgrounded / screen locked / reload)

On `APP_RESUMED(gapMs)` or the first fix after a long gap:
1. Run global re-acquisition.
2. If on route ahead: vias between old `progressS` and new `s` complete with `completion = catch_up`; any **stop** in that interval triggers the overshoot prompt instead (never silently skipped).
3. If off route: normal OFF_ROUTE handling towards the active target.
4. If GPS is poor: keep previous state, show "Waiting for GPS".

### 6.6 PAUSE / RESUME

- `PAUSE`: `pausedFrom := status`, status `PAUSED`. Fixes still arrive and update `position` (map shows the rider), but **no** detectors run and `progressS`/`activeIndex` don't change. Wake Lock released; stats stop counting moving time.
- `RESUME`: restore `pausedFrom`, then immediately run the detectors on the latest fix as a catch-up (§6.5) — e.g. if the rider pushed the bike past a via while paused, it completes now; if they are far away, OFF_ROUTE kicks in.
- `STOP_NAV`: status `IDLE`, session marked `completed`/`abandoned`, snapshot kept for history.

## 7. Configuration (defaults, all tunable & per-user overridable)

```ts
export const DEFAULT_NAV_CONFIG = {
  maxAccuracyForCompletion: 50,   // m
  viaCaptureRadiusMin: 35,        // m (R2)
  viaApproachDistance: 500,       // m
  stopApproachNotice: 1000,       // m
  stopArrivalRadiusMin: 60,       // m
  stopDwellSeconds: 20,
  autoDepartStops: false,
  onRouteDistBase: 25,            // m (+accuracy)
  offRouteDistMin: 40,            // m (vs 2×accuracy)
  offRouteMinFixes: 3,
  offRouteMinSeconds: 8,
  offRouteStrategy: 'next_waypoint',
  autoReroute: true,
  rerouteMinIntervalS: 20,
  matchWindowBackM: 300,
  persistThrottleMs: 5000,
} as const;
```

## 8. Persistence & recovery

- Effect `persist` writes the snapshot to IndexedDB on **every status/activeIndex change** immediately, and otherwise throttled to every 5 s.
- Effect `sync` enqueues `PUT /api/navigation/sessions/:id` with `{snapshot, client_seq}` in the outbox; server stores it if `client_seq` is newer.
- On opening `/navigate/[id]`: if an active snapshot exists locally → offer **Resume** (restores exact waypoint, progress and status; Scenario 4). Server copy is used only when the local one is missing (e.g. new device).
- Snapshot carries `schemaVersion`; migrations for snapshot format live next to the reducer.

## 9. Voice & alerts

Short, rider-oriented phrases, queued (never overlapping), skipped when stale:
- Maneuvers at ~800 m / 200 m / now (distances scaled by speed).
- "Passed {via}. Next: {name}, {distance}."
- "{Stop category} stop {name} in 1 kilometer." / "You have arrived at {name}."
- "Off route. Recalculating to {target}." / "Back on route."
- Vibration patterns (where supported) for: via passed (short), stop approaching (double), off-route (long).

## 10. Testing strategy (Phase 3 gate)

- **Unit**: geometry (projection, cumulative distance), matcher window behaviour on loops and switchbacks, each detector rule, every state transition in the table.
- **Simulated rides**: GPX fixtures replayed through the reducer with configurable noise (Gaussian position error, accuracy values, dropouts, 1–5 s intervals, timestamp jitter). Assertions per acceptance scenario:

| Scenario | Fixture | Assertions |
|---|---|---|
| 1 Via pass-through | `three-vias.gpx` (+ noisy variant, + "via 40 m off road" variant) | each via completes in order; `activeIndex` strictly increases; zero routing requests; target never equals a completed via |
| 2 Mandatory stop | `stop-restaurant.gpx`, `stop-overshoot.gpx` | APPROACHING_STOP → STOP_REACHED; stays active until CONFIRM_DEPARTURE; overshoot → prompt, never skipped |
| 3 Deviation | `two-vias-then-detour.gpx` | OFF_ROUTE after hysteresis; reroute request targets via #3 only; vias 1–2 remain completed; rejoin completes intermediate vias with `rejoined_ahead` |
| 4 Pause/resume | any track, PAUSE mid-leg, serialize → deserialize → RESUME | snapshot round-trips byte-identical; same activeIndex/progress/status |
| 5 Connectivity loss | detour with routing provider stubbed offline | no crash, bearing fallback, progress preserved; e2e: Playwright `context.setOffline(true)` during a simulated ride |
| Robustness | `loop-route.gpx`, `out-and-back.gpx`, `hairpins.gpx`, `tunnel-dropout.gpx`, `bad-accuracy.gpx` | no premature completion, no backward jumps, no false OFF_ROUTE |

- **Property tests** (fast-check): for random fix sequences, invariants 1–4 always hold.
- **Dev simulator UI**: `?sim=fixture-name&speed=4` in navigation mode replays a track through the real `GeoSource` interface, so the full UI can be tested at a desk before real-world rides.

## 11. Implementation notes (Phase 3, 2026-11-22)

- **Code:** `src/lib/nav-engine/` — `reducer.ts` (state machine + detectors), `geo.ts` (projection/matching),
  `snapshot.ts` (route freezing), `selectors.ts` (derived UI values). No React/DOM/clock; tests in
  `tests/unit/nav-engine.test.ts` with the simulator in `tests/support/nav-sim.ts`.
- **START** is completed the moment the ride starts; the first active target is waypoint 1. A rider who starts away from
  the route is simply OFF_ROUTE towards that target.
- **WAYPOINT_REACHED** is transient as designed: passing a via sets `state.flash = { kind: "via_passed" }` (UI feedback)
  and the status resolves to NAVIGATING / APPROACHING_* in the same step.
- **Riding past a stop counts as arrival** (STOP_REACHED with the prompt) when the rider is within ~200 m past it on the
  route; the *overshoot* variant ("You passed …") appears when progress jumps beyond it (sparse fixes, app in background).
- **Off-route detection is suspended at a stop** (STOP_REACHED/STOPPED): parking 80 m off the road must not trigger a reroute.
- **"Turn back"** after an overshoot reroutes to the stop and lets the matcher look behind again.
- **`rejoin_route`** targets the original route 2 km ahead (or the via, whichever is closer) instead of the matrix-based
  candidate search described in §6.4 — a simplification to revisit with real-world data.
- **Router "you have arrived" instructions at VIA legs are dropped** when the route is frozen (Valhalla `break_through`
  still emits them).
- **Session sync:** the device is authoritative; snapshots go to `PUT /api/navigation/sessions/:id` ordered by
  `client_seq` (stale writes ignored); the route geometry is not uploaded (referenced by id + version).
- **Simulator:** open `/navigate/<routeId>?sim=route|detour&speed=20` to ride at a desk. It holds at stops until you
  continue; at high speeds each update covers several simulated seconds (like sparse GPS).

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeftIcon,
  CoffeeIcon,
  LocateFixedIcon,
  NavigationIcon,
  PauseIcon,
  PlayIcon,
  SatelliteDishIcon,
  SquareIcon,
  Undo2Icon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import {
  activeWaypoint,
  crowFlies,
  distanceToActive,
  nextManeuver,
  nextStop,
  remainingDistance,
  remainingSeconds,
  type NavConfig,
  type NavState,
  type RouteSnapshot,
} from "@/lib/nav-engine";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import type { VoiceLanguage } from "@/lib/voice/languages";
import type { RoutingOptions } from "@/lib/routing/types";
import { STOP_CATEGORY_LABEL } from "@/lib/routing/waypoints";
import { cn } from "@/lib/utils";
import type { SimScenario } from "./geo-source";
import { HoldButton } from "./hold-button";
import type { LocalSession } from "./local-store";
import { ManeuverIcon } from "./maneuver-icon";
import { NavMap } from "./nav-map";
import { useNav } from "./store";

export type NavigationProps = {
  route: RouteSnapshot;
  units: Units;
  voice: boolean;
  voiceLanguage: VoiceLanguage;
  config: Partial<NavConfig>;
  routingOptions: RoutingOptions;
};

export function NavigationScreen({ route, units, voice, voiceLanguage, config, routingOptions }: NavigationProps) {
  const router = useRouter();
  const nav = useNav((s) => s.nav);
  const gpsError = useNav((s) => s.gpsError);
  const voiceOn = useNav((s) => s.voice);
  const simulated = useNav((s) => s.simulated);
  const wakeLockOk = useNav((s) => s.wakeLockOk);
  const { dispatch, setVoice } = useNav.getState();
  const [follow, setFollow] = useState(true);
  const [resumable, setResumable] = useState<LocalSession | null | undefined>(undefined);
  const [sim, setSim] = useState<{ scenario: SimScenario; multiplier: number } | null>(null);

  // Desk testing: /navigate/<id>?sim=route|detour&speed=8
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const scenario = q.get("sim");
    queueMicrotask(() =>
      setSim(scenario === "route" || scenario === "detour" ? { scenario, multiplier: Math.min(200, Math.max(1, Number(q.get("speed")) || 6)) } : null),
    );
    void useNav.getState().prepare(route).then((r) => setResumable(r.resumable));
    return () => useNav.getState().teardown();
  }, [route]);

  const begin = (resume: LocalSession | null) => {
    setFollow(true);
    useNav.getState().begin({ route, config, routingOptions, voice, voiceLanguage, units, resume, sim });
  };

  const exit = async () => {
    const { sessionId, nav: last } = useNav.getState();
    await useNav.getState().end();
    // A finished ride opens its summary (track, stops); otherwise back to the route.
    router.push(last?.status === "ROUTE_COMPLETED" && sessionId && navigator.onLine ? `/rides/${sessionId}` : `/routes/${route.routeId}`);
  };

  const started = !!nav && nav.status !== "IDLE";

  return (
    <div className="fixed inset-0 overflow-hidden bg-background text-foreground">
      <NavMap route={route} nav={nav} follow={follow && started} onUserPan={() => setFollow(false)} />

      {/* ── top: guidance ── */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-3 pt-safe">
        {started ? (
          <Guidance nav={nav!} units={units} />
        ) : (
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-background/95 p-3 shadow-xl">
            <Button asChild variant="ghost" size="icon-lg" aria-label="Back to route">
              <Link href={`/routes/${route.routeId}`}>
                <ArrowLeftIcon />
              </Link>
            </Button>
            <div className="min-w-0">
              <p className="truncate font-display text-2xl font-bold uppercase">{route.name}</p>
              <p className="text-sm text-muted-foreground">
                {formatDistance(route.totalM, units)} · {plural(route.waypoints.filter((w) => w.type === "STOP").length, "stop")} ·{" "}
                {plural(route.waypoints.filter((w) => w.type === "VIA").length, "via point")}
              </p>
            </div>
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {simulated && <Chip>Simulated ride{sim ? ` ×${sim.multiplier}` : ""}</Chip>}
          {started && !nav?.position && !gpsError && (
            <Chip>
              <SatelliteDishIcon className="size-4 animate-pulse" /> Waiting for GPS…
            </Chip>
          )}
          {gpsError && <Chip tone="warn">{gpsError}</Chip>}
          {started && wakeLockOk === false && <Chip tone="warn">Keep the screen on: this browser can&apos;t do it for you</Chip>}
        </div>
      </div>

      {/* ── bottom: prompts + stats + controls ── */}
      <div className="absolute inset-x-0 bottom-0 z-10 p-3 pb-safe">
        {!started && resumable !== undefined && (
          <StartPanel
            resumable={resumable}
            units={units}
            onStart={() => begin(null)}
            onResume={() => begin(resumable!)}
          />
        )}

        {started && (
          <>
            <Prompt nav={nav!} units={units} />
            {!follow && (
              <div className="mb-2 flex justify-end">
                <Button size="lg" variant="secondary" className="shadow-lg" onClick={() => setFollow(true)}>
                  <LocateFixedIcon /> Recenter
                </Button>
              </div>
            )}
            <div className="rounded-2xl bg-background/95 p-3 shadow-2xl ring-1 ring-border">
              <Stats nav={nav!} units={units} />
              <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-2">
                {nav!.status === "PAUSED" ? (
                  <Button size="xl" className="h-16 text-xl" onClick={() => dispatch((t) => ({ type: "RESUME", now: t }))}>
                    <PlayIcon className="size-6" /> Resume
                  </Button>
                ) : nav!.status === "ROUTE_COMPLETED" ? (
                  <Button size="xl" className="h-16 text-xl" onClick={exit}>
                    Done
                  </Button>
                ) : (
                  <Button size="xl" variant="secondary" className="h-16 text-xl" onClick={() => dispatch((t) => ({ type: "PAUSE", now: t }))}>
                    <PauseIcon className="size-6" /> Pause
                  </Button>
                )}
                <Button
                  size="icon-lg"
                  variant="secondary"
                  className="size-16"
                  aria-label={voiceOn ? "Mute voice" : "Unmute voice"}
                  aria-pressed={voiceOn}
                  onClick={() => setVoice(!voiceOn)}
                >
                  {voiceOn ? <Volume2Icon className="size-6" /> : <VolumeXIcon className="size-6" />}
                </Button>
                {nav!.status !== "ROUTE_COMPLETED" && (
                  <HoldButton
                    label="End ride"
                    onConfirm={exit}
                    className="flex size-16 items-center justify-center rounded-xl bg-destructive/15 text-destructive"
                  >
                    <SquareIcon className="size-6" />
                  </HoldButton>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ───────────────────────────── pieces ─────────────────────────────

function Chip({ children, tone }: { children: React.ReactNode; tone?: "warn" }) {
  return (
    <span
      className={cn(
        "pointer-events-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium shadow",
        tone === "warn" ? "bg-destructive text-white" : "bg-background/95 text-foreground",
      )}
    >
      {children}
    </span>
  );
}

function StartPanel({ resumable, units, onStart, onResume }: { resumable: LocalSession | null; units: Units; onStart: () => void; onResume: () => void }) {
  return (
    <div className="rounded-2xl bg-background/95 p-4 shadow-2xl ring-1 ring-border">
      {resumable ? (
        <>
          <p className="font-display text-xl font-bold uppercase">Ride in progress</p>
          <p className="text-sm text-muted-foreground">
            {formatDistance(resumable.state.progressS, units)} ridden · next:{" "}
            {resumable.state.route.waypoints[resumable.state.activeIndex]?.name || "next point"}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button size="xl" className="h-16 text-xl" onClick={onResume}>
              <PlayIcon className="size-6" /> Resume
            </Button>
            <Button size="xl" variant="secondary" className="h-16" onClick={onStart}>
              Start over
            </Button>
          </div>
        </>
      ) : (
        <Button size="xl" className="h-20 w-full text-2xl" onClick={onStart}>
          <PlayIcon className="size-7" /> Start ride
        </Button>
      )}
      <p className="mt-3 text-center text-xs text-muted-foreground">
        Mount your phone and keep the screen on. Via points tick off as you ride through; stops wait for you.
      </p>
    </div>
  );
}

/** Top banner: next maneuver, or off-route guidance, or the next target. */
function Guidance({ nav, units }: { nav: NavState; units: Units }) {
  const target = activeWaypoint(nav);
  const toTarget = distanceToActive(nav);

  if (nav.status === "OFF_ROUTE") {
    const crow = crowFlies(nav);
    const man = nextManeuver(nav);
    return (
      <div role="status" aria-live="assertive" className="pointer-events-auto rounded-2xl bg-destructive p-4 text-white shadow-2xl">
        <p className="text-sm font-semibold tracking-wider uppercase">Off route</p>
        {nav.offRoute.detour && man ? (
          <div className="mt-1 flex items-center gap-4">
            <ManeuverIcon type={man.maneuver.type} className="size-14 shrink-0" strokeWidth={2.5} />
            <div className="min-w-0">
              <p className="font-display text-4xl font-bold">{formatDistance(man.distanceM, units)}</p>
              <p className="line-clamp-2 text-lg leading-tight">{man.maneuver.instruction}</p>
            </div>
          </div>
        ) : nav.offRoute.fallback && crow ? (
          <div className="mt-1 flex items-center gap-4">
            <NavigationIcon className="size-14 shrink-0" style={{ transform: `rotate(${crow.bearing - (nav.position?.heading ?? 0)}deg)` }} />
            <div>
              <p className="font-display text-4xl font-bold">{formatDistance(crow.distanceM, units)}</p>
              <p className="text-lg leading-tight">to {target?.name || "next point"} (straight line, no connection)</p>
            </div>
          </div>
        ) : (
          <p className="mt-1 text-lg">Finding a way to {target?.name || "your next point"}…</p>
        )}
      </div>
    );
  }

  const man = nextManeuver(nav);
  const showManeuver = man && toTarget != null && man.distanceM < toTarget;
  return (
    <div className="pointer-events-auto rounded-2xl bg-background/95 shadow-2xl ring-1 ring-border">
      {showManeuver ? (
        <div className="flex items-center gap-4 p-4" aria-live="polite">
          <ManeuverIcon type={man!.maneuver.type} className="size-14 shrink-0 text-primary-ink" strokeWidth={2.5} />
          <div className="min-w-0">
            <p className="font-display text-5xl leading-none font-bold">{formatDistance(man!.distanceM, units)}</p>
            <p className="mt-1 line-clamp-2 text-lg leading-tight">{man!.maneuver.streetNames?.[0] ?? man!.maneuver.instruction}</p>
          </div>
        </div>
      ) : null}
      {target && (
        <div className={cn("flex items-center gap-3 px-4 py-3", showManeuver && "border-t")}>
          <WaypointGlyph type={target.type} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-lg font-semibold">
            {target.name || (target.type === "STOP" ? "Stop" : target.type === "DESTINATION" ? "Destination" : "Via point")}
          </span>
          <span className="font-display text-2xl font-bold">{toTarget != null ? formatDistance(toTarget, units) : ""}</span>
        </div>
      )}
    </div>
  );
}

/** Contextual prompts: stop approach/arrival/stopped, overshoot, completion. */
function Prompt({ nav, units }: { nav: NavState; units: Units }) {
  const dispatch = useNav((s) => s.dispatch);
  const w = activeWaypoint(nav);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (nav.status !== "STOPPED" || !nav.stop.confirmedAt) return;
    const since = nav.stop.confirmedAt;
    const id = setInterval(() => setElapsed(Math.max(0, (nav.position?.fix.timestamp ?? since) - since) / 1000), 1000);
    return () => clearInterval(id);
  }, [nav.status, nav.stop.confirmedAt, nav.position?.fix.timestamp]);

  const card = "mb-2 rounded-2xl p-4 shadow-2xl";

  if (nav.status === "ROUTE_COMPLETED") {
    return (
      <div className={cn(card, "bg-primary text-primary-foreground")} role="status">
        <p className="font-display text-3xl font-bold uppercase">Ride complete</p>
        <p className="mt-1">
          {formatDistance(nav.stats.distanceM, units)} ridden · {formatDuration(nav.stats.movingS)} moving
        </p>
      </div>
    );
  }
  if (!w) return null;

  const title = w.name || "your stop";
  const category = w.category ? STOP_CATEGORY_LABEL[w.category] : "Stop";

  if (nav.status === "STOP_REACHED" && nav.stop.overshoot) {
    return (
      <div className={cn(card, "bg-stop text-stop-foreground")} role="alertdialog" aria-label="Stop passed">
        <p className="font-display text-2xl font-bold uppercase">You passed {title}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button size="xl" className="h-16 bg-stop-foreground text-stop hover:bg-stop-foreground/90" onClick={() => dispatch((t) => ({ type: "TURN_BACK_TO_STOP", now: t }))}>
            <Undo2Icon /> Turn back
          </Button>
          <HoldButton label="Skip stop" onConfirm={() => dispatch((t) => ({ type: "SKIP_STOP", now: t }))} className="h-16 rounded-xl border-2 border-current text-lg font-semibold">
            Hold to skip
          </HoldButton>
        </div>
      </div>
    );
  }
  if (nav.status === "STOP_REACHED") {
    const isDest = w.type === "DESTINATION";
    return (
      <div className={cn(card, "bg-stop text-stop-foreground")} role="alertdialog" aria-label="Arrived at stop">
        <p className="text-sm font-semibold tracking-wider uppercase">{isDest ? "Destination" : category}</p>
        <p className="font-display text-3xl font-bold uppercase">{title}</p>
        {w.notes && <p className="mt-1 line-clamp-2">{w.notes}</p>}
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <Button size="xl" className="h-16 bg-stop-foreground text-xl text-stop hover:bg-stop-foreground/90" onClick={() => dispatch((t) => ({ type: "CONFIRM_ARRIVAL", now: t }))}>
            <CoffeeIcon /> I&apos;ve arrived
          </Button>
          <HoldButton label="Skip stop" onConfirm={() => dispatch((t) => ({ type: "SKIP_STOP", now: t }))} className="h-16 rounded-xl border-2 border-current px-4 font-semibold">
            Skip
          </HoldButton>
        </div>
      </div>
    );
  }
  if (nav.status === "STOPPED") {
    const planned = w.stopDurationS ?? 0;
    return (
      <div className={cn(card, "bg-background/95 ring-2 ring-stop")} role="status">
        <p className="text-sm font-semibold tracking-wider text-stop uppercase">At {category.toLowerCase()} stop</p>
        <p className="font-display text-3xl font-bold uppercase">{title}</p>
        <p className="mt-1 text-muted-foreground">
          {formatDuration(elapsed)} here{planned ? ` · planned ${formatDuration(planned)}` : ""}
        </p>
        <Button size="xl" className="mt-3 h-16 w-full text-xl" onClick={() => dispatch((t) => ({ type: "CONFIRM_DEPARTURE", now: t }))}>
          <PlayIcon className="size-6" /> Continue ride
        </Button>
      </div>
    );
  }
  if (nav.status === "APPROACHING_STOP") {
    const ns = nextStop(nav);
    return (
      <div className={cn(card, "flex items-center gap-3 bg-background/95 ring-2 ring-stop")} role="status" aria-live="polite">
        <WaypointGlyph type="STOP" className="size-8" />
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wider text-stop uppercase">{category} stop ahead</p>
          <p className="truncate text-xl font-bold">{title}</p>
        </div>
        <span className="ml-auto font-display text-3xl font-bold">{ns ? formatDistance(ns.distanceM, units) : ""}</span>
      </div>
    );
  }
  return null;
}

function Stats({ nav, units }: { nav: NavState; units: Units }) {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  const eta = new Date(clock + remainingSeconds(nav) * 1000);
  const speed = nav.position?.speed;
  const kmh = speed != null ? Math.round(units === "imperial" ? speed * 2.23694 : speed * 3.6) : null;
  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      <Stat label="Remaining" value={formatDistance(remainingDistance(nav), units)} />
      <Stat label="Arrive" value={eta.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} />
      <Stat label={units === "imperial" ? "mph" : "km/h"} value={kmh != null ? String(kmh) : "–"} />
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dd className="font-display text-3xl leading-none font-bold">{value}</dd>
      <dt className="mt-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">{label}</dt>
    </div>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

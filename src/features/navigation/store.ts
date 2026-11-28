"use client";

import { create } from "zustand";
import {
  nextManeuver,
  reduce,
  addFix,
  ackChunks,
  emptyTrack,
  pendingChunks,
  type TrackBuffer,
  type NavConfig,
  type NavEffect,
  type NavEvent,
  type NavState,
  type RouteSnapshot,
} from "@/lib/nav-engine";
import { cumulative } from "@/lib/nav-engine/geo";
import type { ComputedRoute, RoutingOptions } from "@/lib/routing/types";
import { deviceGeoSource, simulatedGeoSource, type GeoSource, type SimScenario } from "./geo-source";
import { deviceId, localSessions, type LocalSession } from "./local-store";
import { flushOutbox, sendOrQueue } from "@/lib/offline/outbox";
import type { Units } from "@/lib/format";
import type { VoiceLanguage } from "@/lib/voice/languages";
import { utterance } from "@/lib/voice/speech";
import { CHAIN_WITHIN_M, promptDistances, speaker, turnFor, type Speaker } from "@/lib/voice/phrases";

/**
 * Glue between the pure engine and the device: GPS in, effects out.
 * The engine decides; this module only executes (speech, storage, network, wake lock).
 */

type SyncState = "idle" | "pending" | "synced" | "offline";

type NavStore = {
  nav: NavState | null;
  sessionId: string | null;
  gpsError: string | null;
  voice: boolean;
  syncState: SyncState;
  wakeLockOk: boolean | null;
  simulated: boolean;

  /** Prepare for a route; returns a saved in-progress session if there is one. */
  prepare(route: RouteSnapshot): Promise<{ resumable: LocalSession | null }>;
  begin(opts: {
    route: RouteSnapshot;
    config: Partial<NavConfig>;
    routingOptions: RoutingOptions;
    voice: boolean;
    voiceLanguage: VoiceLanguage;
    units: Units;
    resume: LocalSession | null;
    sim: { scenario: SimScenario; multiplier: number } | null;
  }): void;
  dispatch(event: NavEvent | ((now: number) => NavEvent)): void;
  setVoice(on: boolean): void;
  end(): Promise<void>;
  teardown(): void;
};

let source: GeoSource | null = null;
let clientSeq = 0;
let routingOptions: RoutingOptions | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let wakeLock: WakeLockSentinel | null = null;
let wantWakeLock = false;
let lastHiddenAt: number | null = null;
const spokenManeuvers = new Set<string>();
let track: TrackBuffer = emptyTrack();
let talk: Speaker = speaker("en", "metric");
let voiceLang: VoiceLanguage = "en";

const now = () => source?.now() ?? Date.now();

export const useNav = create<NavStore>((set, get) => ({
  nav: null,
  sessionId: null,
  gpsError: null,
  voice: true,
  syncState: "idle",
  wakeLockOk: null,
  simulated: false,

  async prepare(route) {
    const saved = await localSessions.get(route.routeId);
    const ok =
      saved &&
      saved.state.route.version === route.version &&
      saved.state.status !== "ROUTE_COMPLETED" &&
      saved.state.status !== "IDLE";
    return { resumable: ok ? saved : null };
  },

  begin({ route, config, routingOptions: ro, voice, voiceLanguage, units, resume, sim }) {
    get().teardown();
    routingOptions = ro;
    talk = speaker(voiceLanguage, units);
    voiceLang = voiceLanguage;
    spokenManeuvers.clear();
    set({ voice, gpsError: null, simulated: !!sim });

    source = sim
      ? simulatedGeoSource(route, {
          ...sim,
          getState: () => get().nav,
          startS: resume?.state.progressS ?? 0,
        })
      : deviceGeoSource();

    if (resume) {
      // Restore exactly where we were (Scenario 4); the engine catches up on the next fix.
      clientSeq = resume.clientSeq;
      track = resume.track ?? emptyTrack();
      set({ nav: { ...resume.state, route }, sessionId: resume.sessionId });
      get().dispatch((t) => ({ type: "APP_RESUMED", now: t, gapMs: Number.MAX_SAFE_INTEGER }));
      if (resume.state.status !== "PAUSED") requestWakeLock(set);
    } else {
      clientSeq = 0;
      track = emptyTrack();
      set({ sessionId: crypto.randomUUID() });
      get().dispatch((t) => ({ type: "START", route, config, now: t }));
    }

    source.start(
      (fix) => {
        if (get().gpsError) set({ gpsError: null });
        get().dispatch({ type: "GPS_FIX", fix });
        const status = get().nav?.status;
        if (status && status !== "PAUSED" && status !== "STOPPED" && status !== "IDLE") track = addFix(track, fix);
      },
      (message) => set({ gpsError: message }),
    );
    tickTimer = setInterval(() => get().dispatch((t) => ({ type: "TICK", now: t })), 1000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
  },

  dispatch(eventOrFn) {
    const prev = get().nav;
    const event = typeof eventOrFn === "function" ? eventOrFn(now()) : eventOrFn;
    if (!prev && event.type !== "START") return;
    const { state, effects } = reduce(prev, event);
    set({ nav: state });
    for (const e of effects) runEffect(e, get, set);
    if (event.type === "GPS_FIX") speakManeuvers(state, get().voice);
  },

  setVoice(on) {
    set({ voice: on });
    if (!on && "speechSynthesis" in window) window.speechSynthesis.cancel();
  },

  async end() {
    const nav = get().nav;
    if (nav && nav.status !== "IDLE") get().dispatch((t) => ({ type: "STOP_NAV", now: t }));
    await flushSync(get, set, nav?.status === "ROUTE_COMPLETED" ? "completed" : "abandoned");
    if (nav) await localSessions.remove(nav.route.routeId);
    get().teardown();
    set({ nav: null, sessionId: null });
  },

  teardown() {
    source?.stop();
    source = null;
    if (tickTimer) clearInterval(tickTimer);
    if (persistTimer) clearTimeout(persistTimer);
    if (syncTimer) clearTimeout(syncTimer);
    tickTimer = persistTimer = syncTimer = null;
    releaseWakeLock();
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", onOnline);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    }
  },
}));

// ───────────────────────────── effects ─────────────────────────────

type Get = () => NavStore;
type Set = (p: Partial<NavStore>) => void;

function runEffect(e: NavEffect, get: Get, set: Set) {
  switch (e.type) {
    case "persist":
      if (e.immediate) void persist(get);
      else {
        persistTimer ??= setTimeout(() => {
          persistTimer = null;
          void persist(get);
        }, 5000);
      }
      break;
    case "sync":
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => void flushSync(get, set), 1500);
      break;
    case "announce":
      speak(talk.phrase(e.say), get().voice);
      break;
    case "vibrate":
      try {
        navigator.vibrate?.(e.pattern);
      } catch {}
      break;
    case "wakeLock":
      if (e.on) requestWakeLock(set);
      else releaseWakeLock();
      break;
    case "reroute":
      void reroute(e, get);
      break;
  }
}

async function persist(get: Get) {
  const { nav, sessionId } = get();
  if (!nav || !sessionId) return;
  clientSeq += 1;
  await localSessions.put({ routeId: nav.route.routeId, sessionId, state: nav, clientSeq, updatedAt: Date.now(), pendingSync: true, track });
}

/** Push the latest snapshot to the server. Only the newest matters; retried when back online. */
async function flushSync(get: Get, set: Set, forceStatus?: "completed" | "abandoned") {
  const { nav, sessionId } = get();
  if (!nav || !sessionId) return;
  clientSeq += 1;
  const { route, ...rest } = nav;
  const sentChunks = pendingChunks(track).slice(0, 100);
  const body = {
    routeId: route.routeId,
    routeVersion: route.version,
    deviceId: deviceId(),
    clientSeq,
    status: forceStatus ?? (nav.status === "ROUTE_COMPLETED" ? "completed" : nav.status === "IDLE" ? "abandoned" : nav.status === "PAUSED" ? "paused" : "active"),
    engineState: nav.status,
    currentWaypointId: route.waypoints[nav.activeIndex]?.id ?? null,
    progressM: nav.progressS,
    lastPosition: nav.position
      ? { lng: nav.position.fix.lng, lat: nav.position.fix.lat, accuracy: nav.position.fix.accuracy, timestamp: nav.position.fix.timestamp }
      : null,
    startedAt: nav.stats.startedAt,
    pausedAt: nav.status === "PAUSED" ? nav.stats.lastAt : null,
    completedAt: nav.status === "ROUTE_COMPLETED" ? (nav.position?.fix.timestamp ?? Date.now()) : null,
    progress: route.waypoints.map((w, i) => ({
      waypointId: w.id,
      status: nav.wp[i]!.status,
      completion: nav.wp[i]!.completion ?? null,
      reachedAt: nav.wp[i]!.reachedAt ?? null,
      completedAt: nav.wp[i]!.completedAt ?? null,
    })),
    snapshot: { ...rest, route: { routeId: route.routeId, version: route.version } },
    track: sentChunks,
  };
  set({ syncState: "pending" });
  // No connection → the outbox keeps only the newest snapshot and sends it when signal returns
  // (Background Sync where supported, otherwise on "online"/focus).
  const { queued, response } = await sendOrQueue({
    key: `nav:${sessionId}`,
    label: `Ride on ${route.name}`,
    url: `/api/navigation/sessions/${sessionId}`,
    method: "PUT",
    body: JSON.stringify(body),
  });
  if (queued || !response?.ok) {
    set({ syncState: "offline" });
    return;
  }
  set({ syncState: "synced" });
  track = ackChunks(track, sentChunks);
  const rec = await localSessions.get(route.routeId);
  if (rec) await localSessions.put({ ...rec, pendingSync: false, track });
}

async function reroute(e: Extract<NavEffect, { type: "reroute" }>, get: Get) {
  const dispatch = get().dispatch;
  if (!navigator.onLine) {
    dispatch((t) => ({ type: "REROUTE_FAILED", reason: "offline", now: t }));
    return;
  }
  try {
    const res = await fetch("/api/routing/reroute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ from: e.from, to: e.to, options: routingOptions }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const { route } = (await res.json()) as { route: ComputedRoute };
    const leg = route.legs[0]!;
    const legCum = cumulative(leg.geometry);
    dispatch((t) => ({
      type: "REROUTE_RESULT",
      now: t,
      detour: {
        line: route.geometry,
        targetIndex: e.targetIndex,
        rejoinS: e.rejoinS,
        distanceM: route.distanceM,
        durationS: route.durationS,
        maneuvers: leg.maneuvers
          .filter((m) => ![1, 2, 3].includes(m.type) || m.beginShapeIndex > 0)
          .map((m) => ({ ...m, legIndex: 0, atS: legCum[m.beginShapeIndex] ?? 0 })),
      },
    }));
  } catch {
    dispatch((t) => ({ type: "REROUTE_FAILED", reason: navigator.onLine ? "error" : "offline", now: t }));
  }
}

// ───────────────────────────── voice ─────────────────────────────

function speak(text: string, enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  // Stale prompts are worse than none: keep at most one queued behind the current one.
  if (synth.pending) synth.cancel();
  synth.speak(utterance(text, voiceLang));
}

/**
 * Each turn is spoken twice at most: early (~30 s ahead) and just before it (~7 s ahead), scaled by
 * speed. A turn that follows within 150 m is chained onto the final prompt. Arrivals and departures
 * are not turns here: the engine announces waypoints itself (a VIA is never "your destination").
 */
function speakManeuvers(nav: NavState, enabled: boolean) {
  if (!enabled || nav.status === "PAUSED" || nav.status === "STOPPED" || nav.status === "STOP_REACHED") return;
  const next = nextManeuver(nav);
  if (!next) return;
  const { maneuver: m, distanceM } = next;
  const at = promptDistances(nav.position?.speed);
  const list = nav.status === "OFF_ROUTE" && nav.offRoute.detour ? nav.offRoute.detour.maneuvers : nav.route.maneuvers;
  const id = `${nav.offRoute.detour?.createdAt ?? "main"}:${Math.round(m.atS)}`;
  if (distanceM <= at.near && !spokenManeuvers.has(`${id}:near`)) {
    spokenManeuvers.add(`${id}:near`);
    spokenManeuvers.add(`${id}:far`);
    const after = list.find((x) => x.atS > m.atS + 1);
    const chained = after && after.atS - m.atS <= CHAIN_WITHIN_M && turnFor(after.type) ? after : undefined;
    // The chained turn was just announced; don't announce it again on its own early prompt.
    if (chained) spokenManeuvers.add(`${nav.offRoute.detour?.createdAt ?? "main"}:${Math.round(chained.atS)}:far`);
    const say = talk.maneuver(m, undefined, chained);
    if (say) speak(say, true);
  } else if (distanceM <= at.early && distanceM > at.near * 2 && !spokenManeuvers.has(`${id}:far`)) {
    spokenManeuvers.add(`${id}:far`);
    const say = talk.maneuver(m, distanceM);
    if (say) speak(say, true);
  }
}

// ───────────────────────────── platform ─────────────────────────────

async function requestWakeLock(set?: Set) {
  wantWakeLock = true;
  try {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
      set?.({ wakeLockOk: "wakeLock" in navigator });
      return;
    }
    wakeLock = await navigator.wakeLock.request("screen");
    useNav.setState({ wakeLockOk: true });
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    useNav.setState({ wakeLockOk: false });
  }
}

function releaseWakeLock() {
  wantWakeLock = false;
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
}

/** Background → foreground: re-acquire the wake lock and let the engine catch up on the gap. */
function onVisibility() {
  if (document.visibilityState === "hidden") {
    lastHiddenAt = Date.now();
    void persist(useNav.getState);
    return;
  }
  if (wantWakeLock && !wakeLock) void requestWakeLock();
  if (lastHiddenAt) {
    const gap = Date.now() - lastHiddenAt;
    lastHiddenAt = null;
    useNav.getState().dispatch((t) => ({ type: "APP_RESUMED", now: t, gapMs: gap }));
  }
}

function onOnline() {
  void flushOutbox().then(() => flushSync(useNav.getState, useNav.setState));
}

"use client";

import { create } from "zustand";
import {
  bestInsertIndex,
  DEFAULT_STOP_DURATION_S,
  newWaypointId,
  normalizeTypes,
  type DraftWaypoint,
} from "@/lib/routing/waypoints";
import { DEFAULT_ROUTING_OPTIONS, type ComputedRoute, type ElevationProfile, type RoutingOptions } from "@/lib/routing/types";
import type { Visibility } from "@/lib/validation/profile";

export type AddMode = "auto" | "via" | "stop" | "start" | "destination";

type ComputeStatus = "idle" | "computing" | "ready" | "error";

export type BuilderState = {
  routeId: string | null;
  version: number | null;
  name: string;
  description: string;
  visibility: Visibility;
  options: RoutingOptions;
  waypoints: DraftWaypoint[];
  selectedId: string | null;

  /** Routing result for `computedKey`; stale when it differs from routingKey(state). */
  routes: ComputedRoute[];
  selectedRoute: number;
  elevation: ElevationProfile | null;
  computedKey: string | null;
  status: ComputeStatus;
  error: string | null;

  dirty: boolean;
  history: DraftWaypoint[][];
  /** Bumped by retry() to re-run routing for the same waypoints after a failure. */
  retryNonce: number;

  init(doc: Partial<Pick<BuilderState, "routeId" | "version" | "name" | "description" | "visibility" | "options" | "waypoints">>): void;
  setMeta(patch: Partial<Pick<BuilderState, "name" | "description" | "visibility">>): void;
  setOptions(patch: Partial<RoutingOptions>): void;
  addPoint(p: { lng: number; lat: number; name?: string }, mode?: AddMode): string;
  movePoint(id: string, lng: number, lat: number): void;
  removePoint(id: string): void;
  reorder(from: number, to: number): void;
  setKind(id: string, kind: "VIA" | "STOP"): void;
  updatePoint(id: string, patch: Partial<Omit<DraftWaypoint, "id" | "type" | "lng" | "lat">>): void;
  reverse(): void;
  undo(): void;
  select(id: string | null): void;
  selectRoute(i: number): void;
  setComputing(): void;
  setComputed(key: string, routes: ComputedRoute[], elevation: ElevationProfile | null): void;
  setError(message: string): void;
  retry(): void;
  markSaved(routeId: string, version: number): void;
};

/** Only what affects routing. Names/notes don't trigger recalculation. */
export function routingKey(s: Pick<BuilderState, "waypoints" | "options">) {
  return JSON.stringify([
    s.waypoints.map((w) => [w.lng.toFixed(6), w.lat.toFixed(6), w.type === "VIA" ? "v" : "b"]),
    s.options,
  ]);
}

const HISTORY = 50;

export const useBuilder = create<BuilderState>((set, get) => {
  /** Apply a waypoint mutation with undo history and type normalisation. */
  const mutate = (fn: (wps: DraftWaypoint[]) => DraftWaypoint[]) => {
    const prev = get().waypoints;
    const next = normalizeTypes(fn([...prev]));
    set({ waypoints: next, history: [...get().history, prev].slice(-HISTORY), dirty: true });
  };

  return {
    routeId: null,
    version: null,
    name: "",
    description: "",
    visibility: "private",
    options: DEFAULT_ROUTING_OPTIONS,
    waypoints: [],
    selectedId: null,
    routes: [],
    selectedRoute: 0,
    elevation: null,
    computedKey: null,
    status: "idle",
    error: null,
    dirty: false,
    history: [],
    retryNonce: 0,

    init(doc) {
      set({
        routeId: doc.routeId ?? null,
        version: doc.version ?? null,
        name: doc.name ?? "",
        description: doc.description ?? "",
        visibility: doc.visibility ?? "private",
        options: doc.options ?? DEFAULT_ROUTING_OPTIONS,
        waypoints: normalizeTypes(doc.waypoints ?? []),
        selectedId: null,
        routes: [],
        selectedRoute: 0,
        elevation: null,
        computedKey: null,
        status: "idle",
        error: null,
        dirty: false,
        history: [],
      });
    },

    setMeta(patch) {
      set({ ...patch, dirty: true });
    },

    setOptions(patch) {
      set({ options: { ...get().options, ...patch }, dirty: true });
    },

    addPoint(p, mode = "auto") {
      const id = newWaypointId();
      const wp: DraftWaypoint = { id, type: "VIA", lng: p.lng, lat: p.lat, name: p.name ?? "" };
      mutate((wps) => {
        if (mode === "start") return [{ ...wp, type: "START" }, ...wps];
        if (mode === "destination" || (mode === "auto" && wps.length < 2)) return [...wps, { ...wp, type: "DESTINATION" }];
        if (wps.length < 2) return [...wps, wp];
        const at = bestInsertIndex(wps, [p.lng, p.lat]);
        const point: DraftWaypoint =
          mode === "stop" ? { ...wp, type: "STOP", category: "other", stopDurationS: DEFAULT_STOP_DURATION_S.other } : wp;
        wps.splice(at, 0, point);
        return wps;
      });
      return id;
    },

    movePoint(id, lng, lat) {
      mutate((wps) => wps.map((w) => (w.id === id ? { ...w, lng, lat } : w)));
    },

    removePoint(id) {
      mutate((wps) => wps.filter((w) => w.id !== id));
      if (get().selectedId === id) set({ selectedId: null });
    },

    reorder(from, to) {
      if (from === to) return;
      mutate((wps) => {
        const [item] = wps.splice(from, 1);
        wps.splice(to, 0, item!);
        return wps;
      });
    },

    setKind(id, kind) {
      mutate((wps) =>
        wps.map((w) => {
          if (w.id !== id || (w.type !== "VIA" && w.type !== "STOP")) return w;
          return kind === "STOP"
            ? { ...w, type: "STOP", category: w.category ?? "other", stopDurationS: w.stopDurationS ?? DEFAULT_STOP_DURATION_S[w.category ?? "other"] }
            : { ...w, type: "VIA" };
        }),
      );
    },

    updatePoint(id, patch) {
      set({ waypoints: get().waypoints.map((w) => (w.id === id ? { ...w, ...patch } : w)), dirty: true });
    },

    reverse() {
      mutate((wps) => wps.reverse());
    },

    undo() {
      const h = get().history;
      if (!h.length) return;
      set({ waypoints: h[h.length - 1]!, history: h.slice(0, -1), dirty: true });
    },

    select(id) {
      set({ selectedId: id });
    },

    selectRoute(i) {
      // Choosing an alternative makes it the main route (only offered for plain A→B).
      const routes = get().routes;
      if (!routes[i]) return;
      const reordered = [routes[i]!, ...routes.filter((_, j) => j !== i)];
      set({ routes: reordered, selectedRoute: 0, elevation: i === 0 ? get().elevation : null, dirty: true });
    },

    setComputing() {
      set({ status: "computing", error: null });
    },

    setComputed(key, routes, elevation) {
      set({ routes, elevation, computedKey: key, selectedRoute: 0, status: "ready", error: null });
    },

    setError(message) {
      set({ status: "error", error: message, routes: [], elevation: null, computedKey: null });
    },

    retry() {
      set({ retryNonce: get().retryNonce + 1 });
    },

    markSaved(routeId, version) {
      set({ routeId, version, dirty: false });
    },
  };
});

/** True when the displayed route matches the current waypoints/options. */
export function useRouteIsFresh() {
  return useBuilder((s) => s.computedKey !== null && s.computedKey === routingKey(s));
}

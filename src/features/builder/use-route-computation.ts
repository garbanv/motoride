"use client";

import { useEffect, useRef } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { ComputedRoute, ElevationProfile } from "@/lib/routing/types";
import { routingKey, useBuilder } from "./store";

type Result = { routes: ComputedRoute[]; elevation: ElevationProfile | null };

/**
 * Recalculates the route when waypoints/options change: debounced, abortable, cached by key
 * (undo or toggling back never re-hits the router). Name/notes edits never trigger it.
 */
export function useRouteComputation(debounceMs = 450) {
  const key = useBuilder((s) => routingKey(s));
  const retryNonce = useBuilder((s) => s.retryNonce);
  const cache = useRef(new Map<string, Result>());

  useEffect(() => {
    const { waypoints, options, computedKey, setComputing, setComputed, setError } = useBuilder.getState();
    if (waypoints.length < 2) {
      useBuilder.setState({ routes: [], elevation: null, computedKey: null, status: "idle", error: null });
      return;
    }
    if (computedKey === key) return;
    const cached = cache.current.get(key);
    if (cached) {
      setComputed(key, cached.routes, cached.elevation);
      return;
    }

    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setComputing();
      try {
        const res = await api<Result>("/api/routing/compute", {
          method: "POST",
          signal: ctrl.signal,
          body: {
            waypoints: waypoints.map(({ lng, lat, type }) => ({ lng, lat, type })),
            options,
            alternatives: waypoints.length === 2 ? 2 : 0,
            withElevation: true,
          },
        });
        cache.current.set(key, res);
        if (cache.current.size > 30) cache.current.delete(cache.current.keys().next().value!);
        if (routingKey(useBuilder.getState()) === key) setComputed(key, res.routes, res.elevation);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof ApiError ? err.message : "Couldn't calculate the route");
      }
    }, debounceMs);

    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, retryNonce, debounceMs]);
}

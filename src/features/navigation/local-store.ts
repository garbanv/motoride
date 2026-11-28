"use client";

import type { NavState, TrackBuffer } from "@/lib/nav-engine";

import { table } from "@/lib/offline/db";

/** In-progress rides (the local source of truth during a ride), one record per route. */
export type LocalSession = {
  routeId: string;
  sessionId: string;
  state: NavState;
  clientSeq: number;
  updatedAt: number;
  /** A snapshot the server hasn't acknowledged yet (sent when back online). */
  pendingSync: boolean;
  /** Recorded GPS track not yet accepted by the server (older records have none). */
  track?: TrackBuffer;
};

const sessions = table<LocalSession>("navSessions");

export const localSessions = {
  get: sessions.get,
  all: sessions.all,
  put: (rec: LocalSession) => sessions.put(rec).catch(() => undefined),
  remove: (routeId: string) => sessions.remove(routeId).catch(() => undefined),
};

export function deviceId(): string {
  try {
    let id = localStorage.getItem("mr-device-id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("mr-device-id", id);
    }
    return id;
  } catch {
    return "unknown-device";
  }
}

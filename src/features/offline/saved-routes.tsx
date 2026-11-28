"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CloudOffIcon, HardDriveIcon, NavigationIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RouteSketch } from "@/components/routes/route-sketch";
import { formatDistance, formatDuration } from "@/lib/format";
import { localSessions } from "@/features/navigation/local-store";
import { formatBytes, offlineRoutes, removeDownload, storageEstimate, type OfflineRoute } from "./downloads";
import { OutboxPanel } from "./outbox-panel";

/** Routes saved on this device. Works with no network (static page + IndexedDB). */
export function SavedRoutes() {
  const [routes, setRoutes] = useState<OfflineRoute[] | null>(null);
  const [inProgress, setInProgress] = useState<Set<string>>(new Set());
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [online, setOnline] = useState(true);

  const refresh = async () => {
    const [r, sessions, est] = await Promise.all([offlineRoutes.all(), localSessions.all(), storageEstimate()]);
    setRoutes(r.sort((a, b) => b.savedAt - a.savedAt));
    setInProgress(new Set(sessions.filter((s) => s.state.status !== "IDLE" && s.state.status !== "ROUTE_COMPLETED").map((s) => s.routeId)));
    setEstimate(est);
  };

  useEffect(() => {
    queueMicrotask(() => setOnline(navigator.onLine));
    queueMicrotask(() => void refresh());
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  return (
    <div className="grid gap-5">
      {!online && (
        <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <CloudOffIcon className="size-5 text-primary-ink" /> You&apos;re offline. Saved routes still work, including their maps.
        </p>
      )}
      <OutboxPanel />
      {routes === null ? null : routes.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-6 text-muted-foreground">
          No routes saved on this device yet. Open a route and choose <strong className="text-foreground">Save offline</strong> before you lose signal.
        </div>
      ) : (
        <ul className="grid gap-3">
          {routes.map((r) => (
            <li key={r.routeId} className="flex gap-3 rounded-xl border bg-card p-3">
              <RouteSketch coords={r.snapshot.line.filter((_, i, a) => i % Math.ceil(a.length / 200) === 0)} className="h-20 w-24 shrink-0" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-display text-xl font-semibold">{r.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {formatDistance(r.distanceM, r.settings.units)} · {formatDuration(r.durationS)} · {formatBytes(r.bytes)}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link href={`/ride?route=${r.routeId}`}>
                      <NavigationIcon /> {inProgress.has(r.routeId) ? "Resume ride" : "Ride"}
                    </Link>
                  </Button>
                  {online && (
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/routes/${r.routeId}`}>Details</Link>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${r.name} from this device`}
                    onClick={async () => {
                      await removeDownload(r.routeId);
                      await refresh();
                    }}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {estimate && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <HardDriveIcon className="size-4" /> MotoRide uses {formatBytes(estimate.usage)} of {formatBytes(estimate.quota)} available to it on this device.
        </p>
      )}
    </div>
  );
}

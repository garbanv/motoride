"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowUpDownIcon,
  ChevronUpIcon,
  ClockIcon,
  CoffeeIcon,
  Loader2Icon,
  RouteIcon,
  SettingsIcon,
  Undo2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MapView } from "@/components/map/map-view";
import { FitBounds, RouteLayers } from "@/components/map/route-layers";
import { WaypointMarkers } from "@/components/map/waypoint-markers";
import { ElevationChart } from "@/components/routes/elevation-chart";
import { api, ApiError } from "@/lib/api/client";
import { outbox } from "@/lib/offline/outbox";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import { pointAtDistance } from "@/lib/geo/measure";
import type { GpxImport } from "@/lib/gpx/parse";
import type { ComputedRoute, ElevationProfile, LngLat, RoutingOptions } from "@/lib/routing/types";
import type { DraftWaypoint } from "@/lib/routing/waypoints";
import type { Visibility } from "@/lib/validation/profile";
import { cn } from "@/lib/utils";
import { GpxImportButton } from "./gpx-import-button";
import { MapTapMenu } from "./map-tap-menu";
import { PlaceSearch } from "./place-search";
import { RouteSettings } from "./route-settings";
import { routingKey, useBuilder, useRouteIsFresh, type AddMode } from "./store";
import { Timeline } from "./timeline";
import { useRouteComputation } from "./use-route-computation";
import { WaypointEditor } from "./waypoint-editor";

export type BuilderInitial = {
  routeId: string | null;
  version: number | null;
  name: string;
  description: string;
  visibility: Visibility;
  options: RoutingOptions;
  waypoints: DraftWaypoint[];
  /** The stored computed route, so opening the editor doesn't re-hit the router. */
  stored?: { route: ComputedRoute; elevation: ElevationProfile | null } | null;
};

export function RouteBuilder({ initial, units }: { initial: BuilderInitial; units: Units }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hoverPoint, setHoverPoint] = useState<LngLat | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // Initialise the store once per route.
  useEffect(() => {
    const s = useBuilder.getState();
    s.init(initial);
    if (initial.stored) s.setComputed(routingKey(useBuilder.getState()), [initial.stored.route], initial.stored.elevation);
    queueMicrotask(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.routeId]);

  useRouteComputation();

  const waypoints = useBuilder((s) => s.waypoints);
  const routes = useBuilder((s) => s.routes);
  const elevation = useBuilder((s) => s.elevation);
  const status = useBuilder((s) => s.status);
  const error = useBuilder((s) => s.error);
  const name = useBuilder((s) => s.name);
  const dirty = useBuilder((s) => s.dirty);
  const selectedId = useBuilder((s) => s.selectedId);
  const canUndo = useBuilder((s) => s.history.length > 0);
  const fresh = useRouteIsFresh();
  const main = routes[0] ?? null;
  const { addPoint, movePoint, select, selectRoute, setMeta, undo, reverse, updatePoint } = useBuilder.getState();

  // Leaving with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useBuilder.getState().dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  /** Points tapped on the map get a name from reverse geocoding (if the user hasn't typed one). */
  const nameFromMap = async (id: string, lng: number, lat: number) => {
    try {
      const { place } = await api<{ place: { name: string } | null }>(`/api/geocode/reverse?lng=${lng}&lat=${lat}`);
      const wp = useBuilder.getState().waypoints.find((w) => w.id === id);
      if (place && wp && !wp.name) updatePoint(id, { name: place.name });
    } catch {
      /* naming is best-effort */
    }
  };

  const onMapAdd = (lng: number, lat: number, mode: AddMode) => {
    const id = addPoint({ lng, lat }, mode);
    void nameFromMap(id, lng, lat);
  };

  const onImport = (r: GpxImport) => {
    useBuilder.getState().init({
      ...useBuilder.getState(),
      name: useBuilder.getState().name || r.name,
      description: useBuilder.getState().description || r.description,
      waypoints: r.waypoints,
    });
    useBuilder.setState({ dirty: true });
    setFitKey((k) => k + 1);
  };

  const suggestedName = useMemo(() => {
    const a = waypoints[0]?.name, b = waypoints.at(-1)?.name;
    return a && b && waypoints.length > 1 ? `${a} → ${b}`.slice(0, 120) : "";
  }, [waypoints]);

  async function save() {
    const s = useBuilder.getState();
    const routeName = s.name.trim() || suggestedName;
    if (!routeName) {
      toast.error("Give the route a name first");
      nameRef.current?.focus();
      return;
    }
    if (!s.routes[0] || s.computedKey !== routingKey(s)) {
      toast.error("Wait for the route to finish calculating");
      return;
    }
    setSaving(true);
    const r = s.routes[0];
    const body = {
      name: routeName,
      description: s.description || null,
      visibility: s.visibility,
      routingOptions: s.options,
      version: s.version ?? undefined,
      waypoints: s.waypoints.map((w) => ({
        type: w.type,
        lng: w.lng,
        lat: w.lat,
        name: w.name,
        description: w.description || null,
        category: w.type === "STOP" ? (w.category ?? "other") : null,
        stopDurationS: w.type === "STOP" ? (w.stopDurationS ?? null) : null,
        notes: w.notes || null,
        metadata: w.metadata ?? {},
      })),
      computed: { provider: r.provider, legs: r.legs, snapped: r.snapped, elevation: s.elevation },
    };
    try {
      const res = s.routeId
        ? await api<{ id: string; version: number }>(`/api/routes/${s.routeId}`, { method: "PUT", body })
        : await api<{ id: string; version: number }>("/api/routes", { method: "POST", body });
      if (!s.name.trim()) setMeta({ name: routeName });
      s.markSaved(res.id, res.version);
      toast.success("Route saved");
      if (!s.routeId) window.history.replaceState(null, "", `/routes/${res.id}/edit`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 0 && s.routeId) {
        // Offline: keep the change on this device and send it later (conflict check via version).
        await outbox.enqueue({ key: `route:${s.routeId}`, label: routeName, url: `/api/routes/${s.routeId}`, method: "PUT", body: JSON.stringify(body) });
        s.markSaved(s.routeId, s.version ?? 0);
        toast.success("Saved on this device. It will sync when you're back online.");
      } else if (err instanceof ApiError && err.status === 0) {
        toast.error("New routes need a connection to save (the route is calculated on the server).");
      } else {
        toast.error(err instanceof ApiError ? err.message : "Couldn't save the route");
      }
    } finally {
      setSaving(false);
    }
  }

  const routeId = useBuilder((s) => s.routeId);
  const backHref = routeId ? `/routes/${routeId}` : "/dashboard";
  const fitCoords = useMemo<LngLat[]>(() => waypoints.map((w) => [w.lng, w.lat]), [waypoints]);
  const near = waypoints.at(-1) ? { lng: waypoints.at(-1)!.lng, lat: waypoints.at(-1)!.lat } : null;
  const totalStop = waypoints.reduce((s, w) => s + (w.type === "STOP" ? (w.stopDurationS ?? 0) : 0), 0);

  if (!ready) return <div className="h-dvh bg-background" />;

  const summary = (
    <div className="flex items-center gap-4" aria-live="polite">
      {status === "computing" ? (
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" /> Calculating…
        </span>
      ) : status === "error" ? (
        <span className="inline-flex items-center gap-2 text-sm text-destructive">
          <AlertTriangleIcon className="size-4 shrink-0" /> {error}
          <Button variant="outline" size="sm" className="ml-1 text-foreground" onClick={(e) => { e.stopPropagation(); useBuilder.getState().retry(); }}>
            Retry
          </Button>
        </span>
      ) : main && fresh ? (
        <>
          <Metric icon={RouteIcon} value={formatDistance(main.distanceM, units)} label="distance" />
          <Metric icon={ClockIcon} value={formatDuration(main.durationS)} label="riding" />
          {totalStop > 0 && <Metric icon={CoffeeIcon} value={formatDuration(totalStop)} label="stops" />}
        </>
      ) : (
        <span className="text-sm text-muted-foreground">
          {waypoints.length < 2 ? "Add a start and a destination" : "…"}
        </span>
      )}
    </div>
  );

  const panel = (
    <div className="grid gap-4">
      <div className="flex gap-2">
        <div className="flex-1">
          <PlaceSearch
            near={near}
            onPick={(p) => {
              addPoint({ lng: p.lng, lat: p.lat, name: p.name }, "auto");
              setFitKey((k) => k + 1);
            }}
          />
        </div>
        <GpxImportButton onImport={onImport} />
      </div>

      <div className="hidden md:block">{summary}</div>

      {routes.length > 1 && fresh && (
        <div className="flex flex-wrap gap-2 text-sm">
          {routes.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => selectRoute(i)}
              className={cn("rounded-lg border px-3 py-1.5", i === 0 ? "border-primary bg-accent font-semibold" : "text-muted-foreground hover:text-foreground")}
            >
              {i === 0 ? "Selected" : `Alternative ${i}`} · {formatDistance(r.distanceM, units)} · {formatDuration(r.durationS)}
            </button>
          ))}
        </div>
      )}

      <Timeline route={fresh ? main : null} units={units} />

      {waypoints.length > 1 && (
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={reverse}>
            <ArrowUpDownIcon /> Reverse
          </Button>
          <Button variant="ghost" size="sm" onClick={undo} disabled={!canUndo}>
            <Undo2Icon /> Undo
          </Button>
        </div>
      )}

      {elevation && fresh && main && (
        <ElevationChart
          profile={elevation}
          units={units}
          onHover={(d) => setHoverPoint(d == null ? null : pointAtDistance(main.geometry, d))}
        />
      )}

      <section className="rounded-xl border">
        <button
          type="button"
          onClick={() => setSettingsOpen((o) => !o)}
          aria-expanded={settingsOpen}
          className="flex w-full items-center justify-between px-4 py-3 font-medium"
        >
          <span className="inline-flex items-center gap-2">
            <SettingsIcon className="size-4" /> Route settings
          </span>
          <ChevronUpIcon className={cn("size-4 transition-transform", !settingsOpen && "rotate-180")} />
        </button>
        {settingsOpen && (
          <div className="border-t p-4">
            <RouteSettings />
          </div>
        )}
      </section>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-2 pt-safe sm:px-4">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="Back"
          onClick={(e) => {
            if (dirty && !confirm("Leave without saving your changes?")) e.preventDefault();
          }}
        >
          <Link href={backHref}>
            <ArrowLeftIcon />
          </Link>
        </Button>
        <Input
          ref={nameRef}
          aria-label="Route name"
          value={name}
          placeholder={suggestedName || "Name your route"}
          maxLength={120}
          onChange={(e) => setMeta({ name: e.target.value })}
          className="h-10 max-w-md flex-1 border-transparent bg-transparent font-display text-lg font-semibold uppercase shadow-none focus-visible:border-input dark:bg-transparent"
        />
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="hidden text-xs text-muted-foreground sm:inline">Unsaved changes</span>}
          <Button onClick={save} disabled={saving || status === "computing" || !fresh || !dirty}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside className="hidden w-[420px] shrink-0 overflow-y-auto border-r p-4 md:block">{panel}</aside>

        <MapView className="flex-1" startAtUser={initial.waypoints.length === 0}>
          <RouteLayers
            main={fresh ? (main?.geometry ?? null) : (main?.geometry ?? null)}
            alternatives={fresh ? routes.slice(1).map((r) => r.geometry) : []}
            onSelectAlternative={(i) => selectRoute(i + 1)}
            highlight={hoverPoint}
          />
          <WaypointMarkers
            waypoints={waypoints}
            selectedId={selectedId}
            draggable
            onMove={(id, lng, lat) => movePoint(id, lng, lat)}
            onSelect={(id) => select(id)}
          />
          <MapTapMenu pointCount={waypoints.length} onAdd={onMapAdd} />
          <FitBounds
            coords={fitCoords}
            fitKey={`${routeId ?? "new"}-${fitKey}`}
            // On phones the collapsed bottom sheet covers ~11rem of the map.
            padding={() => (window.innerWidth < 768 ? { top: 60, bottom: 210, left: 40, right: 60 } : 80)}
          />
        </MapView>

        {/* Mobile bottom sheet */}
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl border-t bg-background shadow-[0_-8px_30px_rgb(0_0_0/0.3)] md:hidden",
            sheetOpen ? "max-h-[70dvh]" : "max-h-[11rem]",
          )}
        >
          {/* Summary and toggle are siblings: the summary can contain its own buttons (Retry). */}
          <div className="flex flex-col gap-2 px-4 pt-2 pb-3">
            <button
              type="button"
              onClick={() => setSheetOpen((o) => !o)}
              aria-expanded={sheetOpen}
              aria-label={sheetOpen ? "Collapse route panel" : "Expand route panel"}
              className="mx-auto flex h-5 w-16 items-center justify-center"
            >
              <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40" />
            </button>
            <div className="flex w-full items-center justify-between gap-3">
              {summary}
              <button type="button" onClick={() => setSheetOpen((o) => !o)} className="shrink-0 text-xs text-muted-foreground">
                {waypoints.length} points <ChevronUpIcon className={cn("inline size-3.5 transition-transform", sheetOpen && "rotate-180")} />
              </button>
            </div>
          </div>
          <div className={cn("overflow-y-auto px-4 pb-safe", sheetOpen ? "pb-6" : "")}>
            {sheetOpen ? (
              panel
            ) : (
              <PlaceSearch
                near={near}
                onPick={(p) => {
                  addPoint({ lng: p.lng, lat: p.lat, name: p.name }, "auto");
                  setFitKey((k) => k + 1);
                }}
              />
            )}
          </div>
        </div>
      </div>

      <WaypointEditor />
    </div>
  );
}

function Metric({ icon: Icon, value, label }: { icon: typeof RouteIcon; value: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="font-display text-xl font-bold">{value}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

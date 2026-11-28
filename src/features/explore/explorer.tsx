"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ClockIcon, Loader2Icon, LocateIcon, MapIcon, RouteIcon, SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RouteSketch } from "@/components/routes/route-sketch";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import { api, ApiError } from "@/lib/api/client";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import { cn } from "@/lib/utils";

const ExploreMap = dynamic(() => import("./explore-map"), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-muted" /> });

type Result = {
  id: string;
  name: string;
  distanceMeters: number | null;
  durationSeconds: number | null;
  viaCount: number;
  stopCount: number;
  startName: string | null;
  endName: string | null;
  ownerUsername: string;
  ownerDisplayName: string;
  sketch: [number, number][] | null;
  startPoint: [number, number] | null;
  distanceFromMeM: number | null;
};

const LENGTHS = [
  { key: "any", label: "Any length", min: null, max: null },
  { key: "short", label: "< 100 km", min: null, max: 100 },
  { key: "day", label: "100–250 km", min: 100, max: 250 },
  { key: "long", label: "250 km +", min: 250, max: null },
] as const;

/** Public route discovery. All filters live in the URL so results are shareable/back-button friendly. */
export function Explorer({ units }: { units: Units }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [results, setResults] = useState<Result[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingBbox, setPendingBbox] = useState<[number, number, number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const length = LENGTHS.find((l) => l.key === (params.get("len") ?? "any")) ?? LENGTHS[0];
  const near = params.get("lng") && params.get("lat") ? { lng: params.get("lng")!, lat: params.get("lat")! } : null;
  const sort = params.get("sort") ?? (near ? "nearest" : "recent");
  const queryString = params.toString();

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  // Debounced text search → URL.
  useEffect(() => {
    if ((params.get("q") ?? "") === q.trim()) return;
    const t = setTimeout(() => update({ q: q.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // URL → results.
  useEffect(() => {
    const ctrl = new AbortController();
    const p = new URLSearchParams(queryString);
    const api_ = new URLSearchParams();
    for (const k of ["q", "lng", "lat", "radiusKm", "bbox"]) if (p.get(k)) api_.set(k, p.get(k)!);
    if (length.min != null) api_.set("minKm", String(length.min));
    if (length.max != null) api_.set("maxKm", String(length.max));
    api_.set("sort", sort);
    queueMicrotask(() => {
      setLoading(true);
      setError(null);
    });
    api<{ routes: Result[] }>(`/api/explore?${api_}`, { signal: ctrl.signal })
      .then((r) => {
        setResults(r.routes);
        setPendingBbox(null);
      })
      .catch((e) => !ctrl.signal.aborted && setError(e instanceof ApiError ? e.message : "Couldn't load routes"))
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
  }, [queryString, length.min, length.max, sort]);

  const pins = useMemo(
    () => (results ?? []).filter((r) => r.startPoint).map((r) => ({ id: r.id, name: r.name, start: r.startPoint!, sketch: r.sketch })),
    [results],
  );
  const fitKey = `${params.get("q") ?? ""}|${params.get("lng") ?? ""}|${params.get("len") ?? ""}`;

  const locate = () => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        update({ lng: pos.coords.longitude.toFixed(3), lat: pos.coords.latitude.toFixed(3), radiusKm: params.get("radiusKm") ?? "150", bbox: null, sort: "nearest" });
      },
      () => {
        setLocating(false);
        setError("Couldn't get your location. Allow location access, or search by place name.");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  return (
    <div className="grid min-h-0 gap-0 md:h-[calc(100dvh-0px)] md:grid-cols-[minmax(0,460px)_1fr]">
      <section className="flex min-h-0 flex-col md:overflow-y-auto">
        <div className="sticky top-0 z-10 grid gap-3 border-b bg-background/95 p-4 backdrop-blur sm:p-6">
          <h1 className="text-4xl font-bold uppercase">Explore</h1>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Passes, regions, towns…" aria-label="Search public routes" className="pl-9" />
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
            {LENGTHS.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => update({ len: l.key === "any" ? null : l.key })}
                className={cn(
                  "h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium",
                  length.key === l.key ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {near ? (
              <Button variant="secondary" size="sm" onClick={() => update({ lng: null, lat: null, radiusKm: null, sort: null })}>
                <XIcon /> Near me ({params.get("radiusKm") ?? 150} km)
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={locate} disabled={locating}>
                {locating ? <Loader2Icon className="animate-spin" /> : <LocateIcon />} Near me
              </Button>
            )}
            {params.get("bbox") && (
              <Button variant="secondary" size="sm" onClick={() => update({ bbox: null })}>
                <XIcon /> In map area
              </Button>
            )}
            <Select value={sort} onValueChange={(v) => update({ sort: v })}>
              <SelectTrigger className="ml-auto h-9 w-40" aria-label="Sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Newest</SelectItem>
                {near && <SelectItem value="nearest">Nearest start</SelectItem>}
                <SelectItem value="shortest">Shortest</SelectItem>
                <SelectItem value="longest">Longest</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" className="md:hidden" onClick={() => setShowMap((m) => !m)} aria-pressed={showMap}>
              <MapIcon /> Map
            </Button>
          </div>
        </div>

        {showMap && (
          <div className="relative h-[45dvh] md:hidden">
            <ExploreMap pins={pins} selectedId={selected} onSelect={setSelected} onMoveEnd={setPendingBbox} fitKey={fitKey} />
            {pendingBbox && <AreaButton onClick={() => update({ bbox: pendingBbox.join(","), lng: null, lat: null })} />}
          </div>
        )}

        <div className="p-4 sm:p-6" aria-live="polite" aria-busy={loading}>
          {error && <p className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {results && results.length === 0 && !loading && (
            <div className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">No public routes match. Try fewer filters or a bigger area.</div>
          )}
          <ul className="grid gap-3">
            {(results ?? []).map((r) => (
              <li key={r.id}>
                <Link
                  href={`/routes/${r.id}`}
                  onMouseEnter={() => setSelected(r.id)}
                  onFocus={() => setSelected(r.id)}
                  className={cn("flex gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-primary/50", selected === r.id && "border-primary")}
                >
                  <RouteSketch coords={r.sketch} className="h-20 w-24 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-display text-xl leading-tight font-semibold">{r.name}</h2>
                    <p className="truncate text-sm text-muted-foreground">
                      by {r.ownerDisplayName}
                      {r.distanceFromMeM != null ? ` · starts ${formatDistance(r.distanceFromMeM, units)} away` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm">
                      <span className="inline-flex items-center gap-1 font-display text-base font-semibold">
                        <RouteIcon className="size-4 text-muted-foreground" /> {formatDistance(r.distanceMeters, units)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-display text-base font-semibold">
                        <ClockIcon className="size-4 text-muted-foreground" /> {formatDuration(r.durationSeconds)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <WaypointGlyph type="VIA" className="size-3.5" /> {r.viaCount}
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <WaypointGlyph type="STOP" className="size-3.5" /> {r.stopCount}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="relative hidden md:block">
        <ExploreMap pins={pins} selectedId={selected} onSelect={setSelected} onMoveEnd={setPendingBbox} fitKey={fitKey} />
        {pendingBbox && <AreaButton onClick={() => update({ bbox: pendingBbox.join(","), lng: null, lat: null })} />}
      </section>
    </div>
  );
}

function AreaButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="lg" className="absolute top-4 left-1/2 z-10 -translate-x-1/2 shadow-xl" onClick={onClick}>
      <SearchIcon /> Search this area
    </Button>
  );
}

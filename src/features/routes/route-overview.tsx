import { ClockIcon, CoffeeIcon, MountainIcon, RouteIcon } from "lucide-react";
import { ElevationChart } from "@/components/routes/elevation-chart";
import { WaypointGlyph, WaypointTypeBadge } from "@/components/routes/waypoint-badge";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import { STOP_CATEGORY_LABEL } from "@/lib/routing/waypoints";
import { cn } from "@/lib/utils";
import type { RouteDocument } from "@/server/repositories/route-documents";
import { RoutePreviewMap } from "./route-preview-map";

/** Map, key numbers, elevation and the full waypoint timeline (route page and shared-link page). */
export function RouteOverviewBody({ route, units }: { route: RouteDocument; units: Units }) {
  return (
    <>
      <RoutePreviewMap
        className="mt-6 h-72 overflow-hidden rounded-2xl border sm:h-96"
        geometry={route.geometry}
        waypoints={route.waypoints.map((w) => ({ id: w.id, type: w.type, lng: w.lng, lat: w.lat, name: w.name }))}
      />

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric icon={RouteIcon} label="Distance" value={formatDistance(route.distanceM, units)} />
        <Metric icon={ClockIcon} label="Riding" value={formatDuration(route.durationS)} />
        <Metric icon={CoffeeIcon} label="Stops" value={formatDuration(route.totalStopS)} />
        <Metric
          icon={MountainIcon}
          label="Climbing"
          value={route.elevation ? `${Math.round(units === "imperial" ? route.elevation.gainM * 3.28084 : route.elevation.gainM)} ${units === "imperial" ? "ft" : "m"}` : "—"}
        />
      </dl>

      {route.elevation && (
        <section className="mt-6 rounded-2xl border bg-card p-4">
          <h2 className="mb-2 text-xl font-bold uppercase">Elevation</h2>
          <ElevationChart profile={route.elevation} units={units} />
        </section>
      )}

      <h2 className="mt-10 mb-4 text-2xl font-bold uppercase">Timeline</h2>
      <Timeline route={route} units={units} />
    </>
  );
}

function Metric({ icon: Icon, label, value }: { icon: typeof RouteIcon; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card px-3 py-3 sm:px-4">
      <dt className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">
        <Icon className="size-3.5" /> {label}
      </dt>
      <dd className="font-display text-xl font-bold whitespace-nowrap sm:text-3xl">{value}</dd>
    </div>
  );
}

function Timeline({ route, units }: { route: RouteDocument; units: Units }) {
  const { waypoints, legs } = route;
  return (
    <ol className="relative">
      {waypoints.map((w, i) => {
        const leg = legs[i - 1];
        const isStop = w.type === "STOP";
        return (
          <li key={w.id} className="relative flex gap-4 pb-6 last:pb-0">
            {i < waypoints.length - 1 && <span aria-hidden="true" className="absolute top-8 bottom-0 left-[15px] w-0.5 bg-border" />}
            <span
              className={cn(
                "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 bg-background font-display text-sm font-bold",
                isStop ? "border-stop" : w.type === "VIA" ? "border-via" : "border-foreground/60",
              )}
            >
              {i + 1}
            </span>
            <div className={cn("min-w-0 flex-1 rounded-xl", isStop && "-mt-1 border border-stop/40 bg-stop/5 p-3")}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{w.name || "Unnamed point"}</span>
                <WaypointTypeBadge type={w.type} />
                {w.category && <span className="text-xs text-muted-foreground">{STOP_CATEGORY_LABEL[w.category]}</span>}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                {leg && (
                  <span>
                    +{formatDistance(leg.distanceM, units)} · {formatDuration(leg.durationS)} from previous
                  </span>
                )}
                {isStop && w.stopDurationS != null && (
                  <span className="inline-flex items-center gap-1">
                    <WaypointGlyph type="STOP" className="size-3" /> {formatDuration(w.stopDurationS)} stop
                  </span>
                )}
              </div>
              {w.notes && <p className="mt-1.5 text-sm whitespace-pre-line">{w.notes}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

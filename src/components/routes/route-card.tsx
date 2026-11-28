import Link from "next/link";
import { ClockIcon, GlobeIcon, LinkIcon, LockIcon, RouteIcon } from "lucide-react";
import { formatDistance, formatDuration, formatRelativeDate, type Units } from "@/lib/format";
import type { RouteSummary } from "@/server/repositories/routes";
import { RouteSketch } from "./route-sketch";
import { WaypointGlyph } from "./waypoint-badge";

const VIS_ICON = { private: LockIcon, unlisted: LinkIcon, public: GlobeIcon } as const;

export function RouteCard({
  route,
  showOwner = false,
  units = "metric",
}: {
  route: RouteSummary;
  showOwner?: boolean;
  units?: Units;
}) {
  const VisIcon = VIS_ICON[route.visibility];
  return (
    <Link
      href={`/routes/${route.id}`}
      className="group flex gap-4 rounded-xl border bg-card p-3 transition-colors hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <RouteSketch coords={route.sketch} className="h-24 w-28 shrink-0 sm:w-36" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate font-display text-xl leading-tight font-semibold group-hover:text-primary-ink">{route.name}</h3>
          <VisIcon className="mt-1 size-4 shrink-0 text-muted-foreground" aria-label={route.visibility} />
        </div>
        <p className="truncate text-sm text-muted-foreground">
          {showOwner ? `by ${route.ownerDisplayName}` : [route.startName, route.endName].filter(Boolean).join(" → ") || "—"}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-sm">
          <span className="inline-flex items-center gap-1.5 font-display text-base font-semibold">
            <RouteIcon className="size-4 text-muted-foreground" />
            {formatDistance(route.distanceMeters, units)}
          </span>
          <span className="inline-flex items-center gap-1.5 font-display text-base font-semibold">
            <ClockIcon className="size-4 text-muted-foreground" />
            {formatDuration(route.durationSeconds)}
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground" title={`${route.viaCount} via points`}>
            <WaypointGlyph type="VIA" className="size-3.5" /> {route.viaCount}
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground" title={`${route.stopCount} stops`}>
            <WaypointGlyph type="STOP" className="size-3.5" /> {route.stopCount}
          </span>
          {!showOwner && <span className="ml-auto text-xs text-muted-foreground">{formatRelativeDate(route.updatedAt)}</span>}
        </div>
      </div>
    </Link>
  );
}

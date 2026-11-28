import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeftIcon, DownloadIcon, RouteIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WaypointTypeBadge } from "@/components/routes/waypoint-badge";
import { COMPLETION_LABEL, RIDE_STATUS_LABEL } from "@/features/rides/labels";
import { RideMap } from "@/features/rides/ride-map";
import { formatDistance, formatDuration } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { requireUser } from "@/server/auth/current-user";
import { getRide, type RideDetail } from "@/server/repositories/rides";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Ride" };

export default function RidePage({ params }: PageProps<"/rides/[id]">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 md:py-10">
      <Link href="/rides" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Your rides
      </Link>
      <Suspense fallback={<Skeleton className="mt-6 h-[480px]" />}>
        <Ride params={params} />
      </Suspense>
    </div>
  );
}

/** Elapsed time as h:mm:ss. */
function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

const time = (d: Date | null) => (d ? d.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" }) : null);

async function Ride({ params }: { params: PageProps<"/rides/[id]">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await requireUser(`/rides/${id}`);
  const [ride, prefs] = await Promise.all([getRide(user.id, id), getPreferences(user.id)]);
  if (!ride) notFound();
  const durationS = (ride.endedAt.getTime() - ride.startedAt.getTime()) / 1000;
  const edited = ride.currentRouteVersion != null && ride.currentRouteVersion !== ride.routeVersion;

  return (
    <article className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-3xl font-bold uppercase sm:text-4xl">{ride.routeName ?? "Deleted route"}</h1>
        <Badge variant={ride.status === "completed" ? "secondary" : "outline"}>{RIDE_STATUS_LABEL[ride.status]}</Badge>
      </div>
      <p className="mt-1 text-muted-foreground">
        {ride.startedAt.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, {time(ride.startedAt)}–{time(ride.endedAt)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {ride.routeId && (
          <Button asChild variant="secondary">
            <Link href={`/routes/${ride.routeId}`}>
              <RouteIcon /> Route
            </Link>
          </Button>
        )}
        {ride.track.length >= 2 && (
          <Button asChild variant="secondary">
            <a href={`/api/rides/${ride.id}/gpx`} download>
              <DownloadIcon /> Track GPX
            </a>
          </Button>
        )}
      </div>

      <RideMap
        className="mt-6 h-72 overflow-hidden rounded-2xl border sm:h-96"
        track={ride.track}
        planned={ride.planned}
        waypoints={ride.waypoints.map((w) => ({ id: w.id, type: w.type, lng: w.lng, lat: w.lat, name: w.name }))}
        doneIds={ride.waypoints.filter((w) => w.status === "completed" || w.status === "skipped").map((w) => w.id)}
      />
      <p className="mt-2 text-sm text-muted-foreground">
        {ride.track.length >= 2 ? "Orange: what you rode. Grey: the plan." : "No track was recorded on this ride."}
        {edited && " The route has been edited since this ride; the plan shown is the current version."}
      </p>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Ridden" value={formatDistance(ride.riddenM || ride.progressM, prefs.units)} />
        <Stat label="Time" value={formatDuration(durationS)} />
        <Stat label="Stops" value={`${ride.stopsDone}/${ride.stopsTotal}`} />
        <Stat label="Vias passed" value={String(ride.viasPassed)} />
      </dl>

      <Waypoints ride={ride} />
      <EventLog ride={ride} />
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card px-3 py-3 sm:px-4">
      <dt className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="font-display text-2xl font-bold whitespace-nowrap sm:text-3xl">{value}</dd>
    </div>
  );
}

function Waypoints({ ride }: { ride: RideDetail }) {
  if (!ride.waypoints.length) return null;
  return (
    <section className="mt-10" aria-labelledby="ride-waypoints">
      <h2 id="ride-waypoints" className="text-2xl font-bold uppercase">Waypoints</h2>
      <ol className="mt-4 grid gap-2">
        {ride.waypoints.map((w, i) => (
          <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-4 py-3">
            <span className="w-6 font-display text-lg font-bold text-muted-foreground">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{w.name || "Unnamed point"}</span>
            <WaypointTypeBadge type={w.type} />
            <span className="w-full pl-9 text-sm text-muted-foreground sm:w-auto sm:pl-0">
              {w.status === "completed" || w.status === "skipped"
                ? `${(w.completion && COMPLETION_LABEL[w.completion]) || (w.status === "skipped" ? "Skipped" : "Done")}${w.completedAt ? ` · ${time(w.completedAt)}` : ""}`
                : w.status === "reached"
                  ? "Reached"
                  : "Not reached"}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The engine's own log: useful when a waypoint completed (or didn't) unexpectedly. */
function EventLog({ ride }: { ride: RideDetail }) {
  if (!ride.eventLog.length) return null;
  const t0 = ride.eventLog[0]!.t;
  return (
    <details className="mt-10 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Engine log ({ride.eventLog.length} events)</summary>
      <ol className="mt-3 grid gap-1 font-mono text-xs">
        {ride.eventLog.map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className="w-16 shrink-0 text-right text-muted-foreground tabular-nums">{clock(e.t - t0)}</span>
            <span>{e.e}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

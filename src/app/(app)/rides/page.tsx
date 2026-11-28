import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BikeIcon, ChevronRightIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistance, formatDuration } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { listRides } from "@/server/repositories/rides";
import { RIDE_STATUS_LABEL } from "@/features/rides/labels";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Rides" };

export default function RidesPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 md:py-10">
      <p className="text-sm font-medium tracking-wider text-primary-ink uppercase">History</p>
      <h1 className="mt-1 text-4xl font-bold uppercase sm:text-5xl">Your rides</h1>
      <Suspense fallback={<Skeleton className="mt-8 h-64" />}>
        <Rides />
      </Suspense>
    </div>
  );
}

async function Rides() {
  const user = await requireUser("/rides");
  const [rides, prefs] = await Promise.all([listRides(user.id), getPreferences(user.id)]);

  if (!rides.length) {
    return (
      <div className="mt-8 rounded-2xl border border-dashed p-8 text-center">
        <BikeIcon className="mx-auto size-10 text-primary-ink" aria-hidden="true" />
        <h2 className="mt-4 text-2xl font-bold uppercase">No rides yet</h2>
        <p className="mt-2 text-muted-foreground">Open a route and tap Ride. Your track and stops are recorded here.</p>
      </div>
    );
  }

  return (
    <ul className="mt-8 grid gap-3">
      {rides.map((r) => (
        <li key={r.id}>
          <Link
            href={`/rides/${r.id}`}
            className="flex items-center gap-4 rounded-xl border bg-card p-4 transition-colors hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-xl font-semibold">{r.routeName ?? "Deleted route"}</h2>
                <Badge variant={r.status === "completed" ? "secondary" : "outline"}>{RIDE_STATUS_LABEL[r.status]}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {r.startedAt.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short", year: "numeric" })} ·{" "}
                {formatDistance(r.riddenM || r.progressM, prefs.units)} · {formatDuration((r.endedAt.getTime() - r.startedAt.getTime()) / 1000)}
                {r.stopsTotal > 0 && ` · ${r.stopsDone}/${r.stopsTotal} stops`}
              </p>
            </div>
            <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

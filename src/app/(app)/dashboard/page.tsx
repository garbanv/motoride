import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HardDriveDownloadIcon, PlusIcon } from "lucide-react";
import { OutboxPanel } from "@/features/offline/outbox-panel";
import { Button } from "@/components/ui/button";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { Skeleton } from "@/components/ui/skeleton";
import { RouteCard } from "@/components/routes/route-card";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import { formatDistance } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { getPreferences } from "@/server/repositories/users";
import { getOwnRouteStats, listOwnRoutes, listRecentPublicRoutes, listSharedWithMe } from "@/server/repositories/routes";
import { listCollections } from "@/server/repositories/collections";
import { RouteFilters } from "@/features/routes/route-filters";
import { routeListQuerySchema } from "@/lib/validation/route";

export const metadata: Metadata = { title: "Your routes" };

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 md:py-10">
      {/* Floats above the bottom bar: appearing late, it must not push the page down (layout shift). */}
      <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 empty:hidden md:inset-x-auto md:right-6 md:bottom-6 md:w-96">
        <InstallPrompt />
      </div>
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  const user = await requireUser("/dashboard");
  const parsed = routeListQuerySchema.safeParse(await searchParams);
  const filters = parsed.success ? parsed.data : {};
  const filtered = !!(filters.q || filters.archived === "true" || filters.collection);
  const [routes, stats, community, prefs, collections, sharedWithMe] = await Promise.all([
    listOwnRoutes(user.id, { limit: 50, q: filters.q, archived: filters.archived === "true", collectionId: filters.collection }),
    getOwnRouteStats(user.id),
    listRecentPublicRoutes(user.id, 4),
    getPreferences(user.id),
    listCollections(user.id),
    listSharedWithMe(user.id),
  ]);
  const firstName = user.displayName.split(" ")[0];

  return (
    <>
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium tracking-wider text-primary-ink uppercase">Dashboard</p>
          <h1 className="mt-1 text-4xl font-bold uppercase sm:text-5xl">Ride on, {firstName}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="lg" variant="outline">
            <Link href="/saved">
              <HardDriveDownloadIcon /> Saved offline
            </Link>
          </Button>
          <Button asChild size="lg">
            <Link href="/routes/new">
              <PlusIcon /> Plan a new route
            </Link>
          </Button>
        </div>
      </section>

      <div className="mt-6 empty:hidden">
        <OutboxPanel compact />
      </div>

      <dl className="mt-8 grid grid-cols-3 gap-3">
        <Stat label="Routes" value={String(stats.routes)} />
        <Stat label="Planned" value={formatDistance(stats.totalMeters, prefs.units)} />
        <Stat label="Stops" value={String(stats.stops)} />
      </dl>

      <section className="mt-10" aria-labelledby="your-routes">
        <SectionTitle id="your-routes">Your routes</SectionTitle>
        {(stats.routes > 0 || stats.archived > 0 || filtered || collections.length > 0) && (
          <div className="mb-4">
            <RouteFilters collections={collections} />
          </div>
        )}
        {routes.length === 0 && filtered ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">No routes match.</p>
        ) : routes.length === 0 ? (
          <EmptyRoutes />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {routes.map((r) => (
              <li key={r.id}>
                <RouteCard route={r} units={prefs.units} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {sharedWithMe.length > 0 && !filtered && (
        <section className="mt-12" aria-labelledby="shared">
          <SectionTitle id="shared">Shared with you</SectionTitle>
          <ul className="grid gap-3 lg:grid-cols-2">
            {sharedWithMe.map((r) => (
              <li key={r.id}>
                <RouteCard route={r} showOwner units={prefs.units} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {community.length > 0 && !filtered && (
        <section className="mt-12" aria-labelledby="community">
          <SectionTitle id="community" action={<Link href="/explore" className="text-sm text-muted-foreground hover:text-foreground">Explore all</Link>}>
            From other riders
          </SectionTitle>
          <ul className="grid gap-3 lg:grid-cols-2">
            {community.map((r) => (
              <li key={r.id}>
                <RouteCard route={r} showOwner units={prefs.units} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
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

function SectionTitle({ id, children, action }: { id: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between">
      <h2 id={id} className="text-2xl font-bold uppercase">
        {children}
      </h2>
      {action}
    </div>
  );
}

function EmptyRoutes() {
  return (
    <div className="rounded-2xl border border-dashed p-8 text-center">
      <div className="mx-auto flex w-fit items-center gap-2 text-muted-foreground">
        <WaypointGlyph type="START" />
        <span className="h-px w-8 bg-border" />
        <WaypointGlyph type="VIA" />
        <span className="h-px w-8 bg-border" />
        <WaypointGlyph type="STOP" />
        <span className="h-px w-8 bg-border" />
        <WaypointGlyph type="DESTINATION" />
      </div>
      <h3 className="mt-4 font-display text-2xl font-bold uppercase">No routes yet</h3>
      <p className="mx-auto mt-1 max-w-sm text-muted-foreground">
        Plan your first ride: add the roads you want to pass through and the places you actually want to stop.
      </p>
      <Button asChild size="lg" className="mt-5">
        <Link href="/routes/new">
          <PlusIcon /> Plan a route
        </Link>
      </Button>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your routes">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-3 h-12 w-72" />
      <div className="mt-8 grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="mt-10 h-7 w-40" />
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[122px]" />
        ))}
      </div>
    </div>
  );
}

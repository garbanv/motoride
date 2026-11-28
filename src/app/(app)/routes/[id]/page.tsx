import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { ArchiveIcon, ArrowLeftIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { RouteActions } from "@/features/routes/route-actions";
import { RouteOverviewBody } from "@/features/routes/route-overview";
import type { Units } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { getCurrentUser } from "@/server/auth/current-user";
import { getRouteDocument } from "@/server/repositories/route-documents";
import { getPreferences } from "@/server/repositories/users";

// Metadata and page share one query per request.
const loadRoute = cache((id: string, viewerId: string | null) => getRouteDocument(id, viewerId));

export async function generateMetadata({ params }: PageProps<"/routes/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Route" };
  const viewer = await getCurrentUser();
  const route = await loadRoute(id, viewer?.id ?? null);
  return { title: route?.name ?? "Route" };
}

export default function RoutePage({ params }: PageProps<"/routes/[id]">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 md:py-10">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Your routes
      </Link>
      <Suspense fallback={<Skeleton className="mt-6 h-[480px]" />}>
        <RouteOverview params={params} />
      </Suspense>
    </div>
  );
}

async function RouteOverview({ params }: { params: PageProps<"/routes/[id]">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const viewer = await getCurrentUser();
  const route = await loadRoute(id, viewer?.id ?? null);
  if (!route) notFound();
  const units: Units = viewer ? (await getPreferences(viewer.id)).units : "metric";
  const isOwner = viewer?.id === route.ownerId;

  return (
    <article className="mt-4">
      <header>
        {route.archivedAt && (
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            <ArchiveIcon className="size-3.5" /> Archived
          </p>
        )}
        <h1 className="text-4xl leading-none font-bold uppercase sm:text-5xl">{route.name}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          by{" "}
          <Link href={`/u/${route.ownerUsername}`} className="font-medium text-foreground underline-offset-4 hover:underline">
            {route.ownerDisplayName}
          </Link>{" "}
          · {route.visibility}
        </p>
        {route.description && <p className="mt-3 max-w-prose whitespace-pre-line">{route.description}</p>}
        <div className="mt-5">
          <RouteActions routeId={route.id} isOwner={isOwner} archived={!!route.archivedAt} routeName={route.name} visibility={route.visibility} version={route.version} />
        </div>
      </header>

      <RouteOverviewBody route={route} units={units} />
    </article>
  );
}

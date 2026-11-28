import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CopySharedButton } from "@/features/routes/copy-shared-button";
import { RouteOverviewBody } from "@/features/routes/route-overview";
import { getCurrentUser } from "@/server/auth/current-user";
import { resolveShareToken } from "@/server/repositories/shares";
import { getPreferences } from "@/server/repositories/users";

// One lookup per request, counted once as a view.
const load = cache((token: string) => resolveShareToken(token, { countView: true }));

export async function generateMetadata({ params }: PageProps<"/s/[token]">): Promise<Metadata> {
  const { token } = await params;
  const res = await load(token);
  // Shared links are private by nature: keep them out of search engines.
  return { title: res ? res.route.name : "Shared route", robots: { index: false, follow: false } };
}

/** Read-only view of a route shared by link. Works signed out; copying needs an account. */
export default function SharedRoutePage({ params }: PageProps<"/s/[token]">) {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-4 pt-safe sm:px-6">
        <Link href="/" aria-label="MotoRide home">
          <Logo />
        </Link>
        <Suspense>
          <SessionLink />
        </Suspense>
      </header>
      <main className="mx-auto w-full max-w-4xl px-4 pb-16 sm:px-6">
        <Suspense fallback={<Skeleton className="mt-4 h-[480px]" />}>
          <Shared params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function SessionLink() {
  const user = await getCurrentUser();
  return (
    <Button asChild variant={user ? "secondary" : "ghost"}>
      <Link href={user ? "/dashboard" : "/login"}>{user ? "Your routes" : "Sign in"}</Link>
    </Button>
  );
}

async function Shared({ params }: { params: PageProps<"/s/[token]">["params"] }) {
  const { token } = await params;
  const res = await load(token);
  if (!res) notFound();
  const { route, allowCopy } = res;
  const viewer = await getCurrentUser();
  const units = viewer ? (await getPreferences(viewer.id)).units : "metric";
  const isOwner = viewer?.id === route.ownerId;

  return (
    <article>
      <p className="text-sm font-medium tracking-wider text-primary-ink uppercase">Shared route</p>
      <h1 className="mt-1 text-4xl leading-none font-bold uppercase sm:text-5xl">{route.name}</h1>
      <p className="mt-2 text-sm text-muted-foreground">by {route.ownerDisplayName}</p>
      {route.description && <p className="mt-3 max-w-prose whitespace-pre-line">{route.description}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {isOwner ? (
          <Button asChild size="lg" variant="secondary">
            <Link href={`/routes/${route.id}`}>Open your route</Link>
          </Button>
        ) : (
          <CopySharedButton token={token} signedIn={!!viewer} allowCopy={allowCopy} />
        )}
      </div>
      <RouteOverviewBody route={route} units={units} />
    </article>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { LockIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RouteCard } from "@/components/routes/route-card";
import { initials } from "@/lib/initials";
import { formatDistance } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { avatarUrl } from "@/server/providers/storage";
import { getPublicProfile, listPublicRoutesBy } from "@/server/repositories/routes";
import { getPreferences } from "@/server/repositories/users";

const loadProfile = cache((username: string, viewerId: string) => getPublicProfile(username, viewerId));

export async function generateMetadata({ params }: PageProps<"/u/[username]">): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${username}` };
}

export default function ProfilePage({ params }: PageProps<"/u/[username]">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 md:py-10">
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Profile params={params} />
      </Suspense>
    </div>
  );
}

async function Profile({ params }: { params: PageProps<"/u/[username]">["params"] }) {
  const { username } = await params;
  const viewer = await requireUser(`/u/${username}`);
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) notFound();
  const profile = await loadProfile(username, viewer.id);
  if (!profile) notFound();
  const [routes, prefs] = await Promise.all([listPublicRoutesBy(profile.id), getPreferences(viewer.id)]);
  const isMe = profile.id === viewer.id;
  const url = avatarUrl(profile.avatarKey);

  return (
    <>
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar className="size-24 text-2xl">
          {url && <AvatarImage src={url} alt="" />}
          <AvatarFallback className="bg-accent font-semibold text-accent-foreground">{initials(profile.displayName)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl leading-none font-bold uppercase">{profile.displayName}</h1>
          <p className="mt-1 text-muted-foreground">@{profile.username} · riding with MotoRide since {new Date(profile.createdAt).getFullYear()}</p>
          {profile.bio && <p className="mt-3 max-w-prose whitespace-pre-line">{profile.bio}</p>}
        </div>
        {isMe && (
          <Button asChild variant="secondary">
            <Link href="/settings">Edit profile</Link>
          </Button>
        )}
      </header>

      <dl className="mt-6 grid max-w-sm grid-cols-2 gap-3">
        <div className="rounded-xl border bg-card px-4 py-3">
          <dt className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Public routes</dt>
          <dd className="font-display text-3xl font-bold">{profile.publicRoutes}</dd>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3">
          <dt className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Shared km</dt>
          <dd className="font-display text-3xl font-bold whitespace-nowrap">{formatDistance(profile.totalMeters, prefs.units)}</dd>
        </div>
      </dl>

      {isMe && (
        <p className="mt-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <LockIcon className="size-3.5" /> Only your public routes appear here.
        </p>
      )}

      <h2 className="mt-10 mb-4 text-2xl font-bold uppercase">Routes</h2>
      {routes.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">No public routes yet.</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {routes.map((r) => (
            <li key={r.id}>
              <RouteCard route={r} units={prefs.units} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

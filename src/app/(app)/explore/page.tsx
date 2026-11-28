import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Explorer } from "@/features/explore/explorer";
import { requireUser } from "@/server/auth/current-user";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Explore" };

export default function ExplorePage() {
  return (
    <Suspense fallback={<Skeleton className="m-6 h-96" />}>
      <ExploreContent />
    </Suspense>
  );
}

async function ExploreContent() {
  const user = await requireUser("/explore");
  const prefs = await getPreferences(user.id);
  return <Explorer units={prefs.units} />;
}

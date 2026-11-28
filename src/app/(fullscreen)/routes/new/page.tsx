import type { Metadata } from "next";
import { Suspense } from "react";
import { BuilderClient } from "@/features/builder/builder-client";
import { requireUser } from "@/server/auth/current-user";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Plan a route" };

export default function NewRoutePage() {
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <NewRoute />
    </Suspense>
  );
}

async function NewRoute() {
  const user = await requireUser("/routes/new");
  const prefs = await getPreferences(user.id);
  return (
    <BuilderClient
      units={prefs.units}
      initial={{
        routeId: null,
        version: null,
        name: "",
        description: "",
        visibility: "private",
        options: prefs.routingDefaults,
        waypoints: [],
      }}
    />
  );
}

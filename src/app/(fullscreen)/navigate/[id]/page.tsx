import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NavigationClient } from "@/features/navigation/navigation-client";
import { buildRouteSnapshot } from "@/lib/nav-engine";
import { isUuid } from "@/lib/ids";
import { asVoiceLanguage } from "@/lib/voice/languages";
import { requireUser } from "@/server/auth/current-user";
import { getRouteDocument } from "@/server/repositories/route-documents";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Navigate" };
export const viewport: Viewport = { themeColor: "#121317", viewportFit: "cover" };

export default function NavigatePage({ params }: PageProps<"/navigate/[id]">) {
  return (
    <Suspense fallback={<div className="h-dvh bg-background" />}>
      <Navigate params={params} />
    </Suspense>
  );
}

async function Navigate({ params }: { params: PageProps<"/navigate/[id]">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await requireUser(`/navigate/${id}`);
  const [doc, prefs] = await Promise.all([getRouteDocument(id, user.id), getPreferences(user.id)]);
  if (!doc || doc.legs.length !== doc.waypoints.length - 1) notFound();

  // Freeze the route for the ride (the engine never sees later edits mid-ride).
  const route = buildRouteSnapshot({
    routeId: doc.id,
    version: doc.version,
    name: doc.name,
    waypoints: doc.waypoints.map((w) => ({ ...w, snapped: w.snapped })),
    legs: doc.legs,
  });

  return (
    <NavigationClient
      route={route}
      units={prefs.units}
      voice={prefs.voiceEnabled}
      voiceLanguage={asVoiceLanguage(prefs.voiceLanguage)}
      routingOptions={{ ...prefs.routingDefaults, ...doc.routingOptions }}
      config={{
        stopApproachNotice: prefs.stopApproachNoticeM,
        autoDepartStops: prefs.autoDepartStops,
        offRouteStrategy: prefs.offRouteStrategy,
        autoReroute: prefs.autoReroute && prefs.offRouteStrategy !== "manual",
      }}
    />
  );
}

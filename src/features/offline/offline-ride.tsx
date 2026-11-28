"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { asVoiceLanguage } from "@/lib/voice/languages";
import { Button } from "@/components/ui/button";
import { offlineRoutes, type OfflineRoute } from "./downloads";

const Screen = dynamic(() => import("@/features/navigation/navigation-screen").then((m) => m.NavigationScreen), {
  ssr: false,
  loading: () => <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground">Preparing navigation…</div>,
});

/** Ride a route from its offline copy (no server involved until sync). */
export function OfflineRide() {
  const [rec, setRec] = useState<OfflineRoute | null | undefined>(undefined);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("route");
    if (!id) {
      queueMicrotask(() => setRec(null));
      return;
    }
    void offlineRoutes.get(id).then((r) => setRec(r ?? null));
  }, []);

  if (rec === undefined) return <div className="h-dvh bg-background" />;
  if (!rec) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center px-6">
        <h1 className="text-4xl font-bold uppercase">Route not on this device</h1>
        <p className="mt-2 text-muted-foreground">Save a route for offline use while you have a connection, then ride it from here.</p>
        <Button asChild size="lg" className="mt-6">
          <Link href="/saved">Saved routes</Link>
        </Button>
      </main>
    );
  }
  return <Screen route={rec.snapshot} units={rec.settings.units} voice={rec.settings.voice} voiceLanguage={asVoiceLanguage(rec.settings.voiceLanguage)} config={rec.settings.config} routingOptions={rec.settings.routingOptions} />;
}

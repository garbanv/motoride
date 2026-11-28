import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SavedRoutes } from "@/features/offline/saved-routes";

export const metadata: Metadata = { title: "Saved on this device" };

/** Fully static (precached by the service worker): opens with no network at all. */
export default function SavedPage() {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-2xl px-4 pt-safe pb-safe sm:px-6">
      <header className="flex items-center justify-between py-5">
        <Link href="/" aria-label="MotoRide home">
          <Logo />
        </Link>
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> Your routes
        </Link>
      </header>
      <h1 className="mb-1 text-4xl font-bold uppercase">Saved on this device</h1>
      <p className="mb-6 text-muted-foreground">Routes and maps you can ride without a connection.</p>
      <SavedRoutes />
    </div>
  );
}

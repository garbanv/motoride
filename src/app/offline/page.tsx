import type { Metadata } from "next";
import { CloudOffIcon } from "lucide-react";
import Link from "next/link";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Offline" };

/** Precached by the service worker; shown when a page isn't available without a connection. */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center px-6">
      <CloudOffIcon className="size-12 text-primary-ink" />
      <h1 className="mt-6 text-5xl font-bold uppercase">No signal</h1>
      <p className="mt-3 text-lg text-muted-foreground">
        This page isn&apos;t saved on your device yet. Pages you&apos;ve opened recently still work — reconnect to load this one.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <RetryButton />
        <Link href="/saved" className="inline-flex h-14 items-center rounded-xl border px-6 text-lg font-semibold">
          Saved routes
        </Link>
      </div>
    </main>
  );
}

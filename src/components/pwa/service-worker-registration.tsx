"use client";

import { SerwistProvider } from "@serwist/turbopack/react";

/**
 * Registers the service worker (module worker, scope "/").
 * reloadOnOnline is OFF: reloading mid-ride when signal returns would be dangerous UX.
 * Disabled under `next dev` (stale caches confuse development); set NEXT_PUBLIC_ENABLE_SW_DEV=true to test it there.
 */
const SW_DISABLED =
  process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ENABLE_SW_DEV !== "true";

export function ServiceWorkerProvider({ children }: { children: React.ReactNode }) {
  return (
    <SerwistProvider swUrl="/serwist/sw.js" reloadOnOnline={false} disable={SW_DISABLED}>
      {children}
    </SerwistProvider>
  );
}

/**
 * Sign-out hygiene: delete cached page/RSC responses so the next person on this device
 * can't open authenticated pages offline. Runs in the page (CacheStorage is shared with
 * the SW) and is awaited, so nothing races with the navigation that follows.
 */
export async function clearUserCaches() {
  if (typeof caches === "undefined") return;
  const keys = await caches.keys();
  await Promise.all(
    keys.filter((k) => k.startsWith("pages") || k === "apis" || k === "others").map((k) => caches.delete(k)),
  );
}

/** Shared sign-out: revoke the session, wipe user caches, then hard-navigate (drops the in-memory router cache too). */
export async function signOut() {
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
  await clearUserCaches().catch(() => {});
  // Intentionally a full navigation: discards the client router cache of authenticated RSC payloads.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login");
}

"use client";

import dynamic from "next/dynamic";
import type { NavigationProps } from "./navigation-screen";

// Geolocation, MapLibre, IndexedDB, speech: browser only.
const Screen = dynamic(() => import("./navigation-screen").then((m) => m.NavigationScreen), {
  ssr: false,
  loading: () => <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground">Preparing navigation…</div>,
});

export function NavigationClient(props: NavigationProps) {
  return <Screen {...props} />;
}

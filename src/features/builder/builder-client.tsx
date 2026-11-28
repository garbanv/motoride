"use client";

import dynamic from "next/dynamic";
import type { Units } from "@/lib/format";
import type { BuilderInitial } from "./route-builder";

// MapLibre needs the browser (WebGL, window): never render the builder on the server.
const RouteBuilder = dynamic(() => import("./route-builder").then((m) => m.RouteBuilder), {
  ssr: false,
  loading: () => <div className="flex h-dvh items-center justify-center text-muted-foreground">Loading map…</div>,
});

export function BuilderClient(props: { initial: BuilderInitial; units: Units }) {
  return <RouteBuilder {...props} />;
}

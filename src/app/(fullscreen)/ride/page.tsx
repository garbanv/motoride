import type { Metadata, Viewport } from "next";
import { OfflineRide } from "@/features/offline/offline-ride";

export const metadata: Metadata = { title: "Ride" };
export const viewport: Viewport = { themeColor: "#121317", viewportFit: "cover" };

/** Fully static (precached): /ride?route=<id> starts a ride from the offline copy, no network needed. */
export default function RidePage() {
  return <OfflineRide />;
}

/** Formatting helpers shared by server and client. Units: meters / seconds in, strings out. */

export type Units = "metric" | "imperial";

export function formatDistance(meters: number | null | undefined, units: Units = "metric"): string {
  if (meters == null) return "—";
  if (meters === 0) return units === "imperial" ? "0 mi" : "0 km";
  if (units === "imperial") {
    const miles = meters / 1609.344;
    if (miles < 0.2) return `${Math.round(meters * 3.28084)} ft`;
    return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatRelativeDate(date: Date | string, now = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en", { day: "numeric", month: "short", year: now.getFullYear() === d.getFullYear() ? undefined : "numeric" });
}

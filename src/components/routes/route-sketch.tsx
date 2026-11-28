import { cn } from "@/lib/utils";

/**
 * Tile-free route silhouette (equirectangular with cos(lat) correction).
 * Used in lists where loading a map per card would be wasteful.
 */
export function RouteSketch({ coords, className }: { coords: [number, number][] | null; className?: string }) {
  if (!coords || coords.length < 2) {
    return <div className={cn("rounded-lg bg-muted", className)} aria-hidden="true" />;
  }
  const W = 160, H = 100, PAD = 12;
  const lats = coords.map((c) => c[1]);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const xs = coords.map((c) => c[0] * k);
  const ys = coords.map((c) => -c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((W - 2 * PAD) / (maxX - minX || 1), (H - 2 * PAD) / (maxY - minY || 1));
  const ox = (W - (maxX - minX) * scale) / 2, oy = (H - (maxY - minY) * scale) / 2;
  const pts = xs.map((x, i) => [ox + (x - minX) * scale, oy + (ys[i]! - minY) * scale] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const [sx, sy] = pts[0]!;
  const [ex, ey] = pts[pts.length - 1]!;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className={cn("rounded-lg bg-muted", className)}>
      <path d={d} fill="none" className="stroke-background" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" className="stroke-primary" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={sx} cy={sy} r="4" className="fill-foreground" />
      <circle cx={ex} cy={ey} r="4.5" className="fill-primary stroke-background" strokeWidth="2" />
    </svg>
  );
}

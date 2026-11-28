"use client";

import { useId, useMemo, useState } from "react";
import { formatDistance, type Units } from "@/lib/format";
import type { ElevationProfile } from "@/lib/routing/types";
import { cn } from "@/lib/utils";

/** Lightweight SVG elevation profile. Reports hovered distance so the map can follow. */
export function ElevationChart({
  profile,
  units = "metric",
  onHover,
  className,
  height = 120,
}: {
  profile: ElevationProfile;
  units?: Units;
  onHover?: (distanceM: number | null) => void;
  className?: string;
  height?: number;
}) {
  const gradId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = height, PAD_T = 8, PAD_B = 18;
  const pts = profile.points;
  const total = pts.at(-1)![0] || 1;
  const lo = Math.max(0, profile.minM - 50), hi = profile.maxM + 50;
  const x = (d: number) => (d / total) * W;
  const y = (e: number) => PAD_T + (1 - (e - lo) / (hi - lo || 1)) * (H - PAD_T - PAD_B);

  const { line, area } = useMemo(() => {
    const l = pts.map(([d, e], i) => `${i ? "L" : "M"}${x(d).toFixed(1)} ${y(e).toFixed(1)}`).join("");
    return { line: l, area: `${l}L${W} ${H - PAD_B}L0 ${H - PAD_B}Z` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, total, lo, hi, H]);

  const hp = hover != null ? pts[hover] : null;
  const elevUnit = units === "imperial" ? "ft" : "m";
  const elev = (m: number) => Math.round(units === "imperial" ? m * 3.28084 : m);

  return (
    <figure className={cn("select-none", className)}>
      <div className="mb-1 flex items-baseline justify-between text-xs text-muted-foreground">
        <span>
          ↑ <strong className="font-display text-sm text-foreground">{elev(profile.gainM)} {elevUnit}</strong> · ↓{" "}
          <strong className="font-display text-sm text-foreground">{elev(profile.lossM)} {elevUnit}</strong>
        </span>
        <span>
          {hp
            ? `${formatDistance(hp[0], units)} · ${elev(hp[1])} ${elevUnit}`
            : `${elev(profile.minM)}–${elev(profile.maxM)} ${elevUnit}`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-28 w-full touch-none"
        role="img"
        aria-label={`Elevation profile: climbs ${profile.gainM} m, descends ${profile.lossM} m, highest point ${profile.maxM} m`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const d = ((e.clientX - r.left) / r.width) * total;
          let best = 0;
          for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i]![0] - d) < Math.abs(pts[best]![0] - d)) best = i;
          setHover(best);
          onHover?.(pts[best]![0]);
        }}
        onPointerLeave={() => {
          setHover(null);
          onHover?.(null);
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gradId})`} />
        <path d={line} fill="none" stroke="var(--primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {hp && (
          <>
            <line x1={x(hp[0])} x2={x(hp[0])} y1={PAD_T} y2={H - PAD_B} stroke="var(--foreground)" strokeOpacity="0.4" vectorEffect="non-scaling-stroke" />
            <circle cx={x(hp[0])} cy={y(hp[1])} r="4" fill="var(--primary)" stroke="var(--background)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </>
        )}
        <text x="2" y={H - 4} fontSize="11" fill="var(--muted-foreground)">0</text>
        <text x={W - 2} y={H - 4} fontSize="11" textAnchor="end" fill="var(--muted-foreground)">
          {formatDistance(total, units)}
        </text>
      </svg>
    </figure>
  );
}

import type { ElevationProfile } from "./types";

/**
 * Builds display stats from raw [distanceM, elevationM] samples.
 * Gain/loss use a hysteresis threshold so SRTM noise doesn't inflate totals.
 */
export function summarizeElevation(raw: [number, number | null][], thresholdM = 8, maxPoints = 400): ElevationProfile | null {
  const pts = raw.filter((p): p is [number, number] => p[1] != null && Number.isFinite(p[1]) && p[1] > -500);
  if (pts.length < 2) return null;

  let gain = 0, loss = 0, ref = pts[0]![1];
  for (const [, e] of pts) {
    if (e - ref >= thresholdM) {
      gain += e - ref;
      ref = e;
    } else if (ref - e >= thresholdM) {
      loss += ref - e;
      ref = e;
    }
  }

  const step = Math.max(1, Math.ceil(pts.length / maxPoints));
  const points = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(([d, e]) => [Math.round(d), Math.round(e)] as [number, number]);
  const elevs = pts.map((p) => p[1]);
  return {
    points,
    gainM: Math.round(gain),
    lossM: Math.round(loss),
    minM: Math.round(Math.min(...elevs)),
    maxM: Math.round(Math.max(...elevs)),
  };
}

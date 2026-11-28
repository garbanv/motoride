import { describe, expect, it } from "vitest";
import { TRACK, ackChunks, addFix, emptyTrack, pendingChunks, type TrackBuffer } from "@/lib/nav-engine";

const fix = (i: number, stepM = 20, extra: Partial<{ accuracy: number; t: number }> = {}) => ({
  lng: 10 + (i * stepM) / 76_000, // ~76 km per degree of longitude at 46.5° N
  lat: 46.5,
  accuracy: extra.accuracy ?? 8,
  timestamp: extra.t ?? 1_000_000 + i * 1000,
  altitude: 1200 + i,
});

describe("ride track recording", () => {
  it("thins points: keeps steps of ~15 m, drops jitter and bad fixes", () => {
    let b = emptyTrack();
    b = addFix(b, fix(0));
    b = addFix(b, fix(0.25)); // 5 m: dropped
    b = addFix(b, fix(1)); // 20 m: kept
    b = addFix(b, fix(2, 20, { accuracy: 120 })); // inaccurate: dropped
    b = addFix(b, { ...fix(1.2), timestamp: 1_000_000 + 30_000 }); // 4 m but 29 s later: kept
    expect(b.open).toHaveLength(3);
    expect(b.open[0]).toEqual([10, 46.5, 1200, 1_000_000]);
  });

  it("seals chunks that overlap by one point, and resends only what the server hasn't stored", () => {
    let b: TrackBuffer = emptyTrack();
    for (let i = 0; i < TRACK.chunkPoints + 10; i++) b = addFix(b, fix(i));
    expect(b.sealed).toHaveLength(1);
    expect(b.sealed[0]!.seq).toBe(0);
    expect(b.open[0]).toEqual(b.sealed[0]!.points.at(-1)); // continuity
    const sent = pendingChunks(b);
    expect(sent.map((c) => c.seq)).toEqual([0, 1]); // sealed + the open chunk under its future number
    b = ackChunks(b, sent);
    expect(b.sealed).toHaveLength(0);
    expect(pendingChunks(b).map((c) => c.seq)).toEqual([1]); // the open chunk keeps being sent until sealed
  });

  it("sends nothing until there is a line", () => {
    expect(pendingChunks(addFix(emptyTrack(), fix(0)))).toEqual([]);
  });
});

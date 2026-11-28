import { distance } from "./geo";
import type { Fix } from "./types";

/**
 * Ride recording: a thinned GPS track kept on the device and uploaded in chunks with the session
 * sync. Pure functions; the store owns the buffer and persists it with the local session.
 *
 * Chunks are numbered; each new chunk starts with the last point of the previous one, so the track
 * has no gaps. The open (still growing) chunk is re-sent under its future number and replaced on
 * the server until it is sealed; sealed chunks are dropped once the server has accepted them.
 */
export type TrackPoint = [lng: number, lat: number, altitude: number | null, t: number];
export type TrackChunk = { seq: number; points: TrackPoint[] };
export type TrackBuffer = { nextSeq: number; sealed: TrackChunk[]; open: TrackPoint[] };

export const TRACK = {
  /** Ignore fixes worse than this (meters). */
  maxAccuracy: 50,
  /** Keep a point after moving this far… */
  minStepM: 15,
  /** …or after this long, if it moved at all beyond GPS jitter. */
  maxGapMs: 20_000,
  jitterM: 3,
  chunkPoints: 300,
} as const;

export const emptyTrack = (): TrackBuffer => ({ nextSeq: 0, sealed: [], open: [] });

export function addFix(buf: TrackBuffer, fix: Fix & { altitude?: number | null }): TrackBuffer {
  if (!(fix.accuracy <= TRACK.maxAccuracy)) return buf;
  const last = buf.open.at(-1);
  if (last) {
    const d = distance([last[0], last[1]], [fix.lng, fix.lat]);
    const dt = fix.timestamp - last[3];
    if (dt <= 0) return buf;
    if (d < TRACK.minStepM && !(dt >= TRACK.maxGapMs && d >= TRACK.jitterM)) return buf;
  }
  const point: TrackPoint = [round(fix.lng, 6), round(fix.lat, 6), fix.altitude == null ? null : round(fix.altitude, 1), fix.timestamp];
  const open = [...buf.open, point];
  if (open.length < TRACK.chunkPoints) return { ...buf, open };
  return { nextSeq: buf.nextSeq + 1, sealed: [...buf.sealed, { seq: buf.nextSeq, points: open }], open: [point] };
}

/** What to upload now: every sealed chunk not yet accepted, plus the open chunk if it is a line. */
export function pendingChunks(buf: TrackBuffer): TrackChunk[] {
  return buf.open.length >= 2 ? [...buf.sealed, { seq: buf.nextSeq, points: buf.open }] : buf.sealed;
}

/** The server stored these chunks: forget the sealed ones (the open one keeps growing). */
export function ackChunks(buf: TrackBuffer, sent: TrackChunk[]): TrackBuffer {
  const done = new Set(sent.map((c) => c.seq));
  return { ...buf, sealed: buf.sealed.filter((c) => !done.has(c.seq)) };
}

function round(x: number, digits: number) {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
}

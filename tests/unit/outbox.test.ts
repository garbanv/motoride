import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushOutbox, outbox, sendOrQueue } from "@/lib/offline/outbox";

type Call = { url: string; method: string; body: string };
let calls: Call[] = [];
let responder: (c: Call) => Response | Promise<Response> = () => new Response("{}", { status: 200 });

beforeEach(async () => {
  calls = [];
  for (const it of await outbox.all()) await outbox.remove(it.id!);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const c = { url, method: String(init.method), body: String(init.body) };
    calls.push(c);
    return responder(c);
  });
});
afterEach(() => vi.unstubAllGlobals());

const offline = () => {
  responder = () => {
    throw new TypeError("Failed to fetch");
  };
};
const online = (status = 200) => {
  responder = () => new Response(JSON.stringify(status === 200 ? {} : { error: { message: "Changed elsewhere" } }), { status });
};
const item = (key: string, n: number) => ({ key, label: `Route ${key}`, url: `/api/routes/${key}`, method: "PUT" as const, body: JSON.stringify({ n, version: 3 }) });

describe("outbox", () => {
  it("queues when offline and sends in order when the connection returns", async () => {
    offline();
    expect((await sendOrQueue(item("a", 1))).queued).toBe(true);
    expect((await sendOrQueue(item("b", 1))).queued).toBe(true);
    expect((await outbox.all()).map((i) => i.key)).toEqual(["a", "b"]);

    online();
    const r = await flushOutbox();
    expect(r).toMatchObject({ sent: 2, conflicts: 0, offline: false });
    expect(calls.slice(-2).map((c) => c.url)).toEqual(["/api/routes/a", "/api/routes/b"]);
    expect(await outbox.all()).toEqual([]);
  });

  it("coalesces repeated saves of the same thing (only the latest is sent)", async () => {
    offline();
    await sendOrQueue(item("a", 1));
    await sendOrQueue(item("a", 2));
    await sendOrQueue(item("a", 3));
    const all = await outbox.all();
    expect(all).toHaveLength(1);
    expect(JSON.parse(all[0]!.body).n).toBe(3);
  });

  it("stops at the first network error and keeps the rest", async () => {
    offline();
    await outbox.enqueue(item("a", 1));
    await outbox.enqueue(item("b", 1));
    const r = await flushOutbox();
    expect(r.offline).toBe(true);
    expect(await outbox.all()).toHaveLength(2);
  });

  it("marks 409 as a conflict and other errors as failed, never silently dropping them", async () => {
    offline();
    await outbox.enqueue(item("a", 1));
    await outbox.enqueue(item("b", 1));
    responder = (c) => new Response(JSON.stringify({ error: { message: "nope" } }), { status: c.url.endsWith("/a") ? 409 : 422 });
    const r = await flushOutbox();
    expect(r).toMatchObject({ sent: 0, conflicts: 1, failed: 1 });
    const all = await outbox.all();
    expect(all.map((i) => i.status)).toEqual(["conflict", "failed"]);
    // A conflict isn't overwritten by a newer queued save; it waits for the rider.
    await outbox.enqueue(item("a", 2));
    expect((await outbox.all()).filter((i) => i.key === "a").map((i) => i.status).sort()).toEqual(["conflict", "pending"]);
  });
});

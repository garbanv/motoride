/**
 * Outbox: writes made without a connection, replayed in order when it returns.
 * Runs in pages and in the service worker (Background Sync), so it uses only fetch + IndexedDB.
 *
 *  - Items with the same `key` coalesce: only the latest snapshot of a thing is sent.
 *  - 409 → "conflict" (the server copy changed meanwhile): kept for the user to resolve.
 *  - other 4xx → "failed": kept with the error so nothing disappears silently.
 *  - network error → stop; try again later.
 */
import { OUTBOX_SYNC_TAG } from "./constants";
import { openDb, table } from "./db";

export type OutboxItem = {
  id?: number;
  /** Coalescing key, e.g. "route:<id>" or "nav:<sessionId>". */
  key: string;
  label: string;
  url: string;
  method: "PUT" | "POST" | "PATCH" | "DELETE";
  body: string;
  createdAt: number;
  attempts: number;
  status: "pending" | "conflict" | "failed";
  error?: string;
};

const items = table<OutboxItem, number>("outbox");
const CHANNEL = "motoride-outbox";

function notify() {
  try {
    const bc = new BroadcastChannel(CHANNEL);
    bc.postMessage({ type: "changed" });
    bc.close();
  } catch {}
}

export function onOutboxChange(fn: () => void): () => void {
  try {
    const bc = new BroadcastChannel(CHANNEL);
    bc.onmessage = () => fn();
    return () => bc.close();
  } catch {
    return () => {};
  }
}

export const outbox = {
  all: async () => (await items.all()).sort((a, b) => (a.id ?? 0) - (b.id ?? 0)),
  remove: async (id: number) => {
    await items.remove(id);
    notify();
  },
  async enqueue(item: Omit<OutboxItem, "id" | "createdAt" | "attempts" | "status">) {
    const d = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = d.transaction("outbox", "readwrite");
      const store = t.objectStore("outbox");
      const req = store.index("key").openCursor(IDBKeyRange.only(item.key));
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          // Replace older pending versions of the same thing (conflicts stay until resolved).
          if ((cur.value as OutboxItem).status === "pending") cur.delete();
          cur.continue();
        } else {
          store.add({ ...item, createdAt: Date.now(), attempts: 0, status: "pending" } satisfies OutboxItem);
        }
      };
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    notify();
    await requestBackgroundSync();
  },
};

let flushing: Promise<FlushResult> | null = null;
export type FlushResult = { sent: number; conflicts: number; failed: number; offline: boolean };

/** Send pending items in order. Safe to call concurrently (one flush at a time). */
export function flushOutbox(): Promise<FlushResult> {
  flushing ??= (async () => {
    const result: FlushResult = { sent: 0, conflicts: 0, failed: 0, offline: false };
    for (const it of await outbox.all()) {
      if (it.status !== "pending") continue;
      let res: Response;
      try {
        res = await fetch(it.url, {
          method: it.method,
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          credentials: "same-origin",
          body: it.body,
        });
      } catch {
        result.offline = true;
        break;
      }
      if (res.ok) {
        await items.remove(it.id!);
        result.sent += 1;
      } else {
        const msg = await res
          .json()
          .then((j: { error?: { message?: string } }) => j.error?.message)
          .catch(() => undefined);
        await items.put({ ...it, attempts: it.attempts + 1, status: res.status === 409 ? "conflict" : "failed", error: msg ?? `HTTP ${res.status}` });
        if (res.status === 409) result.conflicts += 1;
        else result.failed += 1;
      }
    }
    notify();
    return result;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Try to send now; if there's no connection, queue it. */
export async function sendOrQueue(item: Omit<OutboxItem, "id" | "createdAt" | "attempts" | "status">): Promise<{ queued: boolean; response?: Response }> {
  try {
    const response = await fetch(item.url, {
      method: item.method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      body: item.body,
    });
    return { queued: false, response };
  } catch {
    await outbox.enqueue(item);
    return { queued: true };
  }
}

/** Ask the browser to wake the service worker when connectivity returns (Chromium only). */
async function requestBackgroundSync() {
  try {
    // Works in a page (navigator.serviceWorker) and inside the service worker (self.registration).
    const g = globalThis as unknown as { registration?: ServiceWorkerRegistration; navigator?: { serviceWorker?: ServiceWorkerContainer } };
    const reg = g.registration ?? (g.navigator?.serviceWorker ? await g.navigator.serviceWorker.getRegistration() : undefined);
    const sync = (reg as (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }) | undefined)?.sync;
    await sync?.register(OUTBOX_SYNC_TAG);
  } catch {
    /* unsupported (Safari/Firefox): the page flushes on "online" and focus instead */
  }
}

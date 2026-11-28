/**
 * The on-device database (IndexedDB "motoride"). Works in pages and in the service worker
 * (no window/DOM access), so Background Sync can replay the outbox without an open tab.
 *
 * Stores:
 *  - navSessions    (key routeId)  in-progress rides — the local source of truth while riding
 *  - offlineRoutes  (key routeId)  routes downloaded for offline use (+ their map tile list)
 *  - outbox         (auto id)      writes waiting for a connection
 */
const DB_NAME = "motoride";
const DB_VERSION = 2;

export type StoreName = "navSessions" | "offlineRoutes" | "outbox";

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("navSessions")) d.createObjectStore("navSessions", { keyPath: "routeId" });
      if (!d.objectStoreNames.contains("offlineRoutes")) d.createObjectStore("offlineRoutes", { keyPath: "routeId" });
      if (!d.objectStoreNames.contains("outbox")) {
        const o = d.createObjectStore("outbox", { keyPath: "id", autoIncrement: true });
        o.createIndex("key", "key", { unique: false });
      }
    };
    req.onsuccess = () => {
      // Another tab upgrading the schema: close so it can proceed.
      req.result.onversionchange = () => {
        req.result.close();
        dbPromise = null;
      };
      resolve(req.result);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** Simple typed table helper; read failures resolve to "nothing" rather than throwing. */
export function table<T, K extends IDBValidKey = string>(store: StoreName) {
  return {
    get: (key: K) => tx<T | undefined>(store, "readonly", (s) => s.get(key)).catch(() => undefined),
    all: () => tx<T[]>(store, "readonly", (s) => s.getAll()).catch(() => [] as T[]),
    put: (value: T) => tx<IDBValidKey>(store, "readwrite", (s) => s.put(value)),
    remove: (key: K) => tx<undefined>(store, "readwrite", (s) => s.delete(key)),
  };
}

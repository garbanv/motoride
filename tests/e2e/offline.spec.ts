import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { register } from "./helpers";

/**
 * Phase 5. Scenario 5: connectivity is lost during a ride — the route, progress and map keep
 * working from what's on the device, and progress syncs when the connection returns.
 */
const FIXTURE = path.join(__dirname, "../fixtures/gpx/catalunya-montseny.gpx");

async function createAndSave(page: Page) {
  await register(page);
  await page.waitForFunction(async () => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
  await page.goto("/routes/new");
  await page.getByTestId("gpx-input").setInputFiles(FIXTURE);
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();
  const id = page.url().split("/").at(-2)!;
  await page.goto(`/routes/${id}`);
  await page.getByRole("button", { name: "Save offline" }).click();
  await expect(page.getByRole("button", { name: /Offline ·/ })).toBeVisible({ timeout: 120_000 });
  return id;
}

/**
 * Tile requests that genuinely failed (cancelled requests — the map drops tiles when the camera
 * moves — don't count). Tiles at the far edge of the tilted view may legitimately be outside the
 * downloaded corridor; `assertDownloadedTilesServed` checks only tiles we planned to save.
 */
function trackTiles(page: Page) {
  const misses: string[] = [];
  let served = 0;
  page.on("response", (r) => {
    if (!r.url().includes("/tiles/")) return;
    if (r.ok()) served += 1;
    else misses.push(new URL(r.url()).pathname);
  });
  page.on("requestfailed", (r) => {
    if (r.url().includes("/tiles/") && !/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) misses.push(new URL(r.url()).pathname);
  });
  return { misses, served: () => served };
}

async function assertDownloadedTilesServed(page: Page, misses: string[]) {
  const planned: string[] = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open("motoride");
      r.onsuccess = () => res(r.result);
    });
    return new Promise((res) => {
      const q = db.transaction("offlineRoutes").objectStore("offlineRoutes").getAll();
      q.onsuccess = () => res((q.result as { urls: string[] }[]).flatMap((r) => r.urls));
    });
  });
  const plannedSet = new Set(planned);
  expect(planned.length).toBeGreaterThan(100);
  expect(misses.filter((m) => plannedSet.has(m))).toEqual([]);
}

test.describe.configure({ timeout: 300_000 });

test("Scenario 5 — connectivity lost mid-ride: route, progress and map keep working, then sync", async ({ page, context }) => {
  const id = await createAndSave(page);
  await page.goto(`/navigate/${id}?sim=route&speed=200`);
  await page.getByRole("button", { name: "Start ride" }).click();
  await page.waitForTimeout(1500);

  await context.setOffline(true);
  const tiles = trackTiles(page);

  // The ride carries on with no network: via passed, stop detected and held.
  await expect(page.getByText("At food stop")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Continue ride" }).click();
  await expect(page.getByText("Ride complete")).toBeVisible({ timeout: 150_000 });
  expect(tiles.served()).toBeGreaterThan(0);
  await assertDownloadedTilesServed(page, tiles.misses);

  // Progress is on the device…
  const local = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open("motoride");
      r.onsuccess = () => res(r.result);
    });
    const get = <T,>(store: string) =>
      new Promise<T[]>((res) => {
        const q = db.transaction(store).objectStore(store).getAll();
        q.onsuccess = () => res(q.result as T[]);
      });
    const [sessions, out] = await Promise.all([get<{ sessionId: string; state: { status: string } }>("navSessions"), get<{ key: string }>("outbox")]);
    return { sessionId: sessions[0]?.sessionId, status: sessions[0]?.state.status, queued: out.map((o) => o.key) };
  });
  expect(local.status).toBe("ROUTE_COMPLETED");
  expect(local.queued).toContain(`nav:${local.sessionId}`);

  // …and reaches the server once we're back online.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect
    .poll(async () => (await (await page.request.get(`/api/navigation/sessions/${local.sessionId}`)).json()).session?.engineState, { timeout: 30_000 })
    .toBe("ROUTE_COMPLETED");
});

test("cold start with no network: open saved routes and ride from the device", async ({ page, context }) => {
  const id = await createAndSave(page);
  await context.setOffline(true);
  const tiles = trackTiles(page);

  await page.goto("/saved");
  await expect(page.getByText("You're offline")).toBeVisible();
  await expect(page.getByRole("heading", { name: "E2E Montseny loop" })).toBeVisible();
  await page.goto(`/ride?route=${id}&sim=route&speed=200`);
  await page.getByRole("button", { name: "Start ride" }).click();
  await expect(page.getByText("At food stop")).toBeVisible({ timeout: 120_000 });
  expect(tiles.served()).toBeGreaterThan(0);
  await assertDownloadedTilesServed(page, tiles.misses);

  // A route that isn't saved explains itself instead of failing.
  await page.goto("/ride?route=00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("heading", { name: "Route not on this device" })).toBeVisible();
});

test("editing offline: the change is kept on the device and synced when back online", async ({ page, context }) => {
  const id = await createAndSave(page);
  await page.goto(`/routes/${id}/edit`);
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });

  await context.setOffline(true);
  const name = page.getByRole("textbox", { name: "Route name" });
  await name.fill("Renamed while offline");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved on this device")).toBeVisible();

  await context.setOffline(false);
  await page.goto("/dashboard");
  await expect
    .poll(async () => (await (await page.request.get(`/api/routes/${id}`)).json()).route.name, { timeout: 30_000 })
    .toBe("Renamed while offline");
});

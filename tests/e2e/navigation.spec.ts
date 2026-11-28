import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { register } from "./helpers";

/**
 * Phase 3: navigation with the built-in simulator (?sim=…) on a real Valhalla route.
 * Screenshots go to test-results/nav-*.png for visual review.
 */
const FIXTURE = path.join(__dirname, "../fixtures/gpx/catalunya-montseny.gpx");
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/nav-${name}.png` });

async function createRoute(page: Page) {
  await register(page);
  await page.goto("/routes/new");
  await page.getByTestId("gpx-input").setInputFiles(FIXTURE);
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();
  return page.url().split("/").at(-2)!;
}

test.describe.configure({ timeout: 240_000 });

test("ride: vias pass silently, the stop waits for the rider, the ride completes", async ({ page }) => {
  const id = await createRoute(page);
  await page.goto(`/routes/${id}`);
  await page.getByRole("link", { name: "Ride", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/navigate/${id}$`));
  await page.goto(`/navigate/${id}?sim=route&speed=200`);
  await expect(page.getByText("2 via points")).toBeVisible({ timeout: 60_000 });
  await shot(page, "1-prestart");

  await page.getByRole("button", { name: "Start ride" }).click();
  await expect(page.getByText(/Simulated ride/)).toBeVisible();

  // Coll Formic (VIA) is passed without any prompt; the lunch stop at Viladrau waits.
  await expect(page.getByRole("alertdialog", { name: "Arrived at stop" }).or(page.getByText("At food stop"))).toBeVisible({ timeout: 90_000 });
  await shot(page, "2-stop");
  await expect(page.getByText("At food stop")).toBeVisible({ timeout: 30_000 }); // dwell → stopped
  await expect(page.getByText("VILADRAU", { exact: false }).first()).toBeVisible();

  // The stop holds the ride until the rider continues.
  await page.waitForTimeout(1500);
  await expect(page.getByText("At food stop")).toBeVisible();
  await page.getByRole("button", { name: "Continue ride" }).click();
  await page.waitForTimeout(800);
  await shot(page, "3-riding");

  await expect(page.getByText("Ride complete")).toBeVisible({ timeout: 120_000 });
  await shot(page, "4-complete");

  // Server has the full per-waypoint history.
  const sessions = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open("motoride");
      r.onsuccess = () => res(r.result);
    });
    return new Promise<{ status: string; log: string[] }>((res) => {
      const q = db.transaction("navSessions").objectStore("navSessions").getAll();
      q.onsuccess = () => res({ status: q.result[0]?.state.status, log: q.result[0]?.state.eventLog.map((e: { e: string }) => e.e) });
    });
  });
  expect(sessions.status).toBe("ROUTE_COMPLETED");
  expect(sessions.log).toEqual(expect.arrayContaining(["PASSED 1", "ARRIVED 2", "CONFIRM_DEPARTURE", "PASSED 3", "ROUTE_COMPLETED"]));
  expect(sessions.log.indexOf("PASSED 1")).toBeLessThan(sessions.log.indexOf("ARRIVED 2"));

  // Done opens the ride summary: recorded track, how each waypoint completed, GPX export.
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/rides\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Completed").first()).toBeVisible();
  await expect(page.getByText("Confirmed by you")).toBeVisible(); // the stop
  await expect(page.getByText(/Passed (on the line|nearby)/).first()).toBeVisible(); // the vias
  const gpx = await page.request.get(page.url().replace("/rides/", "/api/rides/") + "/gpx");
  expect(gpx.ok()).toBe(true);
  expect((await gpx.text()).match(/<trkpt /g)?.length ?? 0).toBeGreaterThan(20);
  await shot(page, "6-ride-summary");
  await page.goto("/rides");
  await expect(page.getByRole("link", { name: /E2E Montseny loop/ }).first()).toBeVisible();
});

test("detour: off-route is detected, rerouted to the next waypoint, and the ride recovers", async ({ page }) => {
  const id = await createRoute(page);
  const reroutes: { to: { lat: number; lng: number } }[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/routing/reroute")) reroutes.push(r.postDataJSON());
  });
  await page.goto(`/navigate/${id}?sim=detour&speed=200`);
  await page.getByRole("button", { name: "Start ride" }).click();
  // Get past the lunch stop quickly.
  await expect(page.getByRole("button", { name: "I've arrived" }).or(page.getByRole("button", { name: "Continue ride" }))).toBeVisible({ timeout: 90_000 });
  const arrived = page.getByRole("button", { name: "I've arrived" });
  if (await arrived.isVisible()) await arrived.click();
  await page.getByRole("button", { name: "Continue ride" }).click();

  await expect(page.getByText("Off route")).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(400);
  await shot(page, "5-off-route");
  await expect(page.getByText("Off route")).toBeHidden({ timeout: 90_000 });
  await expect(page.getByText("Ride complete")).toBeVisible({ timeout: 120_000 });

  expect(reroutes.length).toBeGreaterThanOrEqual(1);
  // Rerouted towards Vic (the next unfinished waypoint), never back to a passed via.
  for (const r of reroutes) expect(r.to.lat).toBeCloseTo(41.9303, 1);
});

test("pause and resume survive a reload", async ({ page }) => {
  const id = await createRoute(page);
  await page.goto(`/navigate/${id}?sim=route&speed=100`);
  await page.getByRole("button", { name: "Start ride" }).click();
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "Pause" }).click();
  const before = await page.getByText("Remaining").locator("..").innerText();

  await page.reload();
  await expect(page.getByText("Ride in progress")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible(); // restored as paused
  expect(await page.getByText("Remaining").locator("..").innerText()).toBe(before);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
});

import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { field, register } from "./helpers";

/**
 * Phase 2 exit criterion: build a 5-waypoint route with VIAs and STOPs, save, reopen,
 * export GPX and re-import identically. Needs Valhalla (docker compose) with the Alps extract.
 */
const FIXTURE = path.join(__dirname, "../fixtures/gpx/catalunya-montseny.gpx");
const EXPECTED = [
  ["Sant Celoni", "START"],
  ["Coll Formic", "VIA"],
  ["Viladrau", "STOP"],
  ["Espinelves", "VIA"],
  ["Vic", "DESTINATION"],
];

/** On phones the timeline lives in a collapsible bottom sheet; open it like a rider would. */
async function openPanel(page: Page) {
  const expand = page.getByRole("button", { name: "Expand route panel" });
  if (await expand.isVisible()) await expand.click();
}

async function timelineRows(page: Page) {
  await openPanel(page);
  const items = page.getByRole("list", { name: "Route points" }).getByRole("listitem");
  const n = await items.count();
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) {
    const text = (await items.nth(i).innerText()).replace(/\s+/g, " ");
    rows.push([text, (await items.nth(i).getAttribute("data-waypoint-type")) ?? "?"]);
  }
  return rows;
}

async function importGpx(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByTestId("gpx-input").setInputFiles(file);
  // The route is calculated by Valhalla; wait for the distance to appear.
  // (the desktop panel's copy is hidden on phones; use whichever summary is visible)
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
}

test.describe.configure({ timeout: 120_000 });

test("plan → save → reopen → export GPX → re-import", async ({ page }) => {
  await register(page);
  await page.goto("/routes/new");
  await importGpx(page, FIXTURE);

  const rows = await timelineRows(page);
  expect(rows.map(([t, type]) => [EXPECTED.find(([n]) => t.includes(n))?.[0], type])).toEqual(EXPECTED);
  await expect(page.getByRole("textbox", { name: "Route name" })).toHaveValue("E2E Montseny loop");

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();
  await expect(page).toHaveURL(/\/routes\/[0-9a-f-]{36}\/edit$/);
  const id = page.url().split("/").at(-2)!;

  // Reopen: details page shows the same plan; stop metadata survived.
  await page.goto(`/routes/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/E2E Montseny loop/i);
  await expect(page.getByText("Lunch by the gate").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("1 h stop")).toBeVisible();

  // Export GPX and re-import it into a fresh plan.
  const gpx = await (await page.request.get(`/api/routes/${id}/gpx`)).text();
  expect(gpx).toContain("<trk>");
  await page.goto("/routes/new");
  await importGpx(page, { name: "export.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
  const again = await timelineRows(page);
  expect(again.map(([, type]) => type)).toEqual(EXPECTED.map(([, t]) => t));
  await openPanel(page);
  for (const [name] of EXPECTED) await expect(page.getByRole("list", { name: "Route points" })).toContainText(name!);
});

test("editing: switch a via to a stop, save, and the version advances", async ({ page }) => {
  await register(page);
  await page.goto("/routes/new");
  await importGpx(page, FIXTURE);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();
  const id = page.url().split("/").at(-2)!;

  await page.reload();
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await openPanel(page);
  await page.getByRole("button", { name: "Make Espinelves a stop" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();

  const res = await page.request.get(`/api/routes/${id}`);
  const { route } = await res.json();
  expect(route.version).toBe(2);
  expect(route.waypoints.map((w: { type: string }) => w.type)).toEqual(["START", "VIA", "STOP", "STOP", "DESTINATION"]);
});

test("manage: archive, search and duplicate another rider's public route", async ({ page }) => {
  await register(page);
  // Authenticated GET endpoints must run per request (never prerendered at build time).
  const cols = await page.request.get("/api/collections");
  expect(cols.status()).toBe(200);
  expect(await cols.json()).toEqual({ collections: [] });
  // Public seeded route by another rider.
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Gardesana/ }).click();
  await page.getByRole("button", { name: "Save a copy" }).click();
  await expect(page.getByText("Saved to your routes")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" }).or(page.getByRole("link", { name: "Edit" }))).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByText("Route archived")).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByText("No routes yet").filter({ visible: true })).toBeVisible();
  await page.goto("/dashboard?archived=true");
  await expect(page.getByRole("link", { name: /Gardesana/ })).toBeVisible();

  await page.goto("/dashboard?archived=true&q=riva");
  await expect(page.getByRole("link", { name: /Gardesana/ })).toBeVisible();
  void field;
});

import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { field, PASSWORD, register } from "./helpers";

const FIXTURE = path.join(__dirname, "../fixtures/gpx/catalunya-montseny.gpx");

async function createRoute(page: Page, name: string) {
  await page.goto("/routes/new");
  await page.getByTestId("gpx-input").setInputFiles(FIXTURE);
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("textbox", { name: "Route name" }).fill(name);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible();
  return page.url().split("/").at(-2)!;
}

async function newRider(browser: Browser) {
  const ctx = await browser.newContext({ ...(test.info().project.use as object) });
  const page = await ctx.newPage();
  const user = await register(page);
  return { ctx, page, user };
}

test.describe.configure({ timeout: 180_000 });

test("Scenario 6 — another rider's public route: discover, inspect, duplicate (original untouched)", async ({ browser }) => {
  const a = await newRider(browser);
  const name = `E2E Public ${Date.now().toString(36)}`;
  const id = await createRoute(a.page, name);
  await a.page.goto(`/routes/${id}`);
  await a.page.getByRole("button", { name: "Share" }).click();
  await a.page.getByRole("radio", { name: /Public/ }).click();
  await expect(a.page.getByRole("radio", { name: /Public/ })).toBeChecked();
  await a.page.keyboard.press("Escape");

  const b = await newRider(browser);
  await b.page.goto("/explore");
  await b.page.getByRole("searchbox", { name: "Search public routes" }).fill(name);
  await b.page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(b.page).toHaveURL(new RegExp(`/routes/${id}$`));

  // Inspect: waypoints with their types, distance, duration, geometry on the map.
  await expect(b.page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(name, "i"));
  for (const wp of ["Sant Celoni", "Coll Formic", "Viladrau", "Espinelves", "Vic"]) await expect(b.page.getByText(wp, { exact: true }).first()).toBeVisible();
  await expect(b.page.getByText("Stop", { exact: true }).first()).toBeVisible();
  await expect(b.page.getByText("Via", { exact: true }).first()).toBeVisible();
  await expect(b.page.getByText("Distance")).toBeVisible();
  await expect(b.page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(b.page.getByRole("button", { name: "Share" })).toHaveCount(0); // not the owner

  // The owner's public profile lists the route.
  await b.page.getByRole("link", { name: a.user.displayName }).click();
  await expect(b.page).toHaveURL(new RegExp(`/u/${a.user.username}$`));
  await expect(b.page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(a.user.displayName, "i"));
  await expect(b.page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  await b.page.goto(`/routes/${id}`);

  await b.page.getByRole("button", { name: "Save a copy" }).click();
  await expect(b.page.getByText("Saved to your routes")).toBeVisible();
  await expect(b.page).not.toHaveURL(new RegExp(`/routes/${id}$`));
  const copyId = b.page.url().split("/").at(-1)!;
  const copy = await (await b.page.request.get(`/api/routes/${copyId}`)).json();
  expect(copy.route).toMatchObject({ visibility: "private", sourceRouteId: id, name });

  // The original is unchanged and still owned by A.
  const orig = await (await a.page.request.get(`/api/routes/${id}`)).json();
  expect(orig.route).toMatchObject({ version: 1, visibility: "public", name });
  expect(orig.route.ownerUsername).toBe(a.user.username);

  await a.ctx.close();
  await b.ctx.close();
});

test("share link: a private route opened by link, copy after sign-in, revoke turns it off", async ({ browser }) => {
  const a = await newRider(browser);
  const id = await createRoute(a.page, "E2E Private link");
  await a.page.goto(`/routes/${id}`);
  await a.page.getByRole("button", { name: "Share" }).click();
  await a.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await a.page.getByRole("button", { name: "Create link" }).click();
  const linkText = await a.page.getByRole("list", { name: "Active share links" }).getByText(/\/s\//).first().innerText();
  const token = linkText.replace("/s/", "").trim();

  // Signed out: can view, must sign in to copy.
  const anon = await browser.newContext({ ...(test.info().project.use as object) });
  const ap = await anon.newPage();
  await ap.goto(`/s/${token}`);
  await expect(ap.getByRole("heading", { level: 1 })).toHaveText(/E2E Private link/i);
  await expect(ap.getByText("Viladrau", { exact: true }).first()).toBeVisible();
  await ap.getByRole("link", { name: "Sign in to save a copy" }).click();
  await expect(ap).toHaveURL(/\/login\?next=%2Fs%2F/);

  // A registered rider signs in and copies it.
  const b = await newRider(browser);
  await b.page.goto(`/s/${token}`);
  await b.page.getByRole("button", { name: "Save to my routes" }).click();
  await expect(b.page.getByText("Saved to your routes")).toBeVisible();

  // Revoke → link stops working.
  await a.page.getByRole("button", { name: "Revoke link" }).click();
  await expect(a.page.getByText("Link revoked")).toBeVisible();
  await ap.goto(`/s/${token}`);
  await expect(ap.getByRole("heading", { name: "Link not available" })).toBeVisible();

  void field;
  void PASSWORD;
  await anon.close();
  await a.ctx.close();
  await b.ctx.close();
});

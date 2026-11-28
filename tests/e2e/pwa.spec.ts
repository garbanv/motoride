import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test("manifest is installable-shaped", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBeTruthy();
  const m = await res.json();
  expect(m).toMatchObject({ display: "standalone", start_url: "/dashboard", short_name: "MotoRide" });
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  for (const icon of m.icons) expect((await request.get(icon.src)).ok()).toBeTruthy();
});

test("service worker registers, and pages degrade gracefully offline", async ({ page, context }) => {
  await register(page);

  // Wait until the app is installed for offline use: the worker is active and controls a
  // *settled* page (the very first install can still be running right after sign-up).
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state === "activated" && !!navigator.serviceWorker.controller;
  }, undefined, { timeout: 30_000 });

  // Visit a page while online so it gets cached.
  const first = await page.goto("/settings");
  expect(first?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => !!(await caches.match("/settings"))), { timeout: 10_000 })
    .toBe(true);

  await context.setOffline(true);

  // A page never visited → precached offline fallback.
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "No signal" })).toBeVisible();

  // Previously visited page still renders its shell from cache.
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // API is never served from cache.
  const apiStatus = await page.evaluate(() => fetch("/api/me").then((r) => r.status, () => "network-error"));
  expect(apiStatus).toBe("network-error");

  await context.setOffline(false);
});

test("sign-out clears cached authenticated pages", async ({ page, context }) => {
  await register(page);
  await page.waitForFunction(async () => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);

  // /login itself may be cached again afterwards; no authenticated page may remain.
  const cachedUrls = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 500));
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith("pages")) continue;
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cachedUrls.filter((p) => /^\/(dashboard|settings|routes)/.test(p))).toEqual([]);
  void context;
});

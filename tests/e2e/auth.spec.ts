import { expect, test } from "@playwright/test";
import { field, latestMailTo, PASSWORD, register } from "./helpers";

test("register → dashboard → sign out → protected redirect → sign in", async ({ page }) => {
  const u = await register(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/ride on/i);
  await expect(page.getByText("No routes yet").filter({ visible: true })).toBeVisible();

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings/);

  await field(page, "Email or username").fill(u.username);
  await field(page, "Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toContainText("Incorrect");

  await field(page, "Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(field(page, "Display name")).toHaveValue(u.displayName);
});

test("password recovery via emailed link", async ({ page, context }) => {
  const u = await register(page);
  await context.clearCookies();

  await page.goto("/forgot-password");
  await field(page, "Email").fill(u.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("reset link is on its way")).toBeVisible();

  const text = await latestMailTo(u.email);
  const link = text.match(/https?:\/\/\S+reset-password\?token=\S+/)![0];
  await page.goto(link);
  await field(page, "New password").fill("a-brand-new-password");
  await field(page, "Confirm password").fill("a-brand-new-password");
  await page.getByRole("button", { name: /set password/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // The link is single-use.
  await context.clearCookies();
  await page.goto(link);
  await field(page, "New password").fill("yet-another-password");
  await field(page, "Confirm password").fill("yet-another-password");
  await page.getByRole("button", { name: /set password/i }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toContainText(/invalid or has expired/);
});

test("preferences persist across reloads", async ({ page }) => {
  await register(page);
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Riding" }).click();
  await field(page, "Units").click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/me/preferences") && r.request().method() === "PATCH");
  await page.getByRole("option", { name: "Miles" }).click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await page.getByRole("tab", { name: "Riding" }).click();
  await expect(field(page, "Units")).toContainText("Miles");
});

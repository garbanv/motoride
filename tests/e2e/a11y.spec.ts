import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { register } from "./helpers";

/**
 * Phase 6 accessibility gate:
 * - axe (WCAG 2.1 A/AA) on every main screen, in the dark theme and in sunlight (light) mode;
 * - navigation mode: every control is at least 56 px tall and wide enough to hit with a glove.
 */
const FIXTURE = path.join(__dirname, "../fixtures/gpx/catalunya-montseny.gpx");
const THEMES = ["dark", "light"] as const;

async function audit(page: Page, label: string) {
  // Let streamed content and the map settle; maplibre's canvas is decorative for axe purposes.
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude(".maplibregl-canvas")
    .analyze();
  const problems = result.violations.map(
    (v) => `${label} · ${v.id} (${v.impact}): ${v.help}\n${v.nodes.slice(0, 4).map((n) => `    ${n.target.join(" ")} — ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`).join("\n")}`,
  );
  return problems;
}

async function presetTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.addInitScript((t) => window.localStorage.setItem("theme", t), theme);
}

test.describe.configure({ timeout: 240_000 });

test("signed-out screens pass axe in both themes", async ({ browser }) => {
  const problems: string[] = [];
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ ...test.info().project.use });
    const page = await ctx.newPage();
    await presetTheme(page, theme);
    for (const url of ["/", "/login", "/register", "/forgot-password", "/offline"]) {
      await page.goto(url);
      problems.push(...(await audit(page, `${theme} ${url}`)));
    }
    await ctx.close();
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

test("signed-in screens pass axe in both themes; navigation controls are glove-sized", async ({ page }) => {
  await register(page);
  await page.goto("/routes/new");
  await page.getByTestId("gpx-input").setInputFiles(FIXTURE);
  await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  const problems: string[] = [];
  problems.push(...(await audit(page, "dark /routes/new")));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Route saved")).toBeVisible({ timeout: 30_000 });
  const id = page.url().split("/").at(-2)!;

  for (const theme of THEMES) {
    await page.evaluate((t) => window.localStorage.setItem("theme", t), theme);
    for (const url of ["/dashboard", `/routes/${id}`, `/routes/${id}/edit`, "/explore", "/settings", "/saved", `/navigate/${id}`]) {
      await page.goto(url);
      if (url.startsWith("/routes/") && url.endsWith("/edit")) {
        await expect(page.getByTitle("distance").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
      }
      problems.push(...(await audit(page, `${theme} ${url}`)));
    }
  }

  // Navigation mode, riding (simulated): audit and measure every control.
  await page.goto(`/navigate/${id}?sim=route&speed=20`);
  await page.getByRole("button", { name: "Start ride" }).click();
  await expect(page.getByText(/Simulated ride/)).toBeVisible();
  await page.waitForTimeout(1500);
  problems.push(...(await audit(page, "light /navigate (riding)")));
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a[href], [role=button]")]
      .filter((el) => !el.closest(".maplibregl-ctrl-attrib") && el.offsetParent !== null)
      .map((el) => ({ name: el.getAttribute("aria-label") || el.textContent?.trim() || el.outerHTML.slice(0, 60), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.height < 56 || r.width < 56))
      .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  expect(problems, problems.join("\n")).toEqual([]);
  expect(small, `navigation controls under 56 px: ${small.join(", ")}`).toEqual([]);
});

import { defineConfig, devices } from "@playwright/test";

const PORT = 3002;
const BASE_URL = `http://localhost:${PORT}`;

/**
 * E2E against the production build (service worker enabled).
 * Requires: docker compose up -d, npm run db:migrate, npm run build.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  retries: 0,
  reporter: [["list"]],
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `${BASE_URL}/offline`,
    reuseExistingServer: false,
    timeout: 120_000,
    // No worldwide routing fallback in tests: every test route must stay on the local engine.
    env: { APP_URL: BASE_URL, RATE_LIMIT_REGISTER_PER_HOUR: "1000", VALHALLA_FALLBACK_URL: "" },
  },
});

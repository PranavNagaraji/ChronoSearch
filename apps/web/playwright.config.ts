import { defineConfig, devices } from "@playwright/test";

// Browser tests run against a production build. Every request to the API
// origin below is intercepted by tests/e2e/mockApi.ts, so no backend,
// database or model is needed.
export const MOCK_API = "http://127.0.0.1:4010";
const PORT = 3100;

// Locally, use the installed Chrome; in CI, the browser Playwright installs.
const channel = process.env.CI ? undefined : "chrome";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    timezoneId: "UTC",
    locale: "en-GB",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel, viewport: { width: 1440, height: 900 } },
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], channel },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: {
    command: `npx next build && npx next start --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: { NEXT_PUBLIC_API_URL: MOCK_API, NEXT_DIST_DIR: ".next-e2e" },
  },
});

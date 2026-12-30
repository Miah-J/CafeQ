import { defineConfig, devices } from "@playwright/test";

if (!process.env.DATABASE_URL?.includes(":3502/")) {
  throw new Error("Start the browser tests with: npm run test:e2e");
}

const demo = process.env.DEMO_MODE === "true";

export default defineConfig({
  testDir: demo ? "./e2e/demo" : "./e2e",
  testIgnore: demo ? undefined : "demo/**",
  // The demo opens a menu of its own.
  globalSetup: demo ? undefined : "./e2e/global-setup.ts",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  // Pages ask for news every 2 to 15 seconds, and M-Pesa takes 3 to answer.
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:3500",
    locale: "en-GB",
    timezoneId: "Africa/Nairobi",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      name: "API",
      command: "node dist/main",
      cwd: "../backend",
      env: { NODE_ENV: "test" },
      url: "http://localhost:3501/menus/active",
    },
    {
      name: "Web",
      command: "node node_modules/next/dist/bin/next start -p 3500",
      url: "http://localhost:3500",
    },
  ],
});

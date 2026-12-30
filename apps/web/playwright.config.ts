import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig, devices } from "@playwright/test";

loadEnv({ path: path.resolve(__dirname, "../../.env"), quiet: true });

const testDb = process.env.TEST_MONGODB_URI;
if (!testDb || !/peopleos_test/.test(testDb)) {
  throw new Error("E2E needs TEST_MONGODB_URI pointing at peopleos_test (it wipes that database).");
}

export const E2E = { api: 4100, web: 3100 };

/**
 * End-to-end tests run the real API and web app against the isolated `peopleos_test` database,
 * on ports that do not collide with the development stack. The API must be built first
 * (`pnpm --filter @peopleos/api build`).
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${E2E.web}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Uses the Chrome already installed on the machine; no browser download needed.
    channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome",
    // A fake camera, so the selfie step can be tested without hardware or a permission prompt.
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome" } }],
  webServer: [
    {
      command: "node dist/main.js",
      cwd: path.resolve(__dirname, "../api"),
      url: `http://localhost:${E2E.api}/api/health/ready`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: "test",
        API_PORT: String(E2E.api),
        WEB_ORIGIN: `http://localhost:${E2E.web}`,
        MONGODB_URI: testDb,
        LOG_LEVEL: "warn",
        PUNCH_LOCK_SECONDS: "30",
        RATE_LIMIT_PER_MINUTE: "100000",
        LOGIN_RATE_LIMIT_PER_MINUTE: "100000",
      },
    },
    {
      command: `pnpm exec next dev -p ${E2E.web}`,
      cwd: __dirname,
      url: `http://localhost:${E2E.web}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { API_INTERNAL_URL: `http://localhost:${E2E.api}` },
    },
  ],
});

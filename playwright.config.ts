import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Set E2E_PORT to run suites from two worktrees at the same time. The default
// matches the historical value; each port gets its own data directory.
const port = Number(process.env.E2E_PORT || 5199);
const dataDir = path.resolve("test-results", `e2e-data-${port}`);
const outputDir = path.resolve("test-results", `e2e-output-${port}`);
const reportDir = path.resolve("playwright-report", `port-${port}`);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  outputDir,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: reportDir }]]
    : [["list"], ["html", { open: "never", outputFolder: reportDir }]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    acceptDownloads: true,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node node_modules/tsx/dist/cli.mjs scripts/e2e-server.ts`,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      E2E_PORT: String(port),
      E2E_DATA_DIR: dataDir,
    },
  },
});

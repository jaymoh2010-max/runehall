import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Visual regression baselines for CSS refactors (`npm run visual`). Not part
 * of `npm run e2e`: screenshots depend on the OS font renderer, so baselines
 * are stored per platform and compared on the machine that made them.
 * Update them deliberately with `npm run visual:update`.
 */
const port = Number(process.env.E2E_PORT || 5199) + 1;
const dataDir = path.resolve("test-results", `visual-data-${port}`);

export default defineConfig({
  testDir: "./tests/visual",
  fullyParallel: false,
  workers: 1,
  outputDir: path.resolve("test-results", `visual-output-${port}`),
  reporter: [["list"]],
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      // Allow a handful of anti-aliasing pixels; real CSS regressions move far
      // more. Set VISUAL_MAX_DIFF_PIXELS=0 to demand an exact match.
      maxDiffPixels: Number(process.env.VISUAL_MAX_DIFF_PIXELS ?? 60),
    },
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "off",
    screenshot: "off",
    video: "off",
    colorScheme: "dark",
    locale: "en-US",
    timezoneId: "UTC",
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

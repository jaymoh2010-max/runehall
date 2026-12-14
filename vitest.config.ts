import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Reading and validating the full compendium can take several seconds on
    // slower disks; the old 5s default produced flaky timeouts.
    testTimeout: 60_000,
    // Server modules apply the full migration chain on import, which can take
    // longer than the 10s default on Windows with disk contention.
    hookTimeout: 30_000,
    // Avoid one fork per test file on high-core Windows machines; spawning
    // every file at once can exhaust process resources before tests run.
    maxWorkers: 4,
    // Never let a unit test import the real development/production database.
    setupFiles: ["tests/setup-env.ts"],
  },
});

import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { databasePath } from "../src/server/db";

describe("unit-test data isolation", () => {
  it("opens a temporary database instead of the repository data directory", () => {
    const resolved = path.resolve(databasePath);
    expect(resolved.startsWith(path.resolve(os.tmpdir()))).toBe(true);
    expect(resolved).not.toBe(path.resolve("data/runehall.db"));
  });
});

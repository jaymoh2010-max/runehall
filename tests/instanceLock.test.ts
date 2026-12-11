import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acquireInstanceLock,
  INSTANCE_LOCK_FILE,
  isProcessAlive,
  readInstanceLock,
  releaseInstanceLock,
} from "../src/server/instanceLock";

describe("single-instance data-directory lock", () => {
  let dir: string;
  let lockPath: string | null = null;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-lock-"));
    process.env.INSTANCE_LOCK = "on";
  });

  afterEach(() => {
    releaseInstanceLock(lockPath);
    lockPath = null;
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.INSTANCE_LOCK;
  });

  it("refuses a second live instance on the same data directory", () => {
    lockPath = acquireInstanceLock({ dir });
    expect(lockPath).toBe(path.join(dir, INSTANCE_LOCK_FILE));
    expect(readInstanceLock(lockPath!)?.pid).toBe(process.pid);
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(() => acquireInstanceLock({ dir })).toThrow(/already using this data directory/);
  });

  it("replaces a stale lock left by a dead process", () => {
    const stalePath = path.join(dir, INSTANCE_LOCK_FILE);
    fs.writeFileSync(
      stalePath,
      JSON.stringify({ pid: 999_999_999, startedAt: 1, host: "127.0.0.1" })
    );
    expect(isProcessAlive(999_999_999)).toBe(false);
    lockPath = acquireInstanceLock({ dir });
    expect(readInstanceLock(stalePath)?.pid).toBe(process.pid);
  });

  it("replaces a container lock whose pid was reused by a new process", () => {
    const stalePath = path.join(dir, INSTANCE_LOCK_FILE);
    fs.writeFileSync(
      stalePath,
      JSON.stringify({
        pid: process.pid,
        processStartedAt: 1,
        startedAt: 1,
        host: "127.0.0.1",
        hostname: os.hostname(),
      })
    );
    lockPath = acquireInstanceLock({ dir });
    expect(readInstanceLock(stalePath)?.pid).toBe(process.pid);
  });

  it("can be disabled for disposable test or development processes", () => {
    process.env.INSTANCE_LOCK = "off";
    expect(acquireInstanceLock({ dir })).toBeNull();
    expect(fs.existsSync(path.join(dir, INSTANCE_LOCK_FILE))).toBe(false);
  });
});

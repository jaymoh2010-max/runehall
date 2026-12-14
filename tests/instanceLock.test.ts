import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acquireInstanceLock,
  INSTANCE_LOCK_FILE,
  instanceLockPath,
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

  it("refuses a fresh lock from another host instead of trusting PID visibility", () => {
    fs.writeFileSync(
      path.join(dir, INSTANCE_LOCK_FILE),
      JSON.stringify({
        pid: process.pid,
        processStartedAt: 1,
        startedAt: Date.now(),
        host: "127.0.0.1",
        hostname: "other-container-hostname",
      })
    );
    expect(() => acquireInstanceLock({ dir })).toThrow(/already using this data directory/);
  });

  it("replaces an aged cross-host lock after its heartbeat goes stale", () => {
    const stalePath = path.join(dir, INSTANCE_LOCK_FILE);
    fs.writeFileSync(
      stalePath,
      JSON.stringify({
        pid: process.pid,
        processStartedAt: 1,
        startedAt: 1,
        host: "127.0.0.1",
        hostname: "other-container-hostname",
      })
    );
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(stalePath, old, old);
    lockPath = acquireInstanceLock({ dir });
    expect(readInstanceLock(stalePath)?.pid).toBe(process.pid);
  });

  it("does not release a lock owned by another hostname", () => {
    const foreignPath = path.join(dir, INSTANCE_LOCK_FILE);
    fs.writeFileSync(
      foreignPath,
      JSON.stringify({
        pid: process.pid,
        processStartedAt: Date.now() - Math.round(process.uptime() * 1000),
        startedAt: Date.now(),
        host: "127.0.0.1",
        hostname: "other-container-hostname",
      })
    );
    releaseInstanceLock(foreignPath);
    expect(fs.existsSync(foreignPath)).toBe(true);
  });

  it("refuses to start while a restore marker is fresh", () => {
    fs.writeFileSync(path.join(dir, "runehall.restore.lock"), JSON.stringify({ pid: 1 }));
    expect(() => acquireInstanceLock({ dir })).toThrow(/restore is in progress/i);
  });

  it("refuses to take over while another starter holds the takeover marker", () => {
    fs.writeFileSync(
      path.join(dir, INSTANCE_LOCK_FILE),
      JSON.stringify({ pid: 999_999_999, startedAt: 1, host: "127.0.0.1" })
    );
    fs.writeFileSync(path.join(dir, `${INSTANCE_LOCK_FILE}.takeover`), "{}");
    expect(() => acquireInstanceLock({ dir })).toThrow(/acquiring this data directory lock/i);
  });

  it("can be disabled for disposable test or development processes", () => {
    process.env.INSTANCE_LOCK = "off";
    expect(acquireInstanceLock({ dir })).toBeNull();
    expect(fs.existsSync(path.join(dir, INSTANCE_LOCK_FILE))).toBe(false);
  });

  it("places the default lock beside a custom DATABASE_PATH", () => {
    const previous = process.env.DATABASE_PATH;
    try {
      process.env.DATABASE_PATH = path.join(dir, "custom", "runehall.db");
      expect(instanceLockPath()).toBe(path.join(dir, "custom", INSTANCE_LOCK_FILE));
    } finally {
      if (previous === undefined) delete process.env.DATABASE_PATH;
      else process.env.DATABASE_PATH = previous;
    }
  });
});

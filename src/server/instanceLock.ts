import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { dataDir } from "./util";

/**
 * Single-instance guard for a Runehall data directory.
 *
 * The API already binds a port, but two processes can still be pointed at the
 * same SQLite database through different ports. This lock makes that mistake
 * fail fast instead of risking two writers. It is a PID file, not a database
 * schema object; no migration is involved.
 */

export const INSTANCE_LOCK_FILE = "runehall.lock";
export const RESTORE_LOCK_FILE = "runehall.restore.lock";
const RESTORE_LOCK_STALE_MS = 30 * 60_000;

/** How often a running server refreshes the lock file's mtime. */
export const INSTANCE_LOCK_HEARTBEAT_MS = 5_000;
/**
 * A lock whose file has not been touched for this long is stale. Cross-host
 * locks cannot use PID liveness (containers share a data volume but not a PID
 * namespace), so restore and startup use the heartbeat age instead.
 */
export const INSTANCE_LOCK_STALE_MS = 30_000;

let heartbeatWorker: Worker | null = null;

function stopHeartbeat(): void {
  if (heartbeatWorker) {
    void heartbeatWorker.terminate().catch(() => undefined);
  }
  heartbeatWorker = null;
}

/**
 * Refresh the lock from a worker thread, not the main event loop. A large
 * synchronous campaign import or migration must not make a live server look
 * abandoned to a restore container.
 */
function startHeartbeat(lockPath: string, processStartedAt: number): void {
  stopHeartbeat();
  const source = `
    const fs = require("node:fs");
    const { workerData } = require("node:worker_threads");
    const interval = setInterval(() => {
      try {
        const current = JSON.parse(fs.readFileSync(workerData.lockPath, "utf8"));
        if (
          current.pid !== workerData.pid ||
          Math.abs(Number(current.processStartedAt) - workerData.processStartedAt) >= 5000
        ) {
          clearInterval(interval);
          return;
        }
        const now = new Date();
        fs.utimesSync(workerData.lockPath, now, now);
      } catch {
        clearInterval(interval);
      }
    }, workerData.intervalMs);
  `;
  heartbeatWorker = new Worker(source, {
    eval: true,
    workerData: {
      lockPath,
      pid: process.pid,
      processStartedAt,
      intervalMs: INSTANCE_LOCK_HEARTBEAT_MS,
    },
  });
  heartbeatWorker.unref();
}

function lockAgeMs(lockPath: string): number {
  try {
    return Date.now() - fs.statSync(lockPath).mtimeMs;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function acquireTakeover(lockPath: string): boolean {
  const takeoverPath = `${lockPath}.takeover`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(takeoverPath, "wx", 0o600);
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      } finally {
        fs.closeSync(fd);
      }
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (lockAgeMs(takeoverPath) < INSTANCE_LOCK_STALE_MS) return false;
      try {
        fs.unlinkSync(takeoverPath);
      } catch (unlinkError) {
        if ((unlinkError as NodeJS.ErrnoException).code !== "ENOENT") throw unlinkError;
      }
    }
  }
  return false;
}

function releaseTakeover(lockPath: string): void {
  try {
    fs.unlinkSync(`${lockPath}.takeover`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export interface InstanceLockInfo {
  pid: number;
  processStartedAt: number;
  startedAt: number;
  host: string;
  hostname: string;
}

export function instanceLockPath(dir?: string): string {
  if (dir) return path.join(dir, INSTANCE_LOCK_FILE);
  const databasePath = (process.env.DATABASE_PATH ?? "").trim();
  if (databasePath) return path.join(path.dirname(path.resolve(databasePath)), INSTANCE_LOCK_FILE);
  return path.join(dataDir(), INSTANCE_LOCK_FILE);
}

export function instanceLockDisabled(): boolean {
  const value = (process.env.INSTANCE_LOCK ?? "").trim().toLowerCase();
  return ["0", "false", "no", "off"].includes(value);
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readInstanceLock(lockPath: string): InstanceLockInfo | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, "utf8")) as Partial<InstanceLockInfo>;
    const pid = Number(parsed.pid);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    return {
      pid,
      processStartedAt: Number(parsed.processStartedAt) || 0,
      startedAt: Number(parsed.startedAt) || 0,
      host: typeof parsed.host === "string" ? parsed.host : "",
      hostname: typeof parsed.hostname === "string" ? parsed.hostname : "",
    };
  } catch {
    return null;
  }
}

/**
 * Acquire the lock or throw with an actionable message. A stale lock left by a
 * crashed process is replaced; a lock held by a live process is never ignored.
 */
export function acquireInstanceLock(options: { dir?: string } = {}): string | null {
  if (instanceLockDisabled()) return null;
  const lockPath = instanceLockPath(options.dir);
  const restorePath = path.join(path.dirname(lockPath), RESTORE_LOCK_FILE);
  if (fs.existsSync(restorePath) && lockAgeMs(restorePath) < RESTORE_LOCK_STALE_MS) {
    throw new Error(
      "A Runehall restore is in progress. Wait for it to finish before starting the server."
    );
  }
  const info: InstanceLockInfo = {
    pid: process.pid,
    processStartedAt: Date.now() - Math.round(process.uptime() * 1000),
    startedAt: Date.now(),
    host: process.env.HOST || "127.0.0.1",
    hostname: os.hostname(),
  };
  const payload = JSON.stringify(info);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, "wx", 0o600);
      try {
        fs.writeSync(fd, payload);
      } finally {
        fs.closeSync(fd);
      }
      startHeartbeat(lockPath, info.processStartedAt);
      return lockPath;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = readInstanceLock(lockPath);
      const differentHost = Boolean(existing?.hostname && existing.hostname !== info.hostname);
      const sameProcess =
        existing?.pid === process.pid &&
        existing.processStartedAt > 0 &&
        Math.abs(existing.processStartedAt - info.processStartedAt) < 5000;
      // A different hostname means the PID belongs to another container's
      // namespace, so liveness comes from the heartbeat mtime. Never treat a
      // cross-host lock as stale just because its PID is not visible here.
      const live = existing
        ? differentHost
          ? lockAgeMs(lockPath) < INSTANCE_LOCK_STALE_MS
          : existing.pid === process.pid
            ? sameProcess
            : isProcessAlive(existing.pid)
        : lockAgeMs(lockPath) < INSTANCE_LOCK_STALE_MS;
      if (live) {
        const where =
          existing && differentHost && existing.hostname ? ` on ${existing.hostname}` : "";
        throw new Error(
          `Another Runehall instance is already using this data directory (pid ${
            existing?.pid ?? "unknown"
          }${where}). ` +
            "Stop it before starting a second server on the same database. " +
            `If the lock is stale, wait for ${Math.round(
              INSTANCE_LOCK_STALE_MS / 1000
            )} seconds or remove ${lockPath} after confirming no server is running.`
        );
      }
      // Stale, unreadable, or from a replaced container. Take the takeover
      // mutex first so two starters cannot both unlink the old lock and then
      // unlink each other's fresh lock.
      if (!acquireTakeover(lockPath)) {
        throw new Error(
          "Another Runehall instance is currently acquiring this data directory lock. Retry in a moment."
        );
      }
      try {
        const rechecked = readInstanceLock(lockPath);
        const recheckedDifferentHost = Boolean(
          rechecked?.hostname && rechecked.hostname !== info.hostname
        );
        const recheckedSameProcess =
          rechecked?.pid === process.pid &&
          rechecked.processStartedAt > 0 &&
          Math.abs(rechecked.processStartedAt - info.processStartedAt) < 5000;
        const recheckedLive = rechecked
          ? recheckedDifferentHost
            ? lockAgeMs(lockPath) < INSTANCE_LOCK_STALE_MS
            : rechecked.pid === process.pid
              ? recheckedSameProcess
              : isProcessAlive(rechecked.pid)
          : lockAgeMs(lockPath) < INSTANCE_LOCK_STALE_MS;
        if (recheckedLive) {
          throw new Error(
            "Another Runehall instance acquired this data directory lock while this one was starting."
          );
        }
        try {
          fs.unlinkSync(lockPath);
        } catch (unlinkError) {
          if ((unlinkError as NodeJS.ErrnoException).code !== "ENOENT") throw unlinkError;
        }
      } finally {
        releaseTakeover(lockPath);
      }
    }
  }
  throw new Error("Could not acquire the Runehall instance lock.");
}

export function releaseInstanceLock(lockPath: string | null): void {
  if (!lockPath) return;
  const existing = readInstanceLock(lockPath);
  const own =
    existing &&
    existing.pid === process.pid &&
    existing.hostname === os.hostname() &&
    Math.abs(existing.processStartedAt - (Date.now() - Math.round(process.uptime() * 1000))) < 5000;
  if (!own) return;
  stopHeartbeat();
  try {
    fs.unlinkSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

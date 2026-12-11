import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

export interface InstanceLockInfo {
  pid: number;
  processStartedAt: number;
  startedAt: number;
  host: string;
  hostname: string;
}

export function instanceLockPath(dir = dataDir()): string {
  return path.join(dir, INSTANCE_LOCK_FILE);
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
      return lockPath;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = readInstanceLock(lockPath);
      const differentHost = Boolean(existing?.hostname && existing.hostname !== info.hostname);
      const sameProcess =
        existing?.pid === process.pid &&
        existing.processStartedAt > 0 &&
        Math.abs(existing.processStartedAt - info.processStartedAt) < 5000;
      const live =
        existing &&
        !differentHost &&
        (existing.pid === process.pid ? sameProcess : isProcessAlive(existing.pid));
      if (live) {
        throw new Error(
          `Another Runehall instance is already using this data directory (pid ${existing.pid}). ` +
            "Stop it before starting a second server on the same database."
        );
      }
      // Stale, unreadable, or from a replaced container. Remove it and retry once.
      try {
        fs.unlinkSync(lockPath);
      } catch (unlinkError) {
        if ((unlinkError as NodeJS.ErrnoException).code !== "ENOENT") throw unlinkError;
      }
    }
  }
  throw new Error("Could not acquire the Runehall instance lock.");
}

export function releaseInstanceLock(lockPath: string | null): void {
  if (!lockPath) return;
  const existing = readInstanceLock(lockPath);
  if (existing && existing.pid !== process.pid) return;
  try {
    fs.unlinkSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

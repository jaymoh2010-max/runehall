import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { compendiumCounts, compendiumManifest } from "./compendium";
import { db, databasePath, migrationStatus } from "./db";
import { dataDir, uploadsDir } from "./util";

export interface UploadHealth {
  status: "ok" | "error";
  error?: string;
}

export interface DiskHealth {
  freeBytes: number | null;
  totalBytes: number | null;
}

export interface BackupHealth {
  lastAt: number;
  ageSeconds: number;
}

export interface HealthReport {
  database: "ok" | "error";
  schemaVersion: number;
  uploads: UploadHealth;
  disk: DiskHealth;
  walBytes: number;
  sockets: number;
  pid: number;
  uptimeSeconds: number;
  backup: BackupHealth | null;
  degraded: boolean;
}

export const appVersion = (() => {
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")) as {
      version?: string;
    };
    return packageJson.version ?? "unknown";
  } catch {
    return "unknown";
  }
})();

function checkUploadsWritable(): UploadHealth {
  let probe = "";
  try {
    const dir = uploadsDir();
    probe = path.join(dir, `.health-${process.pid}-${Date.now()}.tmp`);
    fs.writeFileSync(probe, "ok", { mode: 0o600 });
    fs.unlinkSync(probe);
    return { status: "ok" };
  } catch {
    if (probe) {
      try {
        fs.unlinkSync(probe);
      } catch {
        // The original write error is more useful.
      }
    }
    return {
      status: "error",
      error: "upload directory is not writable",
    };
  }
}

function diskHealth(): DiskHealth {
  try {
    const stats = fs.statfsSync(dataDir());
    const blockSize = Number(stats.bsize) || 0;
    const availableBlocks = Number(stats.bavail ?? stats.bfree ?? 0) || 0;
    const totalBlocks = Number(stats.blocks) || 0;
    return {
      freeBytes: blockSize * availableBlocks,
      totalBytes: blockSize * totalBlocks,
    };
  } catch {
    return { freeBytes: null, totalBytes: null };
  }
}

function fileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function backupHealth(): BackupHealth | null {
  const dir = path.resolve(process.env.BACKUP_DIR || "backups");
  const isArchive = (entry: fs.Dirent): boolean => {
    if (!entry.isDirectory() || !entry.name.startsWith("runehall-")) return false;
    if (entry.name.includes(".partial")) return false;
    const archive = path.join(dir, entry.name);
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(archive, "backup.json"), "utf8"));
      return (
        manifest?.format === "runehall-backup" && fs.existsSync(path.join(archive, "runehall.db"))
      );
    } catch {
      return false;
    }
  };
  try {
    const archives = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(isArchive)
      .map((entry) => {
        try {
          return fs.statSync(path.join(dir, entry.name)).mtimeMs;
        } catch {
          return 0;
        }
      })
      .filter((mtime) => mtime > 0)
      .sort((a, b) => b - a);
    if (!archives.length) return null;
    return {
      lastAt: Math.round(archives[0]),
      ageSeconds: Math.max(0, Math.round((Date.now() - archives[0]) / 1000)),
    };
  } catch {
    return null;
  }
}

export function healthReport(app: FastifyInstance): HealthReport {
  let database: "ok" | "error" = "ok";
  try {
    db.prepare("SELECT 1").get();
  } catch {
    database = "error";
  }
  const uploads = checkUploadsWritable();
  const disk = diskHealth();
  const minFree = Math.max(
    0,
    Number(process.env.HEALTH_MIN_FREE_MB ?? process.env.UPLOAD_MIN_FREE_MB ?? 50) || 50
  );
  const lowDisk = disk.freeBytes !== null && disk.freeBytes < minFree * 1024 * 1024;
  return {
    database,
    schemaVersion: migrationStatus.current,
    uploads,
    disk,
    walBytes: fileSize(`${databasePath}-wal`),
    sockets: app.io?.sockets?.sockets?.size ?? 0,
    pid: process.pid,
    uptimeSeconds: Math.max(0, Math.round(process.uptime())),
    backup: backupHealth(),
    degraded: uploads.status !== "ok" || lowDisk,
  };
}

/**
 * Minimal liveness check for unauthenticated callers. It avoids filesystem
 * write probes, backup scans, disk metrics, and operational details.
 */
export function publicHealthStatus(): { ok: boolean; status: number } {
  let databaseOk = true;
  try {
    db.prepare("SELECT 1").get();
  } catch {
    databaseOk = false;
  }
  const compendiumReady = compendiumCounts.feats > 0 && compendiumCounts.monsters > 0;
  const ok = databaseOk && compendiumReady;
  return { ok, status: ok ? 200 : 503 };
}

/** Full operational health payload for administrators and deployment probes. */
export function detailedHealthPayload(app: FastifyInstance) {
  const health = healthReport(app);
  const compendiumReady = compendiumCounts.feats > 0 && compendiumCounts.monsters > 0;
  const ok = health.database === "ok" && compendiumReady;
  return {
    ok,
    name: "Runehall",
    version: appVersion,
    node: process.version,
    time: Date.now(),
    database: health.database,
    schemaVersion: health.schemaVersion,
    compendium: compendiumReady ? "ok" : "missing",
    counts: { feats: compendiumCounts.feats, monsters: compendiumCounts.monsters },
    compendiumVersion: {
      generatedAt: compendiumManifest.generatedAt ?? null,
      sourceCommit: compendiumManifest.sourceCommit ?? null,
      count: compendiumManifest.count ?? null,
    },
    uploads: health.uploads,
    disk: health.disk,
    walBytes: health.walBytes,
    sockets: health.sockets,
    pid: health.pid,
    uptimeSeconds: health.uptimeSeconds,
    backup: health.backup,
    degraded: health.degraded || !compendiumReady,
  };
}

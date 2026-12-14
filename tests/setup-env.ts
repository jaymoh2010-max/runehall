import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Unit tests must never open the development or production database. Some
 * modules (for example the asset backfill helpers) import `src/server/db` as a
 * side effect, so isolate every Vitest worker before any test module loads.
 * Tests that need their own database still override DATABASE_PATH in
 * beforeAll, before they dynamically import the server modules.
 */
const root = path.join(os.tmpdir(), "runehall-vitest-data");
try {
  // Remove abandoned per-run directories from earlier runs; never touch a
  // directory younger than two days.
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(root, entry.name);
    const age = Date.now() - fs.statSync(full).mtimeMs;
    if (age > 2 * 24 * 60 * 60_000) fs.rmSync(full, { recursive: true, force: true });
  }
} catch {
  // The root is created below on first use.
}
const dataDir = path.join(root, `${process.pid}-${crypto.randomUUID()}`);
fs.mkdirSync(dataDir, { recursive: true });
process.env.DATABASE_PATH = path.join(dataDir, "runehall.db");
process.env.DATA_DIR = dataDir;
process.env.BACKUP_DIR = path.join(dataDir, "backups");
// Unit tests use disposable databases; never create migration backups in the
// repository's release-critical backups directory.
process.env.MIGRATION_BACKUP = "off";
process.env.MIGRATION_ROLLBACK = "off";

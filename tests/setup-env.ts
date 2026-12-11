import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Unit tests must never open the development or production database. Some
 * modules (for example the asset backfill helpers) import `src/server/db` as a
 * side effect, so isolate every Vitest worker before any test module loads.
 * Tests that need their own database still override DATABASE_PATH in
 * beforeAll, before they dynamically import the server modules.
 */
const dataDir = path.join(os.tmpdir(), "runehall-vitest-data", String(process.pid));
fs.mkdirSync(dataDir, { recursive: true });
process.env.DATABASE_PATH = path.join(dataDir, "runehall.db");
process.env.DATA_DIR = dataDir;
process.env.BACKUP_DIR = path.join(dataDir, "backups");
// Unit tests use disposable databases; never create migration backups in the
// repository's release-critical backups directory.
process.env.MIGRATION_BACKUP = "off";
process.env.MIGRATION_ROLLBACK = "off";

import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { migrations, type Migration } from "./migrations";
import {
  createPreMigrationBackup,
  migrationBackupDisabled,
  migrationRollbackDisabled,
  restoreDatabaseBackup,
} from "./migrationBackup";

export interface MigrationRunOptions {
  databasePath: string;
  /** False when the database file was absent or empty before it was opened. */
  databaseExisted: boolean;
  /** Test hook; production uses the shipped migration list. */
  migrationsList?: Migration[];
  backupDir?: string;
  backupKeep?: number;
  /** Explicitly allow an older build to open a schema created by a newer one. */
  allowNewerSchema?: boolean;
}

export interface MigrationRunResult {
  applied: number[];
  current: number;
  /** Snapshot created before pending migrations, when one was needed. */
  backupPath: string | null;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function migrationChecksum(migration: Migration): string {
  return crypto.createHash("sha256").update(migration.sql).digest("hex");
}

function allowNewerSchema(options: MigrationRunOptions): boolean {
  if (options.allowNewerSchema !== undefined) return options.allowNewerSchema;
  const value = (process.env.MIGRATION_ALLOW_NEWER_SCHEMA ?? "").trim().toLowerCase();
  return ["1", "true", "yes", "on"].includes(value);
}

function databaseUserVersion(connection: DatabaseSync): number {
  const row = connection.prepare("PRAGMA user_version").get() as
    { user_version?: number } | undefined;
  const version = Number(row?.user_version ?? 0);
  return Number.isFinite(version) ? version : 0;
}

function tableColumns(connection: DatabaseSync, table: string): Set<string> {
  return new Set(
    (
      connection.prepare(`PRAGMA table_info("${table.replace(/"/g, '""')}")`).all() as {
        name: string;
      }[]
    ).map((column) => column.name)
  );
}

function hasSchemaMigrationsTable(connection: DatabaseSync): boolean {
  return Boolean(
    connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
      .get()
  );
}

interface AppliedMigrationRow {
  version: number;
  name: string;
  checksum?: string;
}

/**
 * Refuse to run against a schema history created by a different branch or an
 * edited migration. This is checked before any pending migration or backup so
 * a reused version number cannot silently apply the wrong SQL.
 */
function validateAppliedMigrations(
  connection: DatabaseSync,
  list: Migration[]
): AppliedMigrationRow[] {
  const columns = tableColumns(connection, "schema_migrations");
  const checksumSelect = columns.has("checksum") ? ", checksum" : "";
  const rows = connection
    .prepare(`SELECT version, name${checksumSelect} FROM schema_migrations ORDER BY version`)
    .all() as unknown as AppliedMigrationRow[];
  for (const row of rows) {
    const known = list.find((migration) => migration.version === Number(row.version));
    if (!known) continue;
    if (row.name && row.name !== known.name) {
      throw new Error(
        `Schema history conflict at migration ${known.version}: database recorded "${row.name}", this build expects "${known.name}". This database was created by a different branch or an edited migration. Restore a matching backup or reconcile schema_migrations before starting.`
      );
    }
    if (columns.has("checksum") && row.checksum) {
      const expected = migrationChecksum(known);
      if (row.checksum !== expected) {
        throw new Error(
          `Schema checksum mismatch at migration ${known.version} (${known.name}). The migration SQL changed after it was applied. Restore a matching backup or add a new migration instead of editing history.`
        );
      }
    }
  }
  return rows;
}

function backfillMigrationMetadata(connection: DatabaseSync, list: Migration[]): void {
  if (!tableColumns(connection, "schema_migrations").has("checksum")) return;
  const update = connection.prepare(
    "UPDATE schema_migrations SET name = ?, checksum = ? WHERE version = ?"
  );
  for (const migration of list) {
    update.run(migration.name, migrationChecksum(migration), migration.version);
  }
}

function rollbackDatabase(
  connection: DatabaseSync,
  databasePath: string,
  backupPath: string | null
): string {
  if (!backupPath) {
    if (migrationBackupDisabled()) {
      return "Pre-migration backups were disabled with MIGRATION_BACKUP, so no rollback was possible.";
    }
    return "No pre-migration backup was needed for this fresh database; nothing was rolled back.";
  }
  if (migrationRollbackDisabled()) {
    return `Automatic rollback is disabled with MIGRATION_ROLLBACK. Stop the server and restore ${backupPath} manually.`;
  }
  try {
    connection.close();
  } catch {
    // the original migration error is more useful than a close failure
  }
  try {
    restoreDatabaseBackup(databasePath, backupPath);
    return `The pre-migration backup was restored from ${backupPath}.`;
  } catch (error) {
    return `Automatic rollback failed (${describe(
      error
    )}). Stop the server and restore ${backupPath} manually.`;
  }
}

/**
 * Apply pending migrations to one connection. A verified snapshot is taken
 * before the first pending migration; a failed upgrade closes the connection
 * and restores that snapshot so startup never leaves a half-upgraded schema.
 */
export function applyMigrationsTo(
  connection: DatabaseSync,
  options: MigrationRunOptions
): MigrationRunResult {
  const list = options.migrationsList ?? migrations;
  // Check history before creating the bookkeeping table, so an existing
  // database without it gets a snapshot that is genuinely pre-DDL.
  const hadSchemaTable = hasSchemaMigrationsTable(connection);
  const appliedRows = hadSchemaTable ? validateAppliedMigrations(connection, list) : [];
  const appliedVersions = new Set(appliedRows.map((row) => Number(row.version)));
  const knownLatest = list.length ? list[list.length - 1].version : 0;
  const newestApplied = appliedRows.reduce(
    (newest, row) => Math.max(newest, Number(row.version)),
    0
  );
  const newestSchema = Math.max(newestApplied, databaseUserVersion(connection));
  if (newestSchema > knownLatest && !allowNewerSchema(options)) {
    throw new Error(
      `Database schema version ${newestSchema} is newer than this build supports (${knownLatest}). Upgrade Runehall before opening it, or set MIGRATION_ALLOW_NEWER_SCHEMA=1 only when you understand the risk.`
    );
  }
  const pending = list.filter((migration) => !appliedVersions.has(migration.version));
  const current = Math.max(knownLatest, newestSchema);
  if (!pending.length) {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);
    backfillMigrationMetadata(connection, list);
    connection.exec(`PRAGMA user_version = ${current};`);
    return { applied: [], current, backupPath: null };
  }

  const fromVersion = appliedVersions.size ? Math.max(...appliedVersions) : 0;
  const toVersion = pending[pending.length - 1].version;
  let backupPath: string | null = null;
  if (!options.databaseExisted) {
    console.log("[db] fresh database; skipping pre-migration backup");
  } else {
    try {
      const backup = createPreMigrationBackup({
        databasePath: options.databasePath,
        fromVersion,
        toVersion,
        existingDatabase: true,
        backupDir: options.backupDir,
        keep: options.backupKeep,
      });
      backupPath = backup.path;
      if (backup.created) {
        console.log(`[db] pre-migration backup: ${backup.path}`);
      } else if (backup.reason === "disabled") {
        console.warn(
          "[db] WARNING: MIGRATION_BACKUP is off; pending migrations will run without a rollback snapshot."
        );
      }
    } catch (error) {
      throw new Error(
        `Pre-migration backup failed: ${describe(
          error
        )}. Fix the backup location, or set MIGRATION_BACKUP=off to migrate without a snapshot (unsafe).`
      );
    }
  }

  // Migration 58 removes retired session/loot/shop/travel tables. A database
  // that predates it must keep a verified snapshot until the upgrade is
  // confirmed, even if an operator disabled routine pre-migration backups.
  if (options.databaseExisted && newestSchema > 0 && newestSchema < 58 && toVersion >= 58) {
    if (!backupPath) {
      throw new Error(
        "Refusing to cross migration 58 without a pre-migration snapshot. Migration 58 removes retired tables. Set MIGRATION_BACKUP to a writable directory and retry."
      );
    }
    console.warn(
      `[db] WARNING: this upgrade crosses migration 58, which removes retired session/loot/shop/travel tables. ` +
        `Keep the pre-migration snapshot at ${backupPath} until the upgrade is verified.`
    );
  }

  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);
  const applied: number[] = [];
  for (const migration of pending) {
    connection.exec("BEGIN");
    try {
      connection.exec(migration.sql);
      connection
        .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(migration.version, migration.name, Date.now());
      connection.exec("COMMIT");
      applied.push(migration.version);
      console.log(`[db] applied migration ${migration.version}: ${migration.name}`);
    } catch (error) {
      try {
        connection.exec("ROLLBACK");
      } catch {
        // ignore rollback failures; the original error is more useful
      }
      const rollback = rollbackDatabase(connection, options.databasePath, backupPath);
      throw new Error(
        `Migration ${migration.version} (${migration.name}) failed: ${describe(error)}. ${rollback}`
      );
    }
  }
  backfillMigrationMetadata(connection, list);
  connection.exec(`PRAGMA user_version = ${current};`);
  return { applied, current, backupPath };
}

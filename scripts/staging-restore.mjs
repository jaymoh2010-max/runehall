#!/usr/bin/env node
/**
 * Reset the local staging copy from a production backup.
 *
 * Usage:
 *   npm run staging:restore -- --yes
 *   npm run staging:restore -- --from backups/runehall-2026-12-10T... --yes
 *
 * This stops staging, restores the chosen archive into ./data-staging through a
 * one-off container, then starts staging and waits for /api/health.
 * Production data is mounted read-only and is never modified.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { newestBackup, readManifest, verifyBackupManifest } from "./backup-lib.mjs";

const args = process.argv.slice(2);
const assumeYes = args.includes("--yes");
const fromIndex = args.indexOf("--from");
const fromArg = fromIndex >= 0 ? args[fromIndex + 1] : null;
const projectRoot = path.resolve(import.meta.dirname, "..");
const backupsDir = path.resolve(projectRoot, process.env.BACKUP_DIR || "backups");
const composeFile = path.join(projectRoot, "docker-compose.staging.yml");
const port = Number(process.env.STAGING_PORT || 3002);
const service = "runehall-staging";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function docker(args, { allowFailure = false } = {}) {
  const result = spawnSync("docker", args, {
    cwd: projectRoot,
    stdio: "inherit",
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    fail(`docker ${args.join(" ")} failed (${result.status ?? "signal"}).`);
  }
  return result.status ?? 1;
}

function newestArchive() {
  const newest = newestBackup(backupsDir);
  return newest ? path.basename(newest) : null;
}

if (!assumeYes) {
  fail(
    "Refusing to reset staging without --yes.\n" +
      `Re-run: npm run staging:restore -- --yes${fromArg ? ` --from "${fromArg}"` : ""}`
  );
}
if (!fs.existsSync(composeFile)) fail(`Missing ${composeFile}.`);
if (!fs.existsSync(path.join(projectRoot, "data", "compendium", "manifest.json"))) {
  fail("Missing data/compendium. Run from the repository root with the shipped compendium.");
}

const archiveName = fromArg ? path.basename(path.resolve(fromArg)) : newestArchive();
if (!archiveName) {
  fail(`No runehall-* backup with runehall.db found in ${backupsDir}.`);
}
const archivePath = path.join(backupsDir, archiveName);
if (!fs.existsSync(path.join(archivePath, "runehall.db"))) {
  fail(`No runehall.db found in ${archivePath}.`);
}
const manifest = readManifest(archivePath);
const verification = verifyBackupManifest(archivePath, manifest);
if (!verification.ok) {
  fail(`Backup verification failed for ${archivePath}:\n  ${verification.errors.join("\n  ")}`);
}

console.log(`Staging restore source: ${archivePath}`);
console.log(`Staging data target:    ${path.join(projectRoot, "data-staging")}`);
console.log(`Staging URL:            http://127.0.0.1:${port}`);

docker(["compose", "-f", composeFile, "down"]);
docker(["compose", "-f", composeFile, "build"]);
docker([
  "compose",
  "-f",
  composeFile,
  "run",
  "--rm",
  "--entrypoint",
  "node",
  service,
  "scripts/restore.mjs",
  "--from",
  `/app/production-backups/${archiveName}`,
  "--yes",
]);
docker(["compose", "-f", composeFile, "up", "-d"]);

const detailToken = (
  process.env.HEALTH_DETAIL_TOKEN ||
  process.env.DEPLOY_HEALTH_TOKEN ||
  ""
).trim();
const deadline = Date.now() + 60_000;
let healthy = false;
while (Date.now() < deadline) {
  try {
    const response = detailToken
      ? await fetch(`http://127.0.0.1:${port}/api/admin/health`, {
          headers: { "x-health-token": detailToken },
        })
      : await fetch(`http://127.0.0.1:${port}/api/health`);
    const body = await response.json();
    if (
      response.ok &&
      body.ok &&
      (detailToken
        ? body.degraded !== true && body.uploads?.status === "ok"
        : body.uploads === undefined)
    ) {
      healthy = true;
      console.log(
        detailToken
          ? `Staging healthy: schema ${body.schemaVersion}, uploads ${body.uploads?.status ?? "unknown"}`
          : "Staging liveness check passed (set HEALTH_DETAIL_TOKEN for storage checks)."
      );
      break;
    }
  } catch {
    // still starting
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

if (!healthy) {
  console.error("Staging did not become healthy within 60 seconds.");
  docker(["compose", "-f", composeFile, "logs", "--tail", "80", service], {
    allowFailure: true,
  });
  process.exit(1);
}

console.log("\nStaging is ready. Sign in with an existing production account.");
console.log("Registration is closed. Access it at the staging URL above, ideally through");
console.log("an SSH tunnel or Tailscale; do not expose port 3002 publicly.");
console.log("When finished: docker compose -f docker-compose.staging.yml down");

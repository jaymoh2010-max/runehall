#!/usr/bin/env node
/**
 * Deploy a tagged release on the home server.
 *
 * Usage:
 *   npm run deploy -- --tag v2026.12.10-1 --yes
 *   npm run deploy -- --tag v2026.12.10-1 --yes --staging
 *
 * The script takes a production backup, tags the previous image, checks out the
 * release tag, rebuilds, waits for health, and prints rollback steps. It never
 * deploys master implicitly and never runs against a dirty checkout.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const tagIndex = args.indexOf("--tag");
const tag = tagIndex >= 0 ? args[tagIndex + 1] : "";
const assumeYes = args.includes("--yes");
const staging = args.includes("--staging");
const projectRoot = path.resolve(import.meta.dirname, "..");
const composeArgs = staging
  ? ["compose", "-f", path.join(projectRoot, "docker-compose.staging.yml")]
  : ["compose"];
const service = staging ? "runehall-staging" : "runehall";
const image = staging ? "runehall:staging" : "runehall:local";
const previousImage = staging ? "runehall:staging-previous" : "runehall:previous";
const healthUrl =
  process.env.DEPLOY_HEALTH_URL ||
  (staging
    ? `http://127.0.0.1:${process.env.STAGING_PORT || 3002}/api/health`
    : `http://127.0.0.1:${process.env.PORT || 3001}/api/health`);
const healthTimeoutMs = Math.max(
  30_000,
  Number(process.env.DEPLOY_HEALTH_TIMEOUT_SECONDS || 90) * 1000
);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(command, commandArgs, { allowFailure = false, cwd = projectRoot } = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32" && command === "npm",
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    fail(`${command} ${commandArgs.join(" ")} failed (${result.status ?? "signal"}).`);
  }
  return result.status ?? 1;
}

function output(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: projectRoot,
    encoding: "utf8",
    shell: false,
  });
  if (result.error || result.status !== 0) return "";
  return result.stdout.trim();
}

function docker(commandArgs, options) {
  return run("docker", [...composeArgs, ...commandArgs], options);
}

if (!tag) fail("Usage: npm run deploy -- --tag <release-tag> --yes [--staging]");
if (!assumeYes) {
  fail(`Refusing to deploy ${tag} without --yes. Re-run with --yes when the window is confirmed.`);
}
const dirty = output("git", ["status", "--porcelain"]);
if (dirty) {
  fail(`Refusing to deploy from a dirty checkout:\n${dirty}`);
}

run("git", ["fetch", "--tags"]);
if (!output("git", ["rev-parse", "--verify", `${tag}^{commit}`])) {
  fail(`Release tag "${tag}" does not exist after git fetch --tags.`);
}
const targetCommit = output("git", ["rev-parse", `${tag}^{commit}`]);
const previousCommit = output("git", ["rev-parse", "HEAD"]);
const previousLabel = output("git", ["describe", "--tags", "--always", "HEAD"]) || previousCommit;
console.log(`Deploying ${tag} (${targetCommit.slice(0, 12)})`);
console.log(`Previous:  ${previousLabel} (${previousCommit.slice(0, 12)})`);
console.log(`Target:    ${staging ? "staging" : "production"} at ${healthUrl}`);

if (!staging) {
  console.log("\nTaking a pre-deploy production backup...");
  const containerBackup = docker(
    ["exec", "-T", service, "npm", "run", "backup", "--", "--keep", "14"],
    { allowFailure: true }
  );
  if (containerBackup !== 0) {
    console.warn("Container backup failed; trying the host backup command.");
    run("npm", ["run", "backup", "--", "--keep", "14"]);
  }
}

console.log("\nTagging the previous image for rollback...");
run("docker", ["tag", image, previousImage], { allowFailure: true });

console.log(`\nChecking out ${tag}...`);
run("git", ["checkout", "--detach", tag]);

console.log("\nBuilding and starting...");
docker(["build"]);
docker(["up", "-d"]);

console.log(`\nWaiting for ${healthUrl}...`);
const deadline = Date.now() + healthTimeoutMs;
let healthy = false;
let lastBody = null;
while (Date.now() < deadline) {
  try {
    const response = await fetch(healthUrl);
    const body = await response.json();
    lastBody = body;
    if (response.ok && body.ok) {
      healthy = true;
      break;
    }
  } catch {
    // still starting
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

if (!healthy) {
  console.error("\nHealth check failed. Current logs:");
  docker(["logs", "--tail", "100", service], { allowFailure: true });
  console.error("\nRollback:");
  console.error(`  git checkout --detach ${previousCommit}`);
  console.error(`  docker tag ${previousImage} ${image}`);
  console.error(`  docker ${composeArgs.join(" ")} up -d --build`);
  if (!staging) {
    console.error(
      "If migrations ran, restore the pre-migration database snapshot instead of rolling back code only."
    );
  }
  process.exit(1);
}

console.log(
  `Healthy: schema ${lastBody?.schemaVersion ?? "?"}, uploads ${
    lastBody?.uploads?.status ?? "?"
  }, degraded ${Boolean(lastBody?.degraded)}`
);
if (!staging) {
  console.log("\nTaking a post-deploy backup...");
  const postBackup = docker(["exec", "-T", service, "npm", "run", "backup", "--", "--keep", "14"], {
    allowFailure: true,
  });
  if (postBackup !== 0) console.warn("Post-deploy backup failed; run it manually.");
}

console.log("\nDeploy complete.");
console.log(`Release: ${tag}`);
console.log("Verify two existing campaigns, a scene with an upload, a character sheet, and chat.");
console.log("Rollback if needed:");
console.log(`  git checkout --detach ${previousCommit}`);
console.log(`  docker tag ${previousImage} ${image}`);
console.log(`  docker ${composeArgs.join(" ")} up -d --build`);
if (!staging) {
  console.log(
    "If a migration ran, restore the pre-migration snapshot; do not roll back code alone."
  );
}

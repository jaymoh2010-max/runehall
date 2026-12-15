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
import fs from "node:fs";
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
    : `http://127.0.0.1:${process.env.RUNEHALL_PORT || process.env.PORT || 3001}/api/health`);
const healthDetailToken = (
  process.env.DEPLOY_HEALTH_TOKEN ||
  process.env.HEALTH_DETAIL_TOKEN ||
  ""
).trim();
const healthDetailUrl = healthUrl.endsWith("/api/health")
  ? healthUrl.replace(/\/api\/health$/, "/api/admin/health")
  : healthUrl;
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
if (!staging) {
  const onMaster = spawnSync("git", ["merge-base", "--is-ancestor", targetCommit, "master"], {
    cwd: projectRoot,
    stdio: "ignore",
  });
  if (onMaster.status !== 0) {
    fail(
      `Refusing to deploy ${tag}: the tag is not an ancestor of master. Merge and verify it on master first, or use --staging for a release candidate.`
    );
  }
}
const deployedReleaseFile = path.join(
  projectRoot,
  staging ? ".deployed-release-staging" : ".deployed-release"
);
const previousReleaseFile = path.join(
  projectRoot,
  staging ? ".deployed-release-staging-previous" : ".deployed-release-previous"
);
const deployedImageFile = path.join(
  projectRoot,
  staging ? ".deployed-image-staging" : ".deployed-image"
);
let previousReleaseTag = "";
try {
  previousReleaseTag = fs.readFileSync(deployedReleaseFile, "utf8").trim();
} catch {
  // The first tagged deploy has no recorded predecessor.
}
const previousCommit = previousReleaseTag
  ? output("git", ["rev-parse", "--verify", `${previousReleaseTag}^{commit}`])
  : "";
const previousLabel = previousReleaseTag || "no recorded previous release";
console.log(`Deploying ${tag} (${targetCommit.slice(0, 12)})`);
console.log(
  `Previous:  ${previousLabel}${previousCommit ? ` (${previousCommit.slice(0, 12)})` : ""}`
);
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
let knownImageId = "";
try {
  knownImageId = fs.readFileSync(deployedImageFile, "utf8").trim();
} catch {
  // First tagged deploy: the currently running image is the rollback target.
}
if (!knownImageId) {
  knownImageId = output("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
  if (knownImageId) fs.writeFileSync(deployedImageFile, `${knownImageId}\n`);
}
if (knownImageId) {
  run("docker", ["tag", knownImageId, previousImage], { allowFailure: true });
} else {
  console.warn("No previous image was available to tag for rollback.");
}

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
    const response = healthDetailToken
      ? await fetch(healthDetailUrl, {
          headers: { "x-health-token": healthDetailToken },
        })
      : await fetch(healthUrl);
    const body = await response.json();
    lastBody = body;
    const detailed = Boolean(healthDetailToken);
    if (
      response.ok &&
      body.ok &&
      (detailed
        ? body.degraded !== true && body.uploads?.status === "ok"
        : body.uploads === undefined)
    ) {
      healthy = true;
      break;
    }
  } catch {
    // still starting
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (!healthDetailToken) {
  console.warn(
    "Set HEALTH_DETAIL_TOKEN to verify upload writability and degraded health during deploys."
  );
}

if (!healthy) {
  console.error("\nHealth check failed. Current logs:");
  docker(["logs", "--tail", "100", service], { allowFailure: true });
  console.error("\nRollback:");
  if (previousCommit) {
    console.error(`  git checkout --detach ${previousCommit}`);
  } else {
    console.error("  git checkout --detach <previous-release-tag>");
    console.error(
      "  (No previous release was recorded; identify the running image or the last known-good tag before deploying.)"
    );
  }
  console.error(`  docker tag ${previousImage} ${image}`);
  console.error(`  docker ${composeArgs.join(" ")} up -d --no-build`);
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
fs.writeFileSync(deployedReleaseFile, `${tag}\n`);
if (previousReleaseTag) fs.writeFileSync(previousReleaseFile, `${previousReleaseTag}\n`);
const deployedImageId = output("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
if (deployedImageId) fs.writeFileSync(deployedImageFile, `${deployedImageId}\n`);
console.log("Verify two existing campaigns, a scene with an upload, a character sheet, and chat.");
console.log("Rollback if needed:");
if (previousCommit) {
  console.log(`  git checkout --detach ${previousCommit}`);
} else {
  console.log("  git checkout --detach <previous-release-tag>");
}
console.log(`  docker tag ${previousImage} ${image}`);
console.log(`  docker ${composeArgs.join(" ")} up -d --no-build`);
if (!staging) {
  console.log(
    "If a migration ran, restore the pre-migration snapshot; do not roll back code alone."
  );
}

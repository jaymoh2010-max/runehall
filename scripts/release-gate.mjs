#!/usr/bin/env node
/**
 * Pre-deploy gate for master.
 *
 * Usage:
 *   npm run release:gate
 *   npm run release:gate -- --skip-e2e
 *
 * This does not deploy anything. It refuses a dirty tree or a non-master
 * branch, runs the release checks, and prints the production checklist.
 */
import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const skipE2e = args.has("--skip-e2e");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, commandArgs, { allowFailure = false } = {}) {
  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    console.error(`\nPre-deploy gate failed: ${command} ${commandArgs.join(" ")}`);
    process.exit(result.status ?? 1);
  }
  return result.status ?? 1;
}

function output(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { encoding: "utf8", shell: false });
  if (result.error || result.status !== 0) return "";
  return result.stdout.trim();
}

const branch = output("git", ["branch", "--show-current"]);
if (branch !== "master") {
  console.error(`Refusing to run the production gate on branch "${branch || "(detached)"}".`);
  console.error("Check out master after the dev candidate is approved.");
  process.exit(1);
}
const dirty = output("git", ["status", "--porcelain"]);
if (dirty) {
  console.error("Refusing to run the production gate with uncommitted changes:");
  console.error(dirty);
  process.exit(1);
}

const commit = output("git", ["log", "-1", "--oneline"]);
console.log("Pre-deploy gate");
console.log(`  branch: ${branch}`);
console.log(`  commit: ${commit || "unknown"}`);
console.log("  no files will be deployed by this script.\n");

run(npm, ["run", "check"]);
run(npm, ["run", "verify:data"]);
run(npm, ["run", "smoke"]);
run(npm, ["run", "restore-drill"]);
if (skipE2e) {
  console.warn("\nWARNING: browser E2E was skipped. Run it in CI or before approving deploy.");
} else {
  run(npm, ["run", "e2e"]);
}

console.log("\nPre-deploy checks passed.");
console.log("Before switching production:");
console.log("  1. Take a fresh backup on the host.");
console.log("  2. Run the restore drill on the host.");
console.log("  3. Confirm the candidate commit is the reviewed master commit.");
console.log(
  "  4. Deploy between sessions, then check health, login, one campaign, one scene, and one upload."
);
console.log(
  "  5. Keep the previous image/commit and pre-migration snapshot until the checks pass."
);

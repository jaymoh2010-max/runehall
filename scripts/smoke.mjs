#!/usr/bin/env node
/**
 * End-to-end smoke test with two real users and two sockets, against a
 * throwaway SQLite database. It starts its own server process, so it can be
 * run while the normal development server is active (as long as the chosen
 * port is free).
 *
 * Usage: npm run smoke
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { io } from "socket.io-client";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = fs.mkdtempSync(path.join(process.env.TEMP || "/tmp", "runehall-smoke-"));
const databasePath = path.join(tempDir, "runehall.db");
const compendiumDir = path.join(projectRoot, "data", "compendium");
const tsxCli = path.join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs");

let child;
let base;
let serverOutput = "";
let exitCode = 1;

function log(step) {
  console.log(`  ✓ ${step}`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return;
    } catch {
      // still starting
    }
    await delay(250);
  }
  throw new Error("Server did not become healthy within 30 seconds.");
}

function cookiesFrom(response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

async function api(pathname, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `${method} ${pathname} failed (${response.status}): ${JSON.stringify(payload)}`
    );
  }
  return { payload, cookie: cookiesFrom(response) };
}

function waitForEvent(socket, event, predicate = () => true, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeout);
    const handler = (value) => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(value);
    };
    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${event} ack`)),
      timeout
    );
    socket.emit(event, payload, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

function connectSocket(cookie) {
  return new Promise((resolve, reject) => {
    const socket = io(base, {
      extraHeaders: { Cookie: cookie },
      transports: ["websocket"],
      reconnection: false,
      timeout: 5000,
    });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

async function main() {
  console.log("Starting isolated Runehall server…");
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [tsxCli, "src/server/index.ts"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DATA_DIR: tempDir,
      DATABASE_PATH: databasePath,
      BACKUP_DIR: path.join(tempDir, "backups"),
      COMPENDIUM_DIR: compendiumDir,
      LOG_LEVEL: "error",
      NODE_ENV: "production",
      ENABLE_CSP: "1",
      COOKIE_SECURE: "0",
      REGISTRATION_MODE: "open",
      BOOTSTRAP_TOKEN: "smoke-bootstrap-token",
      // Keep the cap low so the oversized-import rejection stays cheap, and
      // leave room for the several imports this script performs.
      CAMPAIGN_IMPORT_MAX_MB: "4",
      IMPORT_RATE_LIMIT_MAX: "10",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => (serverOutput += chunk.toString()));
  child.stderr.on("data", (chunk) => (serverOutput += chunk.toString()));
  child.once("exit", (code) => {
    if (code && code !== 0) console.error(serverOutput);
  });

  await waitForServer(base);
  log("isolated server is healthy");

  const healthResponse = await fetch(`${base}/api/health`);
  const health = await healthResponse.json();
  if (healthResponse.status !== 200) {
    throw new Error(`Health check returned ${healthResponse.status}`);
  }
  if (!health.ok) {
    throw new Error("Public health check did not report ok");
  }
  for (const key of [
    "schemaVersion",
    "uploads",
    "disk",
    "walBytes",
    "sockets",
    "pid",
    "backup",
    "counts",
    "compendiumVersion",
  ]) {
    if (key in health) {
      throw new Error(`Public health check leaked internal detail: ${key}`);
    }
  }
  const unauthHealthDetail = await fetch(`${base}/api/admin/health`);
  if (unauthHealthDetail.status !== 401) {
    throw new Error(`Unauthenticated admin health returned ${unauthHealthDetail.status}`);
  }
  const coverageResponse = await fetch(`${base}/api/compendium/automation-coverage`);
  const coverage = await coverageResponse.json();
  if (!coverageResponse.ok) {
    throw new Error(`Automation coverage returned ${coverageResponse.status}`);
  }
  if (!(coverage.feats?.total > 0) || !(coverage.equipment?.total > 0)) {
    throw new Error("Automation coverage did not count feats and equipment");
  }
  if (coverage.feats.partial + coverage.feats.manual + coverage.feats.unknown <= 0) {
    throw new Error("Automation coverage reported no feat gaps");
  }
  log("automation coverage endpoint reports counts");
  if (healthResponse.headers.get("x-content-type-options") !== "nosniff") {
    throw new Error("Security headers are missing");
  }
  if (!healthResponse.headers.get("content-security-policy")?.includes("script-src 'self'")) {
    throw new Error("Production CSP is missing");
  }
  const evilOrigin = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
    },
    body: JSON.stringify({ username: "nobody", password: "not-a-password" }),
  });
  if (evilOrigin.status !== 403) {
    throw new Error(`Foreign-origin request was not rejected (${evilOrigin.status})`);
  }
  log("security headers and same-origin enforcement are active");

  const manifestResponse = await fetch(`${base}/manifest.webmanifest`);
  const manifest = await manifestResponse.json();
  const manifestType = manifestResponse.headers.get("content-type") ?? "";
  if (!manifestResponse.ok || !manifestType.includes("json")) {
    throw new Error(
      `PWA manifest was not served as JSON (${manifestResponse.status}, ${manifestType})`
    );
  }
  if (manifestResponse.headers.get("cache-control") !== "no-cache") {
    throw new Error("PWA manifest was not served with no-cache");
  }
  if (!manifest.icons?.some((icon) => icon.sizes === "192x192" && icon.type === "image/png")) {
    throw new Error("PWA manifest is missing its 192px PNG icon");
  }
  const offlineResponse = await fetch(`${base}/offline.html`);
  if (!offlineResponse.ok || offlineResponse.headers.get("cache-control") !== "no-cache") {
    throw new Error("Offline shell was not served with no-cache");
  }
  const serviceWorkerResponse = await fetch(`${base}/sw.js`);
  if (
    !serviceWorkerResponse.ok ||
    serviceWorkerResponse.headers.get("cache-control") !== "no-cache"
  ) {
    throw new Error("Service worker was not served with no-cache");
  }
  const serviceWorkerSource = await serviceWorkerResponse.text();
  if (
    !serviceWorkerSource.includes("runehall-shell-") ||
    !serviceWorkerSource.includes("/socket.io")
  ) {
    throw new Error("Service worker cache guard is missing");
  }
  const indexResponse = await fetch(`${base}/`);
  if (!indexResponse.ok || indexResponse.headers.get("cache-control") !== "no-cache") {
    throw new Error("App shell index was not served with no-cache");
  }
  const indexHtml = await indexResponse.text();
  const assetPath = indexHtml.match(/\/assets\/[^"']+\.js/)?.[0];
  if (!assetPath) throw new Error("App shell index has no entry script asset");
  const assetResponse = await fetch(`${base}${assetPath}`);
  const assetCache = assetResponse.headers.get("cache-control") ?? "";
  if (!assetResponse.ok || !assetCache.includes("immutable")) {
    throw new Error(`Hashed asset was not cacheable (${assetResponse.status}, ${assetCache})`);
  }
  log("PWA manifest, no-cache service worker, offline shell, and immutable assets are served");

  const blockedBootstrap = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "smoke_no_token",
      displayName: "No Token",
      password: "smoke-password-123",
    }),
  });
  if (blockedBootstrap.status !== 403) {
    throw new Error(
      `First-account registration without a token returned ${blockedBootstrap.status}`
    );
  }

  const gmRegister = await api("/api/auth/register", {
    method: "POST",
    body: {
      username: "smoke_gm",
      displayName: "Smoke GM",
      password: "smoke-password-123",
      bootstrapToken: "smoke-bootstrap-token",
    },
  });
  const gmCookie = gmRegister.cookie;
  const gm = gmRegister.payload.user;
  log("GM account created");

  const playerRegister = await api("/api/auth/register", {
    method: "POST",
    body: { username: "smoke_player", displayName: "Smoke Player", password: "smoke-password-123" },
  });
  const playerCookie = playerRegister.cookie;
  const player = playerRegister.payload.user;
  log("player account created");

  if (!gm.isAdmin) throw new Error("The first account did not become the instance administrator");
  if (player.isAdmin) throw new Error("A later account was incorrectly made an administrator");

  const anonymousRecovery = await fetch(`${base}/api/auth/recovery-email`);
  if (anonymousRecovery.status !== 401) {
    throw new Error(`Anonymous recovery email read returned ${anonymousRecovery.status}`);
  }
  const invalidRecovery = await fetch(`${base}/api/auth/recovery-email`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: gmCookie },
    body: JSON.stringify({ recoveryEmail: "not-an-address" }),
  });
  if (invalidRecovery.status !== 400) {
    throw new Error(`Invalid recovery email returned ${invalidRecovery.status}`);
  }
  const savedRecovery = await api("/api/auth/recovery-email", {
    method: "PUT",
    cookie: gmCookie,
    body: { recoveryEmail: " Smoke.GM@Example.TEST " },
  });
  if (savedRecovery.payload.recoveryEmail !== "Smoke.GM@example.test") {
    throw new Error("Recovery email was not trimmed/normalized");
  }
  const savedMe = await api("/api/auth/me", { cookie: gmCookie });
  if (Object.hasOwn(savedMe.payload.user, "recoveryEmail")) {
    throw new Error("Public session leaked the private recovery email");
  }
  const removedRecovery = await api("/api/auth/recovery-email", {
    method: "PUT",
    cookie: gmCookie,
    body: { recoveryEmail: null },
  });
  if (removedRecovery.payload.recoveryEmail !== null) {
    throw new Error("Recovery email was not removable");
  }
  log("optional recovery email is private, validated, and removable");

  const healthDetail = await api("/api/admin/health", { cookie: gmCookie });
  if (healthDetail.payload.schemaVersion !== 77) {
    throw new Error(
      `Admin health schema version was ${healthDetail.payload.schemaVersion}, expected 77`
    );
  }
  if (healthDetail.payload.uploads?.status !== "ok") {
    throw new Error(
      `Admin health upload check failed: ${healthDetail.payload.uploads?.error ?? "unknown"}`
    );
  }
  if (!healthDetail.payload.disk || typeof healthDetail.payload.disk.freeBytes !== "number") {
    throw new Error("Admin health did not report free disk space");
  }
  if (
    typeof healthDetail.payload.sockets !== "number" ||
    typeof healthDetail.payload.walBytes !== "number"
  ) {
    throw new Error("Admin health did not report table/socket metrics");
  }
  if (
    healthDetail.payload.backup !== null &&
    typeof healthDetail.payload.backup?.ageSeconds !== "number"
  ) {
    throw new Error("Admin health reported an invalid backup age");
  }
  if (typeof healthDetail.payload.version !== "string" || !healthDetail.payload.version) {
    throw new Error("Admin health did not report the running version");
  }
  const playerHealthDetail = await fetch(`${base}/api/admin/health`, {
    headers: { cookie: playerCookie },
  });
  if (playerHealthDetail.status !== 403) {
    throw new Error(`Player read admin health (${playerHealthDetail.status})`);
  }
  log("administrator health check reports schema, uploads, storage, and sockets");

  const authConfig = await api("/api/auth/config");
  if (!authConfig.payload.registration.canRegister) {
    throw new Error("Open registration was reported as unavailable");
  }
  log("first-user bootstrap granted the administrator role");

  const inviteMode = await api("/api/admin/registration", {
    method: "PUT",
    cookie: gmCookie,
    body: { mode: "invite" },
  });
  if (inviteMode.payload.registration.mode !== "invite") {
    throw new Error("Registration mode did not switch to invite-only");
  }
  const blockedRegister = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "smoke_blocked",
      displayName: "Blocked User",
      password: "smoke-password-123",
    }),
  });
  if (blockedRegister.status !== 400) {
    throw new Error(`Invite-only registration without a code returned ${blockedRegister.status}`);
  }
  const inviteResult = await api("/api/admin/invites", {
    method: "POST",
    cookie: gmCookie,
    body: { note: "smoke invited player", expiresInDays: 1 },
  });
  const registrationInvite = inviteResult.payload.invite;
  const invitedRegister = await api("/api/auth/register", {
    method: "POST",
    body: {
      username: "smoke_invited",
      displayName: "Invited Player",
      password: "smoke-password-123",
      inviteCode: registrationInvite.code,
    },
  });
  const invitedCookie = invitedRegister.cookie;
  const invited = invitedRegister.payload.user;
  const reusedInvite = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "smoke_reuse",
      displayName: "Reuse Attempt",
      password: "smoke-password-123",
      inviteCode: registrationInvite.code,
    }),
  });
  if (reusedInvite.status !== 400) {
    throw new Error(`A used invite code was accepted (${reusedInvite.status})`);
  }
  await api("/api/auth/password", {
    method: "POST",
    cookie: invitedCookie,
    body: { currentPassword: "smoke-password-123", newPassword: "smoke-password-456" },
  });
  const relogin = await api("/api/auth/login", {
    method: "POST",
    body: { username: invited.username, password: "smoke-password-456" },
  });
  if (!relogin.payload.user?.id) throw new Error("Password change did not allow a fresh sign-in");
  await api("/api/admin/registration", {
    method: "PUT",
    cookie: gmCookie,
    body: { mode: "open" },
  });
  const auditResult = await api("/api/admin/audit?limit=100", { cookie: gmCookie });
  const actions = new Set(auditResult.payload.entries.map((entry) => entry.action));
  for (const required of [
    "auth.register",
    "auth.login",
    "auth.password_change",
    "auth.recovery_email_update",
    "admin.invite_create",
  ]) {
    if (!actions.has(required)) throw new Error(`Audit log is missing ${required}`);
  }

  const playerExport = await fetch(`${base}/api/admin/audit/export`, {
    headers: { cookie: playerCookie },
  });
  if (playerExport.status !== 403) {
    throw new Error(`A player could export the audit log (${playerExport.status})`);
  }
  const exportResponse = await fetch(`${base}/api/admin/audit/export`, {
    headers: { cookie: gmCookie },
  });
  if (exportResponse.status !== 200) {
    throw new Error(`Admin audit export failed (${exportResponse.status})`);
  }
  if (!exportResponse.headers.get("content-type")?.includes("text/csv")) {
    throw new Error("Audit export did not return CSV");
  }
  if (!exportResponse.headers.get("content-disposition")?.includes("attachment")) {
    throw new Error("Audit export is missing a download disposition");
  }
  const exportedCsv = await exportResponse.text();
  const csvHeader = "id,created_at,actor_id,actor_name,action,target_type,target_id,detail,ip";
  if (!exportedCsv.startsWith(`${csvHeader}\r\n`)) {
    throw new Error("Audit CSV header is missing or unstable");
  }
  if (!exportedCsv.includes(",auth.login,")) {
    throw new Error("Audit CSV did not include the sign-in entry");
  }
  const filteredExport = await fetch(`${base}/api/admin/audit/export?action=auth.login`, {
    headers: { cookie: gmCookie },
  });
  const filteredCsv = await filteredExport.text();
  if (!filteredCsv.includes(",auth.login,") || filteredCsv.includes(",auth.register,")) {
    throw new Error("Audit CSV action filter did not isolate sign-in entries");
  }

  const invalidRetention = await fetch(`${base}/api/admin/audit/retention`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: gmCookie },
    body: JSON.stringify({ days: "not-a-number" }),
  });
  if (invalidRetention.status !== 400) {
    throw new Error(`Invalid audit retention was accepted (${invalidRetention.status})`);
  }
  const retentionResult = await api("/api/admin/audit/retention", {
    method: "PUT",
    cookie: gmCookie,
    body: { days: 30 },
  });
  if (retentionResult.payload.audit.retentionDays !== 30) {
    throw new Error("Audit retention did not persist");
  }
  if (typeof retentionResult.payload.pruned?.deleted !== "number") {
    throw new Error("Audit retention response did not report a prune count");
  }
  const auditOverview = await api("/api/admin/overview", { cookie: gmCookie });
  if (auditOverview.payload.audit.retentionDays !== 30) {
    throw new Error("Admin overview did not expose audit retention");
  }
  if (auditOverview.payload.audit.total < 1) {
    throw new Error("Admin overview did not expose audit totals");
  }
  const exportAudit = await api("/api/admin/audit?limit=200", { cookie: gmCookie });
  const exportAuditActions = new Set(exportAudit.payload.entries.map((entry) => entry.action));
  for (const required of ["admin.audit_export", "admin.audit_retention"]) {
    if (!exportAuditActions.has(required)) throw new Error(`Audit log is missing ${required}`);
  }
  log("audit CSV export, access control, and retention settings verified");

  const campaignResult = await api("/api/campaigns", {
    method: "POST",
    cookie: gmCookie,
    body: {
      name: "Smoke Test Campaign",
      description: "Temporary verification campaign.",
      ruleset: "expanded",
    },
  });
  const campaign = campaignResult.payload.campaign;
  log("GM created campaign");

  const invitePreview = await api(`/api/invites/${campaign.inviteCode}`);
  if (invitePreview.payload.campaign.id !== campaign.id) throw new Error("Invite preview mismatch");
  log("public invite preview resolves");

  const characterResult = await api("/api/characters", {
    method: "POST",
    cookie: playerCookie,
    body: { name: "Smoke Hero" },
  });
  const character = characterResult.payload.character;
  if (character.data?.wealthBudgetCp !== 1500) {
    throw new Error("New character did not start with the level-1 wealth budget");
  }
  const joinResult = await api("/api/campaigns/join", {
    method: "POST",
    cookie: playerCookie,
    body: { code: campaign.inviteCode, characterId: character.id },
  });
  if (joinResult.payload.campaign.role !== "player")
    throw new Error("Player role missing after join");
  if (joinResult.payload.character?.data?.contentMode !== "expanded") {
    throw new Error("Player character did not inherit the campaign ruleset");
  }
  log("player joined and inherited the expanded campaign ruleset");

  const gmCampaigns = await api("/api/campaigns", { cookie: gmCookie });
  const playerCampaigns = await api("/api/campaigns", { cookie: playerCookie });
  if (!gmCampaigns.payload.campaigns.some((entry) => entry.id === campaign.id)) {
    throw new Error("Campaign missing from GM My Campaigns");
  }
  if (!playerCampaigns.payload.campaigns.some((entry) => entry.id === campaign.id)) {
    throw new Error("Campaign missing from player My Campaigns");
  }
  log("campaign appears in both My Campaigns lists");

  const table = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const scene = table.payload.scenes[0];
  if (!scene) throw new Error("Campaign did not receive a default scene");
  // The general table checks below exercise public tokens and initiative; keep
  // fog coverage isolated to the dedicated fog privacy scene.
  await api(`/api/scenes/${scene.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: { fogEnabled: false },
  });
  const playerCharacter = table.payload.characters.find((entry) => entry.id === character.id);
  if (!playerCharacter) throw new Error("Player character missing from GM table snapshot");
  log("GM table snapshot contains the player's character");

  if (typeof table.payload.revision !== "number") {
    throw new Error("Table snapshot did not include a campaign revision");
  }
  const saveBase = playerCharacter;
  const savedSheet = await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: saveBase.data, expectedRevision: saveBase.revision },
  });
  if (savedSheet.payload.character.revision !== saveBase.revision + 1) {
    throw new Error("Character revision did not increment after a save");
  }
  if (!(savedSheet.payload.character.summary?.validationErrors > 0)) {
    throw new Error("Saved character summary did not report its required choices");
  }
  const staleSave = await fetch(`${base}/api/characters/${character.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ data: saveBase.data, expectedRevision: saveBase.revision }),
  });
  if (staleSave.status !== 409) {
    throw new Error(`A stale character save was not rejected (${staleSave.status})`);
  }
  const forcedSave = await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: saveBase.data, force: true },
  });
  if (!forcedSave.payload.character.revision) {
    throw new Error("Forced character overwrite did not return a revision");
  }
  const revisedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (revisedTable.payload.revision <= table.payload.revision) {
    throw new Error("Campaign revision did not advance after a character save");
  }
  log("character saves use optimistic revisions and reject stale writes");

  const overrideDraft = JSON.parse(JSON.stringify(forcedSave.payload.character.data));
  overrideDraft.featPrerequisiteOverrides = {
    "feat:KxaYlC50zzHysJj8": "smoke GM override",
  };
  const forbiddenOverride = await fetch(`${base}/api/characters/${character.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ data: overrideDraft, force: true }),
  });
  if (forbiddenOverride.status !== 403) {
    throw new Error(`A player changed a GM prerequisite override (${forbiddenOverride.status})`);
  }
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: gmCookie,
    body: { data: overrideDraft, force: true },
  });
  const overrideAudit = await api("/api/admin/audit?limit=50", { cookie: gmCookie });
  if (
    !overrideAudit.payload.entries.some(
      (entry) =>
        entry.action === "character.prerequisite_override" &&
        entry.targetId === character.id &&
        entry.detail.includes("smoke GM override")
    )
  ) {
    throw new Error("GM prerequisite override was not recorded in the audit log");
  }
  const playerKeepsOverride = JSON.parse(JSON.stringify(overrideDraft));
  playerKeepsOverride.play.hp = 9;
  const keptOverrideSave = await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: playerKeepsOverride, force: true },
  });
  if (
    keptOverrideSave.payload.character.data.featPrerequisiteOverrides?.["feat:KxaYlC50zzHysJj8"] !==
    "smoke GM override"
  ) {
    throw new Error(
      "An unchanged GM prerequisite override blocked or disappeared on a player save"
    );
  }
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: gmCookie,
    body: { data: forcedSave.payload.character.data, force: true },
  });
  log("GM prerequisite overrides are GM-only, audited, and preserved on player saves");

  const restDraft = JSON.parse(JSON.stringify(forcedSave.payload.character.data));
  restDraft.play.hp = 0;
  restDraft.play.tempHp = 4;
  restDraft.play.heroPoints = 2;
  restDraft.play.focusPoints = 0;
  restDraft.play.conditions = [
    { name: "Fatigued", value: null, duration: null },
    { name: "Drained", value: 2, duration: null },
  ];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: restDraft, force: true },
  });

  const playerRest = await fetch(`${base}/api/campaigns/${campaign.id}/long-rest`, {
    method: "POST",
    headers: { cookie: playerCookie },
  });
  if (playerRest.status !== 403) {
    throw new Error(`A player was able to rest the party (${playerRest.status})`);
  }

  const partyRest = await api(`/api/campaigns/${campaign.id}/long-rest`, {
    method: "POST",
    cookie: gmCookie,
  });
  const restedCharacter = partyRest.payload.characters.find((entry) => entry.id === character.id);
  if (!restedCharacter) throw new Error("Party long rest did not return the character");
  if (restedCharacter.data.play.tempHp !== 0) {
    throw new Error("Party long rest did not clear temporary HP");
  }
  if (restedCharacter.data.play.heroPoints !== 2) {
    throw new Error("Party long rest changed hero points");
  }
  if (restedCharacter.data.play.conditions.some((entry) => entry.name === "Fatigued")) {
    throw new Error("Party long rest did not remove fatigued");
  }
  const drained = restedCharacter.data.play.conditions.find((entry) => entry.name === "Drained");
  if (!drained || drained.value !== 1) {
    throw new Error("Party long rest did not reduce drained by 1");
  }
  if (restedCharacter.summary.currentHp !== restedCharacter.summary.hp) {
    throw new Error("Party long rest did not heal the character to maximum HP");
  }
  if (partyRest.payload.rested < 1) {
    throw new Error("Party long rest reported no characters rested");
  }
  if (partyRest.payload.skipped !== 0) {
    throw new Error("Party long rest skipped a valid character");
  }
  if (partyRest.payload.preparationsPending !== 0) {
    throw new Error("Party long rest marked a non-prepared character as pending");
  }
  log("party long rest is GM-only and heals, clears temporary HP, and reduces conditions");

  const effectsDraft = JSON.parse(JSON.stringify(forcedSave.payload.character.data));
  effectsDraft.play.fastHealing = 4;
  effectsDraft.play.fastHealingActive = true;
  effectsDraft.play.fastHealingNote = "  while below half HP  ";
  effectsDraft.play.regeneration = 6;
  effectsDraft.play.regenerationActive = true;
  effectsDraft.play.regenerationDeactivatedBy = ["Fire Damage", "acid"];
  const effectsSave = await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: effectsDraft, force: true },
  });
  const savedPlay = effectsSave.payload.character.data.play;
  if (
    savedPlay.fastHealing !== 4 ||
    savedPlay.fastHealingActive !== true ||
    savedPlay.fastHealingNote !== "while below half HP" ||
    savedPlay.regeneration !== 6 ||
    savedPlay.regenerationActive !== true ||
    savedPlay.regenerationDeactivatedBy.length !== 2 ||
    savedPlay.regenerationDeactivatedBy[0] !== "fire" ||
    savedPlay.regenerationDeactivatedBy[1] !== "acid"
  ) {
    throw new Error("Character fast healing/regeneration effects did not round-trip");
  }
  log("character saves preserve fast healing, regeneration, and suppression types");

  const playerLevelChange = await fetch(`${base}/api/characters/${character.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      data: { ...forcedSave.payload.character.data, level: 3 },
      force: true,
    }),
  });
  if (playerLevelChange.status !== 403) {
    throw new Error("Player was able to change a campaign character's level");
  }
  log("players cannot change campaign character levels");

  const exported = await api(`/api/campaigns/${campaign.id}/export`, { cookie: gmCookie });
  if (exported.payload.format !== "runehall-campaign" || !exported.payload.characters?.length) {
    throw new Error("Campaign export did not contain the expected data");
  }
  log("GM exported a portable campaign archive");

  const imported = await api("/api/campaigns/import", {
    method: "POST",
    cookie: gmCookie,
    body: { ...exported.payload, linkMembers: true },
  });
  const importedCampaign = imported.payload.campaign;
  if (!importedCampaign || importedCampaign.id === campaign.id) {
    throw new Error("Campaign import did not create a new campaign");
  }
  if (!imported.payload.stats?.characters || !imported.payload.stats?.scenes) {
    throw new Error("Campaign import did not report the expected content");
  }
  const importedDetails = await api(`/api/campaigns/${importedCampaign.id}`, { cookie: gmCookie });
  if (importedDetails.payload.characters[0]?.userId !== player.id) {
    throw new Error("Imported character ownership was not remapped to the local player");
  }
  log("campaign import created a new campaign and remapped ownership");

  const oversizedImport = await fetch(`${base}/api/campaigns/import`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: gmCookie },
    body: JSON.stringify({
      format: "runehall-campaign",
      padding: "x".repeat(4 * 1024 * 1024),
    }),
  });
  const oversizedImportPayload = await oversizedImport.json().catch(() => ({}));
  if (
    oversizedImport.status !== 413 ||
    !String(oversizedImportPayload.error).includes("limited to 4 MB")
  ) {
    throw new Error(
      `An oversized campaign import was not rejected with a clear limit (${oversizedImport.status}): ${JSON.stringify(oversizedImportPayload)}`
    );
  }
  log("oversized campaign imports are rejected before parsing");

  const pathbuilderBuild = {
    name: "Smoke Pathbuilder Hero",
    class: "Fighter",
    level: 1,
    ancestry: "Human",
    heritage: "Versatile Human",
    background: "Warrior",
    keyability: "str",
    abilities: {
      str: 18,
      dex: 14,
      con: 14,
      int: 10,
      wis: 12,
      cha: 8,
      breakdown: {
        ancestryFree: ["Str", "Dex"],
        ancestryBoosts: [],
        ancestryFlaws: [],
        backgroundBoosts: ["Str", "Con"],
        classBoosts: ["Str"],
        mapLevelledBoosts: { 1: ["Str", "Dex", "Con", "Wis"] },
      },
    },
    proficiencies: { athletics: 2, acrobatics: 2 },
    feats: [["Toughness", null, "General Feat", 1]],
    equipment: [["Backpack", 1, "Invested"]],
    weapons: [],
    armor: [],
    money: { gp: 5, sp: 0, cp: 0 },
    spellCasters: [],
    focus: {},
  };
  const pathbuilderImport = await api("/api/characters/import/pathbuilder", {
    method: "POST",
    cookie: playerCookie,
    body: { json: JSON.stringify({ success: true, build: pathbuilderBuild }) },
  });
  const importedHero = pathbuilderImport.payload.character;
  if (
    !importedHero?.id ||
    importedHero.name !== "Smoke Pathbuilder Hero" ||
    importedHero.data?.level !== 1 ||
    !importedHero.data?.ancestryId ||
    !Object.values(importedHero.data?.featChoices ?? {}).flat().length ||
    importedHero.data?.feats?.general?.["1"] ||
    !importedHero.data?.equipment?.length ||
    !importedHero.summary ||
    importedHero.summary.level !== 1 ||
    importedHero.summary.hp <= 0 ||
    importedHero.data?.wealthBudgetCp !== null
  ) {
    throw new Error("Pathbuilder import did not create the expected draft or summary");
  }
  if (pathbuilderImport.payload.report?.unmatched?.length) {
    throw new Error(
      `Pathbuilder import left names unmatched: ${pathbuilderImport.payload.report.unmatched.join(", ")}`
    );
  }
  const pathbuilderExport = await api(`/api/characters/${importedHero.id}/export/pathbuilder`, {
    cookie: playerCookie,
  });
  if (
    pathbuilderExport.payload.success !== true ||
    pathbuilderExport.payload.build?.name !== "Smoke Pathbuilder Hero"
  ) {
    throw new Error("Pathbuilder export did not contain the expected build");
  }
  const pathbuilderRoundTrip = await api("/api/characters/import/pathbuilder", {
    method: "POST",
    cookie: playerCookie,
    body: { json: pathbuilderExport.payload },
  });
  const roundTripHero = pathbuilderRoundTrip.payload.character;
  if (
    !roundTripHero?.id ||
    roundTripHero.name !== "Smoke Pathbuilder Hero" ||
    roundTripHero.data?.ancestryId !== importedHero.data.ancestryId ||
    roundTripHero.data?.classId !== importedHero.data.classId ||
    roundTripHero.data?.level !== importedHero.data.level ||
    pathbuilderRoundTrip.payload.report?.unmatched?.length
  ) {
    throw new Error("Pathbuilder export did not round-trip through the import route");
  }
  await api(`/api/characters/${roundTripHero.id}`, { method: "DELETE", cookie: playerCookie });
  const runehallExport = await api(`/api/characters/${importedHero.id}/export/runehall`, {
    cookie: playerCookie,
  });
  if (
    runehallExport.payload.format !== "runehall-character" ||
    runehallExport.payload.data?.name !== "Smoke Pathbuilder Hero"
  ) {
    throw new Error("Runehall character export did not contain the expected draft");
  }
  const foundryExport = await api(`/api/characters/${importedHero.id}/export/foundry`, {
    cookie: playerCookie,
  });
  if (
    foundryExport.payload.type !== "character" ||
    foundryExport.payload.name !== "Smoke Pathbuilder Hero" ||
    foundryExport.payload.flags?.runehall?.format !== "runehall-foundry-actor" ||
    !Array.isArray(foundryExport.payload.items) ||
    !foundryExport.payload.items.some((item) => item.type === "class" && item.name === "Fighter")
  ) {
    throw new Error("Foundry actor export did not contain the expected actor data");
  }
  const forbiddenExport = await fetch(
    `${base}/api/characters/${importedHero.id}/export/pathbuilder`,
    { headers: { cookie: gmCookie } }
  );
  if (forbiddenExport.status !== 403) {
    throw new Error(`An unrelated user could export a character (${forbiddenExport.status})`);
  }
  const doubleEncoded = await api("/api/characters/import/pathbuilder", {
    method: "POST",
    cookie: playerCookie,
    body: { json: JSON.stringify(JSON.stringify({ success: true, build: pathbuilderBuild })) },
  });
  if (doubleEncoded.payload.character?.name !== "Smoke Pathbuilder Hero") {
    throw new Error("Double-encoded Pathbuilder JSON did not create the expected draft");
  }
  await api(`/api/characters/${doubleEncoded.payload.character.id}`, {
    method: "DELETE",
    cookie: playerCookie,
  });
  const badPathbuilder = await fetch(`${base}/api/characters/import/pathbuilder`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ json: "{not json" }),
  });
  if (badPathbuilder.status !== 400) {
    throw new Error(`Invalid Pathbuilder JSON was accepted (${badPathbuilder.status})`);
  }
  const wrongShape = await fetch(`${base}/api/characters/import/pathbuilder`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ json: JSON.stringify({ hello: "world" }) }),
  });
  if (wrongShape.status !== 400) {
    throw new Error(`Non-Pathbuilder JSON was accepted (${wrongShape.status})`);
  }
  await api(`/api/characters/${importedHero.id}`, { method: "DELETE", cookie: playerCookie });
  log(
    "Pathbuilder JSON import creates a mapped character, accepts nested encodings, and rejects invalid JSON"
  );

  const swordSearch = await api("/api/compendium/equipment?q=longsword&limit=1", {
    cookie: gmCookie,
  });
  const sword = swordSearch.payload.items[0];
  if (!sword) throw new Error("Smoke equipment search returned no longsword");
  const transferSetup = JSON.parse(JSON.stringify(forcedSave.payload.character.data));
  transferSetup.equipment = [{ itemId: sword.id, quantity: 2, equipped: false }];
  transferSetup.currency = { gp: 5, sp: 0, cp: 0 };
  transferSetup.wealthBudgetCp = null;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: transferSetup, force: true },
  });

  const quartermaster = (
    await api("/api/characters", {
      method: "POST",
      cookie: gmCookie,
      body: { name: "Smoke Quartermaster", campaignId: campaign.id },
    })
  ).payload.character;
  const forgedTransfer = await fetch(`${base}/api/characters/${character.id}/transfer`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      toCharacterId: quartermaster.id,
      itemId: sword.id,
      quantity: 1,
      currency: { gp: 999, sp: 0, cp: 0 },
      data: {
        ...transferSetup,
        equipment: [{ itemId: sword.id, quantity: 99, equipped: false }],
        currency: { gp: 999, sp: 0, cp: 0 },
      },
    }),
  });
  if (forgedTransfer.status !== 400) {
    throw new Error("A fabricated source draft was accepted by the transfer route");
  }
  const transferResult = await api(`/api/characters/${character.id}/transfer`, {
    method: "POST",
    cookie: playerCookie,
    body: {
      toCharacterId: quartermaster.id,
      itemId: sword.id,
      quantity: 1,
      currency: { gp: 2, sp: 0, cp: 0 },
      force: true,
    },
  });
  const transferredFrom = transferResult.payload.from;
  const transferredTo = transferResult.payload.to;
  if (transferredFrom.data.equipment.find((entry) => entry.itemId === sword.id)?.quantity !== 1) {
    throw new Error("Source stack was not reduced by the transfer");
  }
  if (transferredFrom.data.currency.gp !== 3) {
    throw new Error("Source coins were not reduced by the transfer");
  }
  if (
    transferredTo.data.equipment.find((entry) => entry.itemId === sword.id)?.quantity !== 1 ||
    transferredTo.data.currency.gp !== 2
  ) {
    throw new Error("Target character did not receive the item and coins");
  }
  if (transferredFrom.data.wealthBudgetCp !== null || transferredTo.data.wealthBudgetCp !== null) {
    throw new Error("A transfer did not end the creation wealth budget");
  }

  const customSource = JSON.parse(JSON.stringify(transferredFrom.data));
  customSource.customItems = [
    { id: "custom:smoke-token", name: "Smoke Token", description: "A test token." },
  ];
  customSource.equipment = [
    ...customSource.equipment,
    { itemId: "custom:smoke-token", quantity: 1, equipped: false, runes: [] },
  ];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: customSource, force: true },
  });
  const customTransfer = await api(`/api/characters/${character.id}/transfer`, {
    method: "POST",
    cookie: playerCookie,
    body: {
      toCharacterId: quartermaster.id,
      itemId: "custom:smoke-token",
      quantity: 1,
      force: true,
    },
  });
  if (
    !customTransfer.payload.to.data.customItems.some((entry) => entry.id === "custom:smoke-token")
  ) {
    throw new Error("Custom item definition did not transfer with the item");
  }
  if (
    customTransfer.payload.from.data.customItems.some((entry) => entry.id === "custom:smoke-token")
  ) {
    throw new Error("Transferred custom item definition was left on the source");
  }

  const playerTarget = await api(`/api/characters/${quartermaster.id}`, { cookie: playerCookie });
  if (playerTarget.payload.character.name !== "Smoke Quartermaster") {
    throw new Error("Player could not read the receiving character");
  }
  const stolenTransfer = await fetch(`${base}/api/characters/${quartermaster.id}/transfer`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ toCharacterId: character.id, currency: { gp: 1 } }),
  });
  if (stolenTransfer.status !== 403) {
    throw new Error("Player could give items from a character they do not control");
  }
  log("inventory stacks and coins transferred between campaign characters");

  const characterDuplicateResult = await api(`/api/characters/${character.id}/duplicate`, {
    method: "POST",
    cookie: playerCookie,
  });
  const duplicateCharacterRecord = characterDuplicateResult.payload.character;
  if (
    duplicateCharacterRecord.id === character.id ||
    duplicateCharacterRecord.name !== `${transferredFrom.data.name} (copy)` ||
    duplicateCharacterRecord.campaignId !== campaign.id ||
    duplicateCharacterRecord.data.currency.gp !== transferredFrom.data.currency.gp ||
    duplicateCharacterRecord.data.equipment.find((entry) => entry.itemId === sword.id)?.quantity !==
      1
  ) {
    throw new Error("Character duplication did not copy the campaign gear and coins");
  }
  const duplicateAudit = await api("/api/admin/audit?action=character.duplicate&limit=10", {
    cookie: gmCookie,
  });
  if (
    !duplicateAudit.payload.entries.some((entry) => entry.targetId === duplicateCharacterRecord.id)
  ) {
    throw new Error("Character duplication was not recorded in the audit log");
  }
  const stolenDuplicate = await fetch(`${base}/api/characters/${quartermaster.id}/duplicate`, {
    method: "POST",
    headers: { cookie: playerCookie },
  });
  if (stolenDuplicate.status !== 403) {
    throw new Error("Player could duplicate a character they do not control");
  }
  await api(`/api/characters/${duplicateCharacterRecord.id}`, {
    method: "DELETE",
    cookie: playerCookie,
  });
  log("character duplication copies campaign gear and coins and is audit logged");

  await api(`/api/campaigns/${campaign.id}/journal`, {
    method: "POST",
    cookie: gmCookie,
    body: {
      title: "Smoke Handout",
      content: "A shared clue.",
      visible: true,
      kind: "handout",
      attachments: [{ name: "Map", url: "/uploads/smoke-map.png", mimeType: "image/png" }],
    },
  });
  await api(`/api/campaigns/${campaign.id}/journal`, {
    method: "POST",
    cookie: gmCookie,
    body: { title: "Smoke Secret Handout", content: "GM only.", visible: false, kind: "handout" },
  });
  const playerJournal = await api(`/api/campaigns/${campaign.id}/journal`, {
    cookie: playerCookie,
  });
  const sharedHandout = playerJournal.payload.entries.find(
    (entry) => entry.title === "Smoke Handout"
  );
  if (
    !sharedHandout ||
    sharedHandout.kind !== "handout" ||
    sharedHandout.attachments.length !== 1
  ) {
    throw new Error("Shared handout or attachment missing from the player journal");
  }
  if (playerJournal.payload.entries.some((entry) => entry.title === "Smoke Secret Handout")) {
    throw new Error("Player received a GM-only handout");
  }
  log("shared handout reached the player with its attachment");

  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlwAAAABJRU5ErkJggg==",
    "base64"
  );
  const uploadImageFile = async (name) => {
    const form = new FormData();
    form.append("file", new Blob([pixel], { type: "image/png" }), name);
    const response = await fetch(`${base}/api/uploads`, {
      method: "POST",
      headers: { cookie: gmCookie, "x-campaign-id": campaign.id },
      body: form,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(`Asset upload failed (${response.status}): ${JSON.stringify(payload)}`);
    return payload;
  };
  const firstAsset = await uploadImageFile("smoke-asset.png");
  const initialAssets = await api(`/api/campaigns/${campaign.id}/assets`, { cookie: gmCookie });
  const unusedAsset = initialAssets.payload.assets.find(
    (asset) => asset.filename === firstAsset.filename
  );
  if (!unusedAsset || !unusedAsset.unused || !unusedAsset.deletable) {
    throw new Error("Uploaded asset did not appear as unused and deletable");
  }
  await api(`/api/campaigns/${campaign.id}/journal`, {
    method: "POST",
    cookie: gmCookie,
    body: {
      title: "Smoke Asset Handout",
      content: "Uses a library image.",
      visible: true,
      kind: "handout",
      attachments: [{ name: "Library image", url: firstAsset.url, mimeType: firstAsset.mimeType }],
    },
  });
  const usedAssets = await api(`/api/campaigns/${campaign.id}/assets`, { cookie: gmCookie });
  const usedAsset = usedAssets.payload.assets.find(
    (asset) => asset.filename === firstAsset.filename
  );
  if (
    !usedAsset ||
    usedAsset.unused ||
    usedAsset.deletable ||
    !usedAsset.usage.includes("Journal: Smoke Asset Handout")
  ) {
    throw new Error("Asset usage was not reflected in the library");
  }
  const attachedDelete = await fetch(
    `${base}/api/campaigns/${campaign.id}/assets/${encodeURIComponent(firstAsset.filename)}`,
    { method: "DELETE", headers: { cookie: gmCookie } }
  );
  if (attachedDelete.status !== 409) throw new Error("Referenced asset could be deleted");
  const secondAsset = await uploadImageFile("smoke-unused-asset.png");
  const removedAsset = await api(
    `/api/campaigns/${campaign.id}/assets/${encodeURIComponent(secondAsset.filename)}`,
    { method: "DELETE", cookie: gmCookie }
  );
  if (!removedAsset.payload.ok) throw new Error("Unused asset was not deleted");
  const remainingAssets = await api(`/api/campaigns/${campaign.id}/assets`, { cookie: gmCookie });
  if (remainingAssets.payload.assets.some((asset) => asset.filename === secondAsset.filename)) {
    throw new Error("Deleted asset remained in the library");
  }
  const playerAssets = await fetch(`${base}/api/campaigns/${campaign.id}/assets`, {
    headers: { cookie: playerCookie },
  });
  if (playerAssets.status !== 403) throw new Error("Player could read the GM asset library");
  log("campaign assets track usage and delete unused files");

  const selfContainedExport = await api(`/api/campaigns/${campaign.id}/export?selfContained=1`, {
    cookie: gmCookie,
  });
  if (!selfContainedExport.payload.assets?.includes("/uploads/smoke-map.png")) {
    throw new Error("Campaign export omitted a journal attachment URL");
  }
  const embedded = selfContainedExport.payload.embeddedAssets?.[firstAsset.url];
  if (embedded !== pixel.toString("base64")) {
    throw new Error("Self-contained export did not embed the referenced asset");
  }
  const importedArchive = await api("/api/campaigns/import", {
    method: "POST",
    cookie: gmCookie,
    body: selfContainedExport.payload,
  });
  if (importedArchive.payload.stats.embeddedAssets < 1) {
    throw new Error("Import did not restore embedded assets");
  }
  const importedAssets = await api(`/api/campaigns/${importedArchive.payload.campaign.id}/assets`, {
    cookie: gmCookie,
  });
  if (!importedAssets.payload.assets.length) {
    throw new Error("Imported campaign did not register the embedded asset");
  }
  await api(`/api/campaigns/${importedArchive.payload.campaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: importedArchive.payload.campaign.name },
  });
  log("self-contained archive embeds and restores uploaded files");

  const uploadsPath = path.join(tempDir, "uploads");
  const filesBeforeRejects = new Set(fs.existsSync(uploadsPath) ? fs.readdirSync(uploadsPath) : []);
  const rawUpload = async ({
    body,
    mimeType = "image/png",
    filename = "edge.png",
    cookie = gmCookie,
    campaignId = campaign.id,
  }) => {
    const form = new FormData();
    form.append("file", new Blob([body], { type: mimeType }), filename);
    const response = await fetch(`${base}/api/uploads`, {
      method: "POST",
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(campaignId ? { "x-campaign-id": campaignId } : {}),
      },
      body: form,
    });
    const payload = await response.json().catch(() => ({}));
    return { status: response.status, payload };
  };

  const notAnImage = await rawUpload({ body: Buffer.from("<script>alert(1)</script>") });
  if (notAnImage.status !== 415) {
    throw new Error(`Non-image upload was accepted (${notAnImage.status})`);
  }
  const mismatchedType = await rawUpload({
    body: pixel,
    mimeType: "image/jpeg",
    filename: "mismatch.jpg",
  });
  if (mismatchedType.status !== 415) {
    throw new Error(`Mismatched image type was accepted (${mismatchedType.status})`);
  }
  const unsupportedType = await rawUpload({
    body: pixel,
    mimeType: "text/plain",
    filename: "note.txt",
  });
  if (unsupportedType.status !== 415) {
    throw new Error(`Unsupported upload type was accepted (${unsupportedType.status})`);
  }
  const emptyUpload = await rawUpload({ body: Buffer.alloc(0) });
  if (emptyUpload.status !== 400) {
    throw new Error(`Empty upload was accepted (${emptyUpload.status})`);
  }
  const hugeDimensions = Buffer.from(pixel);
  hugeDimensions.writeUInt32BE(12_001, 16);
  hugeDimensions.writeUInt32BE(1, 20);
  const oversizedDimensions = await rawUpload({ body: hugeDimensions });
  if (oversizedDimensions.status !== 413) {
    throw new Error(`Oversized dimensions were accepted (${oversizedDimensions.status})`);
  }
  const oversizedFile = Buffer.concat([pixel, Buffer.alloc(15 * 1024 * 1024)]);
  const oversized = await rawUpload({ body: oversizedFile, filename: "huge.png" });
  if (oversized.status !== 400 && oversized.status !== 413) {
    throw new Error(`Oversized file was accepted (${oversized.status})`);
  }
  const unauthenticated = await rawUpload({ body: pixel, cookie: null });
  if (unauthenticated.status !== 401) {
    throw new Error(`Unauthenticated upload was accepted (${unauthenticated.status})`);
  }
  const foreignCampaign = await rawUpload({
    body: pixel,
    cookie: playerCookie,
    campaignId: "campaign_missing",
  });
  if (foreignCampaign.status !== 403) {
    throw new Error(`Upload to a foreign campaign was accepted (${foreignCampaign.status})`);
  }
  const filesAfterRejects = new Set(fs.existsSync(uploadsPath) ? fs.readdirSync(uploadsPath) : []);
  const leaked = [...filesAfterRejects].filter((file) => !filesBeforeRejects.has(file));
  if (leaked.length) {
    throw new Error(`Rejected uploads left files behind: ${leaked.join(", ")}`);
  }
  log("upload validation rejects bad types, sizes, and foreign campaigns without leaking files");

  const gmSocket = await connectSocket(gmCookie);
  const playerSocket = await connectSocket(playerCookie);
  await emitAck(gmSocket, "campaign:join", { campaignId: campaign.id });
  await emitAck(playerSocket, "campaign:join", { campaignId: campaign.id });
  log("both realtime sockets joined the campaign");

  const moveTargetCampaign = (
    await api("/api/campaigns", {
      method: "POST",
      cookie: gmCookie,
      body: { name: "Smoke Move Target", ruleset: "core" },
    })
  ).payload.campaign;
  await api("/api/campaigns/join", {
    method: "POST",
    cookie: playerCookie,
    body: { code: moveTargetCampaign.inviteCode },
  });
  const movingHeroInitial = (
    await api("/api/characters", {
      method: "POST",
      cookie: playerCookie,
      body: { name: "Smoke Moving Hero", campaignId: campaign.id },
    })
  ).payload.character;
  const movingHero = (
    await api(`/api/characters/${movingHeroInitial.id}`, {
      method: "PUT",
      cookie: playerCookie,
      body: {
        expectedRevision: movingHeroInitial.revision,
        data: {
          ...movingHeroInitial.data,
          companions: [
            {
              id: "comp_smoke_move",
              name: "Move Wolf",
              kind: "animal",
              level: 1,
              hpCurrent: 8,
              hpMax: 8,
              ac: 15,
              monsterId: null,
              commands: "",
              notes: "",
            },
          ],
        },
      },
    })
  ).payload.character;
  const movingToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Smoke Moving Hero", characterId: movingHero.id, x: 220, y: 220, size: 1 },
  });
  const movingCompanionToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Move Wolf",
      companionId: "comp_smoke_move",
      x: 260,
      y: 220,
      size: 1,
    },
  });
  if (!movingToken || !movingCompanionToken) {
    throw new Error("Could not place linked tokens for the move-campaign smoke test");
  }
  const foreignCompanionOwnerInitial = (
    await api("/api/characters", {
      method: "POST",
      cookie: gmCookie,
      body: { name: "Smoke Companion Owner", campaignId: campaign.id },
    })
  ).payload.character;
  const foreignCompanionOwner = (
    await api(`/api/characters/${foreignCompanionOwnerInitial.id}`, {
      method: "PUT",
      cookie: gmCookie,
      body: {
        expectedRevision: foreignCompanionOwnerInitial.revision,
        data: {
          ...foreignCompanionOwnerInitial.data,
          companions: [
            {
              id: "comp_smoke_foreign",
              name: "Foreign Wolf",
              kind: "animal",
              level: 1,
              hpCurrent: 8,
              hpMax: 8,
              ac: 15,
              monsterId: null,
              commands: "",
              notes: "",
            },
          ],
        },
      },
    })
  ).payload.character;
  const collidingCompanionSave = await fetch(`${base}/api/characters/${movingHero.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      expectedRevision: movingHero.revision,
      data: {
        ...movingHero.data,
        companions: [
          {
            ...movingHero.data.companions[0],
            id: "comp_smoke_foreign",
          },
        ],
      },
    }),
  });
  if (collidingCompanionSave.status !== 409) {
    throw new Error(
      `A duplicate companion ID across characters was accepted (${collidingCompanionSave.status})`
    );
  }
  const foreignCompanionToken = await emitAck(playerSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { companionId: "comp_smoke_foreign", x: 300, y: 220, size: 1 },
  });
  if (foreignCompanionToken !== null) {
    throw new Error("A player placed another character's companion token");
  }
  const companionAndForeignCharacter = await emitAck(playerSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      companionId: "comp_smoke_move",
      characterId: foreignCompanionOwner.id,
      x: 300,
      y: 220,
      size: 1,
    },
  });
  if (companionAndForeignCharacter !== null) {
    throw new Error("A player attached a companion to another player's character token");
  }
  log("companion IDs and companion token placement are owner-scoped");
  const staleMove = await fetch(`${base}/api/characters/${movingHero.id}/move-campaign`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      campaignId: moveTargetCampaign.id,
      expectedRevision: movingHero.revision - 1,
    }),
  });
  if (staleMove.status !== 409) {
    throw new Error(`A stale character move was accepted (${staleMove.status})`);
  }
  const stolenMove = await fetch(`${base}/api/characters/${quartermaster.id}/move-campaign`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      campaignId: moveTargetCampaign.id,
      expectedRevision: quartermaster.revision,
    }),
  });
  if (stolenMove.status !== 403) {
    throw new Error(`A player moved another owner's character (${stolenMove.status})`);
  }
  const outOfScopeHero = (
    await api("/api/characters", {
      method: "POST",
      cookie: playerCookie,
      body: { name: "Smoke Out Of Scope", campaignId: campaign.id },
    })
  ).payload.character;
  const outOfScopeSaved = await api(`/api/characters/${outOfScopeHero.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: {
      expectedRevision: outOfScopeHero.revision,
      data: { ...outOfScopeHero.data, ancestryId: "anc:Cg1AMgp3zrGmimWd" },
    },
  });
  const blockedMove = await fetch(`${base}/api/characters/${outOfScopeHero.id}/move-campaign`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({
      campaignId: moveTargetCampaign.id,
      expectedRevision: outOfScopeSaved.payload.character.revision,
    }),
  });
  if (blockedMove.status !== 409) {
    throw new Error(
      `An out-of-ruleset character moved into a core campaign (${blockedMove.status})`
    );
  }
  const removedEvent = waitForEvent(
    playerSocket,
    "character:removed",
    (event) => event.characterId === movingHero.id
  );
  const createdEvent = waitForEvent(
    playerSocket,
    "character:created",
    (event) => event.character?.id === movingHero.id
  );
  const movedResult = await api(`/api/characters/${movingHero.id}/move-campaign`, {
    method: "POST",
    cookie: playerCookie,
    body: {
      campaignId: moveTargetCampaign.id,
      expectedRevision: movingHero.revision,
    },
  });
  await Promise.all([removedEvent, createdEvent]);
  if (
    movedResult.payload.character?.campaignId !== moveTargetCampaign.id ||
    movedResult.payload.fromCampaignId !== campaign.id ||
    movedResult.payload.unlinkedTokens !== 2
  ) {
    throw new Error("Move-campaign response did not report the new campaign and unlinked tokens");
  }
  const sourceAfterMove = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const targetAfterMove = await api(`/api/campaigns/${moveTargetCampaign.id}/table`, {
    cookie: gmCookie,
  });
  if (
    sourceAfterMove.payload.characters.some((entry) => entry.id === movingHero.id) ||
    !targetAfterMove.payload.characters.some((entry) => entry.id === movingHero.id)
  ) {
    throw new Error("Moved character did not leave the source party and join the target party");
  }
  for (const tokenId of [movingToken.id, movingCompanionToken.id]) {
    const token = sourceAfterMove.payload.tokens.find((entry) => entry.id === tokenId);
    if (
      !token ||
      token.characterId !== null ||
      token.companionId !== null ||
      token.ownerId !== null
    ) {
      throw new Error("Linked tokens were not unlinked from the source campaign after a move");
    }
  }
  const unlinkedTokenDeletes = Promise.all(
    [movingToken.id, movingCompanionToken.id].map((tokenId) =>
      waitForEvent(gmSocket, "token:deleted", (event) => event.tokenId === tokenId)
    )
  );
  for (const tokenId of [movingToken.id, movingCompanionToken.id]) {
    gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId });
  }
  await unlinkedTokenDeletes;
  const blockedCharacter = await api(`/api/characters/${outOfScopeHero.id}`, {
    cookie: playerCookie,
  });
  if (blockedCharacter.payload.character.campaignId !== campaign.id) {
    throw new Error("A rejected character move changed the character's campaign");
  }
  const moveAudit = await api("/api/admin/audit?action=character.move_campaign&limit=10", {
    cookie: gmCookie,
  });
  if (!moveAudit.payload.entries.some((entry) => entry.targetId === movingHero.id)) {
    throw new Error("Move campaign was not recorded in the audit log");
  }
  await api(`/api/characters/${outOfScopeHero.id}`, {
    method: "DELETE",
    cookie: playerCookie,
  });
  await api(`/api/characters/${movingHero.id}`, {
    method: "DELETE",
    cookie: playerCookie,
  });
  await api(`/api/campaigns/${moveTargetCampaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: moveTargetCampaign.name },
  });
  log(
    "move-campaign validates ruleset, revision, ownership, broadcasts, and unlinks linked tokens"
  );

  const liveHandout = waitForEvent(
    playerSocket,
    "journal:created",
    (entry) => entry.title === "Live Handout"
  );
  await api(`/api/campaigns/${campaign.id}/journal`, {
    method: "POST",
    cookie: gmCookie,
    body: {
      title: "Live Handout",
      content: "A live clue.",
      visible: true,
      kind: "handout",
    },
  });
  await liveHandout;
  log("journal changes reached a connected player without a reload");

  // A malformed payload must be rejected without taking down the server for
  // everyone else at the table.
  playerSocket.emit("campaign:join", null);
  playerSocket.emit("scene:reorder", null);
  playerSocket.emit("scene:create", { campaignId: campaign.id, scene: null });
  playerSocket.emit("dice:roll", null);
  playerSocket.emit("dice:request", null);
  await delay(300);
  const healthAfterMalformed = await fetch(`${base}/api/health`);
  if (!healthAfterMalformed.ok) {
    throw new Error("A malformed socket payload crashed the server");
  }
  log("malformed socket payloads are rejected without dropping the table");

  const smokeWall = {
    id: "wall_smoke",
    x1: 0,
    y1: 0,
    x2: 200,
    y2: 0,
    kind: "wall",
    hidden: false,
  };
  const wallsPromise = waitForEvent(
    gmSocket,
    "scene:walls",
    (payload) =>
      payload.sceneId === scene.id && payload.walls?.some((wall) => wall.id === "wall_smoke")
  );
  gmSocket.emit("scene:walls", {
    campaignId: campaign.id,
    sceneId: scene.id,
    walls: [smokeWall],
  });
  await wallsPromise;
  await api(`/api/scenes/${scene.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: {
      losEnabled: true,
      wallCollision: true,
      ambientLight: "darkness",
      visionScope: "per-player",
      propCollision: true,
    },
  });
  playerSocket.emit("scene:walls", {
    campaignId: campaign.id,
    sceneId: scene.id,
    walls: [],
  });
  await delay(200);
  const wallsTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const wallsScene = wallsTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (
    !wallsScene?.losEnabled ||
    !wallsScene.wallCollision ||
    wallsScene.walls?.length !== 1 ||
    wallsScene.ambientLight !== "darkness" ||
    wallsScene.visionScope !== "per-player" ||
    wallsScene.propCollision !== true
  ) {
    throw new Error("Wall persistence or lighting/vision/collision settings were not saved");
  }

  const mapLayersUpdate = await api(`/api/campaigns/${campaign.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: {
      mapLayersEnabled: true,
      mapLayers: { walls: true, props: true, lighting: true, collision: true },
    },
  });
  if (
    !mapLayersUpdate.payload.campaign.mapLayersEnabled ||
    !mapLayersUpdate.payload.campaign.mapLayers?.walls ||
    !mapLayersUpdate.payload.campaign.mapLayers?.collision
  ) {
    throw new Error("Campaign advanced map-layer defaults were not saved");
  }
  const sceneLayersUpdate = await api(`/api/scenes/${scene.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: {
      mapLayers: { walls: true, props: false, lighting: true, collision: false },
    },
  });
  if (
    !sceneLayersUpdate.payload.scene.mapLayers?.walls ||
    sceneLayersUpdate.payload.scene.mapLayers?.props !== false ||
    !sceneLayersUpdate.payload.scene.mapLayers?.lighting ||
    sceneLayersUpdate.payload.scene.mapLayers?.collision !== false
  ) {
    throw new Error("Scene advanced map-layer override was not saved");
  }
  const mapLayersTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const mapLayersScene = mapLayersTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (
    !mapLayersTable.payload.campaign.mapLayersEnabled ||
    !mapLayersTable.payload.campaign.mapLayers?.props ||
    !mapLayersScene?.mapLayers?.walls ||
    mapLayersScene?.mapLayers?.props !== false
  ) {
    throw new Error("Advanced map-layer settings did not reach the player table snapshot");
  }
  await api(`/api/campaigns/${campaign.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: {
      mapLayersEnabled: true,
      mapLayers: { walls: false, props: false, lighting: false, collision: false },
    },
  });
  await api(`/api/scenes/${scene.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: { mapLayers: null },
  });
  log("campaign and scene advanced map-layer settings persist and reach players");

  const hiddenWall = {
    ...smokeWall,
    id: "wall_smoke_hidden",
    y1: 40,
    y2: 40,
    hidden: true,
  };
  const playerVisibleWalls = waitForEvent(
    playerSocket,
    "scene:walls",
    (payload) => payload.sceneId === scene.id && payload.walls?.length === 1
  );
  const gmVisibleWalls = waitForEvent(
    gmSocket,
    "scene:walls",
    (payload) => payload.sceneId === scene.id && payload.walls?.length === 2
  );
  gmSocket.emit("scene:walls", {
    campaignId: campaign.id,
    sceneId: scene.id,
    walls: [smokeWall, hiddenWall],
  });
  const [playerVisibleWallsPayload, gmVisibleWallsPayload] = await Promise.all([
    playerVisibleWalls,
    gmVisibleWalls,
  ]);
  if (
    playerVisibleWallsPayload.walls[0]?.id !== "wall_smoke" ||
    gmVisibleWallsPayload.walls.length !== 2
  ) {
    throw new Error("Hidden wall visibility was not filtered for players");
  }
  const playerWallsTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const playerWallsScene = playerWallsTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (playerWallsScene?.walls?.length !== 1) {
    throw new Error("Hidden wall was included in the player table snapshot");
  }
  gmSocket.emit("scene:walls", {
    campaignId: campaign.id,
    sceneId: scene.id,
    walls: [smokeWall],
  });
  log("GM walls persist, hidden walls stay GM-only, and scene settings are saved");

  const uvttSceneResponse = await api(`/api/campaigns/${campaign.id}/scenes`, {
    method: "POST",
    cookie: gmCookie,
    body: {
      name: "Smoke UVTT Scene",
      width: 300,
      height: 200,
      gridSize: 50,
      gridOffsetX: 0,
      gridOffsetY: 0,
      walls: [
        { id: "uvtt_wall_1", x1: 25, y1: 25, x2: 175, y2: 25, kind: "wall", hidden: false },
        {
          id: "uvtt_door_1",
          x1: 175,
          y1: 25,
          x2: 225,
          y2: 25,
          kind: "door",
          open: false,
          hidden: false,
        },
      ],
      lights: [
        {
          id: "uvtt_light_1",
          x: 75,
          y: 75,
          brightRadius: 75,
          dimRadius: 150,
          color: "#cd7b39",
          intensity: 0.8,
          shadows: true,
        },
      ],
      losEnabled: true,
      wallCollision: false,
      ambientLight: "darkness",
      mapLayers: { walls: true, props: false, lighting: true, collision: false },
    },
  });
  const uvttSceneId = uvttSceneResponse.payload.scene?.id;
  if (
    !uvttSceneId ||
    uvttSceneResponse.payload.scene.width !== 300 ||
    uvttSceneResponse.payload.scene.height !== 200 ||
    uvttSceneResponse.payload.scene.gridSize !== 50 ||
    uvttSceneResponse.payload.scene.walls?.length !== 2 ||
    uvttSceneResponse.payload.scene.lights?.[0]?.id !== "uvtt_light_1" ||
    uvttSceneResponse.payload.scene.losEnabled !== true ||
    uvttSceneResponse.payload.scene.ambientLight !== "darkness"
  ) {
    throw new Error("UVTT scene fields did not persist");
  }
  const uvttPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const uvttPlayerScene = uvttPlayerTable.payload.scenes.find((entry) => entry.id === uvttSceneId);
  if (
    uvttPlayerScene?.lights?.length !== 1 ||
    uvttPlayerScene?.lights?.[0]?.dimRadius !== 150 ||
    uvttPlayerScene?.walls?.length !== 2 ||
    uvttPlayerScene?.lights?.[0]?.color !== "#cd7b39"
  ) {
    throw new Error("UVTT scene lights/walls were missing from the player snapshot");
  }
  const uvttDuplicate = await api(`/api/scenes/${uvttSceneId}/duplicate`, {
    method: "POST",
    cookie: gmCookie,
  });
  if (
    uvttDuplicate.payload.scene?.lights?.length !== 1 ||
    uvttDuplicate.payload.scene?.walls?.length !== 2
  ) {
    throw new Error("Scene duplicate did not copy UVTT walls and lights");
  }
  const uvttCleared = await api(`/api/scenes/${uvttSceneId}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: { lights: [] },
  });
  if (uvttCleared.payload.scene?.lights?.length !== 0) {
    throw new Error("Scene lights could not be cleared");
  }
  await api(`/api/scenes/${uvttDuplicate.payload.scene.id}`, {
    method: "DELETE",
    cookie: gmCookie,
  });
  await api(`/api/scenes/${uvttSceneId}`, { method: "DELETE", cookie: gmCookie });
  log("UVTT scene grid, walls, doors, and lights persist, reach players, duplicate, and clear");

  const smokeProp = {
    id: "prop_smoke",
    name: "Crate",
    imageUrl: "/props/crate.svg",
    x: 200,
    y: 180,
    width: 100,
    height: 100,
    rotation: 0,
    layer: "ground",
    visible: true,
    locked: false,
    z: 1,
  };
  const propsPromise = waitForEvent(
    gmSocket,
    "scene:props",
    (payload) =>
      payload.sceneId === scene.id && payload.props?.some((prop) => prop.id === "prop_smoke")
  );
  gmSocket.emit("scene:props", {
    campaignId: campaign.id,
    sceneId: scene.id,
    props: [smokeProp],
  });
  await propsPromise;
  playerSocket.emit("scene:props", {
    campaignId: campaign.id,
    sceneId: scene.id,
    props: [],
  });
  await delay(200);
  const propsTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const propsScene = propsTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (propsScene?.props?.length !== 1 || propsScene.props[0]?.id !== "prop_smoke") {
    throw new Error("Scene prop persistence or player rejection failed");
  }
  log("GM props persist and players cannot replace scene props");

  const playerDrawingEvent = waitForEvent(
    gmSocket,
    "scene:drawings",
    (payload) =>
      payload.sceneId === scene.id &&
      payload.drawings?.some((drawing) => drawing.ownerId === player.id)
  );
  const playerDrawing = await emitAck(playerSocket, "drawing:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    drawing: { points: [100, 100, 180, 140], color: "#7cc4ff", width: 6 },
  });
  await playerDrawingEvent;
  if (
    !playerDrawing ||
    playerDrawing.ownerId !== player.id ||
    playerDrawing.ownerName !== "Smoke Player"
  ) {
    throw new Error("Player drawing was not attributed to the player");
  }

  const gmDrawingEvent = waitForEvent(
    playerSocket,
    "scene:drawings",
    (payload) =>
      payload.sceneId === scene.id && payload.drawings?.some((drawing) => drawing.ownerId === gm.id)
  );
  const gmDrawing = await emitAck(gmSocket, "drawing:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    drawing: { points: [220, 220, 300, 260], color: "#f4c96b", width: 4 },
  });
  if (!gmDrawing?.id) throw new Error("GM drawing was not acknowledged");
  await gmDrawingEvent;

  playerSocket.emit("drawing:erase", {
    campaignId: campaign.id,
    sceneId: scene.id,
    drawingId: gmDrawing.id,
  });
  await delay(250);
  const blockedEraseTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const blockedEraseScene = blockedEraseTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (!blockedEraseScene?.drawings?.some((drawing) => drawing.id === gmDrawing.id)) {
    throw new Error("A player erased another user's drawing");
  }

  const gmErasePlayerEvent = waitForEvent(
    gmSocket,
    "scene:drawings",
    (payload) =>
      payload.sceneId === scene.id &&
      !payload.drawings?.some((drawing) => drawing.id === playerDrawing.id)
  );
  gmSocket.emit("drawing:erase", {
    campaignId: campaign.id,
    sceneId: scene.id,
    drawingId: playerDrawing.id,
  });
  await gmErasePlayerEvent;

  playerSocket.emit("drawing:clear", {
    campaignId: campaign.id,
    sceneId: scene.id,
    scope: "all",
  });
  await delay(250);
  const playerClearTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const playerClearScene = playerClearTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (!playerClearScene?.drawings?.some((drawing) => drawing.id === gmDrawing.id)) {
    throw new Error("A player cleared the whole drawing layer");
  }

  const drawingsCleared = waitForEvent(
    gmSocket,
    "scene:drawings",
    (payload) => payload.sceneId === scene.id && payload.drawings?.length === 0
  );
  gmSocket.emit("drawing:clear", {
    campaignId: campaign.id,
    sceneId: scene.id,
    scope: "all",
  });
  await drawingsCleared;
  const drawingsTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const drawingsScene = drawingsTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (drawingsScene?.drawings?.length !== 0) {
    throw new Error("The GM could not clear the drawing layer");
  }
  log("shared drawings sync live and the GM can erase any player's drawing");

  const playerAreaEvent = waitForEvent(
    playerSocket,
    "scene:templates",
    (payload) =>
      payload.sceneId === scene.id &&
      payload.templates?.some((template) => template.label === "Smoke Fireball")
  );
  const gmAreaEvent = waitForEvent(
    gmSocket,
    "scene:templates",
    (payload) =>
      payload.sceneId === scene.id &&
      payload.templates?.some((template) => template.label === "Smoke Fireball")
  );
  playerSocket.emit("template:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    template: {
      kind: "burst",
      size: 20,
      x: 220,
      y: 220,
      direction: 0,
      hidden: true,
      label: "Smoke Fireball",
      color: "#e07a3f",
      durationRounds: 1,
      effect: "Reflex DC 20 · 6d6 fire damage",
    },
  });
  const [playerAreaPayload] = await Promise.all([playerAreaEvent, gmAreaEvent]);
  const playerArea = playerAreaPayload.templates.find(
    (template) => template.label === "Smoke Fireball"
  );
  if (!playerArea?.id || playerArea.hidden || playerArea.casterUserId !== player.id) {
    throw new Error("A player spell area was not stored as a visible owned template");
  }
  if (!playerArea.expiresRound) {
    throw new Error("A timed spell area did not receive an expiry round");
  }
  const areaTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const areaScene = areaTable.payload.scenes.find((entry) => entry.id === scene.id);
  if (!areaScene?.templates?.some((template) => template.id === playerArea.id)) {
    throw new Error("The spell area was not persisted on the scene");
  }
  const areaRemoved = waitForEvent(
    playerSocket,
    "scene:templates",
    (payload) =>
      payload.sceneId === scene.id &&
      !payload.templates?.some((template) => template.id === playerArea.id)
  );
  playerSocket.emit("template:remove", {
    campaignId: campaign.id,
    sceneId: scene.id,
    templateId: playerArea.id,
  });
  await areaRemoved;
  log("players can place and clear owned spell areas and hidden areas are forced visible");

  const timedAreaEvent = waitForEvent(
    playerSocket,
    "scene:templates",
    (payload) =>
      payload.sceneId === scene.id &&
      payload.templates?.some((template) => template.label === "Smoke Bless")
  );
  playerSocket.emit("template:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    template: {
      kind: "emanation",
      size: 15,
      x: 220,
      y: 220,
      direction: 0,
      hidden: false,
      label: "Smoke Bless",
      color: "#e5ca91",
      durationRounds: 1,
      effect: "1 minute",
    },
  });
  const timedAreaPayload = await timedAreaEvent;
  const timedArea = timedAreaPayload.templates.find((template) => template.label === "Smoke Bless");
  if (!timedArea?.id) throw new Error("Timed area was not added");
  const timedAreaExpired = waitForEvent(
    playerSocket,
    "scene:templates",
    (payload) =>
      payload.sceneId === scene.id &&
      !payload.templates?.some((template) => template.id === timedArea.id)
  );
  gmSocket.emit("initiative:update", {
    campaignId: campaign.id,
    entries: [],
    round: 2,
    turnIndex: 0,
  });
  await timedAreaExpired;
  log("round-based spell areas expire when the round advances");

  let playerSawPrepScene = false;
  const onPrepScene = (created) => {
    if (created.name === "GM Prep Vault") playerSawPrepScene = true;
  };
  playerSocket.on("scene:created", onPrepScene);
  const prepScene = await api(`/api/campaigns/${campaign.id}/scenes`, {
    method: "POST",
    cookie: gmCookie,
    body: { name: "GM Prep Vault", visible: false, activate: false },
  });
  if (prepScene.payload.scene.visible !== false) {
    throw new Error("GM-only scene was not created hidden");
  }
  const prepToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: prepScene.payload.scene.id,
    token: { name: "Vault Guardian", x: 120, y: 120, size: 1, hidden: false },
  });
  await delay(250);
  playerSocket.off("scene:created", onPrepScene);
  if (playerSawPrepScene) throw new Error("GM-only scene creation leaked to the player");
  const prepPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (prepPlayerTable.payload.scenes.some((entry) => entry.id === prepScene.payload.scene.id)) {
    throw new Error("GM-only scene appeared in the player snapshot");
  }
  if (prepPlayerTable.payload.tokens.some((entry) => entry.id === prepToken.id)) {
    throw new Error("Token on a GM-only scene appeared in the player snapshot");
  }
  const prepGmTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    !prepGmTable.payload.scenes.some((entry) => entry.id === prepScene.payload.scene.id) ||
    !prepGmTable.payload.tokens.some((entry) => entry.id === prepToken.id)
  ) {
    throw new Error("GM-only scene or token was missing from the GM snapshot");
  }
  await api(`/api/scenes/${prepScene.payload.scene.id}`, {
    method: "PATCH",
    cookie: gmCookie,
    body: { visible: true },
  });
  const revealedPrepTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (!revealedPrepTable.payload.scenes.some((entry) => entry.id === prepScene.payload.scene.id)) {
    throw new Error("Revealed scene did not reach the player snapshot");
  }
  log("GM-only scenes and their tokens stay out of player snapshots until revealed");

  const duplicatedScene = await api(`/api/scenes/${scene.id}/duplicate`, {
    method: "POST",
    cookie: gmCookie,
  });
  if (
    duplicatedScene.payload.scene.props?.length !== 1 ||
    duplicatedScene.payload.scene.propCollision !== true
  ) {
    throw new Error("Scene duplication did not preserve props or prop collision");
  }

  const token = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Smoke Hero",
      characterId: character.id,
      x: 100,
      y: 100,
      size: 1,
      visionRadius: 30,
      lightRadius: 20,
      lightColor: "#7fb8ff",
      visionMode: "darkvision",
      color: "#c8a96b",
    },
  });
  if (!token) throw new Error("GM could not create a character token");
  if (
    token.visionRadius !== 30 ||
    token.lightRadius !== 20 ||
    token.lightColor !== "#7fb8ff" ||
    token.visionMode !== "darkvision"
  ) {
    throw new Error("Token vision/light settings were not saved");
  }

  const duplicatedTokenEvent = waitForEvent(
    playerSocket,
    "token:created",
    (created) => created.name === "Smoke Hero" && created.sceneId !== scene.id
  );
  const duplicatedWithToken = await api(`/api/scenes/${scene.id}/duplicate`, {
    method: "POST",
    cookie: gmCookie,
  });
  const duplicatedToken = await duplicatedTokenEvent;
  const expectedDuplicateToken = duplicatedWithToken.payload.tokens?.find(
    (entry) => entry.name === "Smoke Hero"
  );
  if (!expectedDuplicateToken || duplicatedToken.id !== expectedDuplicateToken.id) {
    throw new Error("Duplicated scene did not return and broadcast its copied tokens");
  }
  const duplicatedPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (!duplicatedPlayerTable.payload.tokens.some((entry) => entry.id === duplicatedToken.id)) {
    throw new Error("Duplicated scene token did not reach the player snapshot");
  }
  log("duplicated scenes copy and broadcast tokens");

  const fogScene = await emitAck(gmSocket, "scene:create", {
    campaignId: campaign.id,
    scene: { name: "Fog Privacy Scene", fogEnabled: true },
  });
  if (!fogScene?.id) throw new Error("Could not create the fog privacy scene");
  const fogToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: fogScene.id,
    token: { name: "Fog Hidden Hero", x: 350, y: 350, size: 1 },
  });
  if (!fogToken?.id) throw new Error("Could not create the fog privacy token");
  const playerFogSnapshot = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (playerFogSnapshot.payload.tokens.some((entry) => entry.id === fogToken.id)) {
    throw new Error("A fog-hidden token leaked into the player table snapshot");
  }
  gmSocket.emit("fog:update", {
    campaignId: campaign.id,
    sceneId: fogScene.id,
    cells: ["5,5"],
    mode: "reveal",
  });
  await delay(100);
  const revealedFogSnapshot = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (!revealedFogSnapshot.payload.tokens.some((entry) => entry.id === fogToken.id)) {
    throw new Error("A revealed fog token did not reach the player table snapshot");
  }
  log("fog-hidden tokens stay out of the player API until revealed");

  const hiddenToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Smoke Lurker",
      x: 500,
      y: 500,
      size: 1,
      hidden: true,
      ownerId: player.id,
    },
  });
  if (!hiddenToken?.hidden) throw new Error("Hidden token was not created hidden");
  let playerSawHiddenCreate = false;
  let playerSawHiddenMove = false;
  const onHiddenCreated = (created) => {
    if (created.id === hiddenToken.id) playerSawHiddenCreate = true;
  };
  const onHiddenMoved = (moved) => {
    if (moved.tokenId === hiddenToken.id) playerSawHiddenMove = true;
  };
  playerSocket.on("token:created", onHiddenCreated);
  playerSocket.on("token:moved", onHiddenMoved);
  await delay(250);
  if (playerSawHiddenCreate) throw new Error("Hidden token creation leaked to the player");
  gmSocket.emit("token:move", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenId: hiddenToken.id,
    x: 570,
    y: 500,
  });
  await delay(250);
  if (playerSawHiddenMove) throw new Error("Hidden token movement leaked to the player");
  playerSocket.off("token:created", onHiddenCreated);
  playerSocket.off("token:moved", onHiddenMoved);
  const hiddenPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (hiddenPlayerTable.payload.tokens.some((entry) => entry.id === hiddenToken.id)) {
    throw new Error("Hidden token appeared in the player snapshot");
  }
  const hiddenGmTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (!hiddenGmTable.payload.tokens.some((entry) => entry.id === hiddenToken.id)) {
    throw new Error("Hidden token disappeared from the GM snapshot");
  }
  const revealPromise = waitForEvent(
    playerSocket,
    "token:created",
    (created) => created.id === hiddenToken.id
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: hiddenToken.id, hidden: false },
  });
  await revealPromise;
  const hidePromise = waitForEvent(
    playerSocket,
    "token:deleted",
    (payload) => payload.tokenId === hiddenToken.id
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: hiddenToken.id, hidden: true },
  });
  await hidePromise;
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: hiddenToken.id });
  await delay(150);
  log("hidden tokens and hidden moves stay GM-only");

  const apothecarySearch = await api("/api/compendium/monsters?q=Apothecary&limit=1", {
    cookie: gmCookie,
  });
  const apothecary = apothecarySearch.payload.items?.[0];
  if (!apothecary?.id) throw new Error("Could not find a monster with a known resistance");
  const resistantToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Resistance Test",
      monsterId: apothecary.id,
      x: 320,
      y: 320,
      size: 1,
      hpCurrent: 20,
      hpMax: 20,
      ac: 15,
    },
  });
  const resisted = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: resistantToken.id,
    amount: 10,
    damageType: "poison",
  });
  if (resisted?.applied !== 8 || !resisted.notes?.some((note) => /Resistance 2/.test(note))) {
    throw new Error("Monster resistance was not applied to typed damage");
  }
  const resistedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const resistedRow = resistedTable.payload.tokens.find((entry) => entry.id === resistantToken.id);
  if (resistedRow?.hpCurrent !== 12) {
    throw new Error("Resistant monster token did not lose the reduced damage");
  }
  // An HP edit made from a stale view (the GM saw 20 before the damage) is
  // refused and the editor gets the current token back.
  const staleToast = waitForEvent(gmSocket, "error:toast", (payload) =>
    /changed while you were editing/.test(payload.message)
  );
  const staleResync = waitForEvent(
    gmSocket,
    "token:updated",
    (updated) => updated.id === resistantToken.id && updated.hpCurrent === 12
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: resistantToken.id, hpCurrent: 19 },
    expected: { hpCurrent: 20 },
  });
  await Promise.all([staleToast, staleResync]);
  const staleCheckTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    staleCheckTable.payload.tokens.find((entry) => entry.id === resistantToken.id)?.hpCurrent !== 12
  ) {
    throw new Error("A stale HP edit overwrote newer damage");
  }
  const freshEdit = waitForEvent(
    gmSocket,
    "token:updated",
    (updated) => updated.id === resistantToken.id && updated.hpCurrent === 11
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: resistantToken.id, hpCurrent: 11 },
    expected: { hpCurrent: 12 },
  });
  await freshEdit;
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: resistantToken.id, hpCurrent: 12 },
  });
  await delay(150);
  log("stale token HP edits are refused; current edits apply");
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: {
      id: resistantToken.id,
      turnEffects: {
        regeneration: 5,
        regenerationActive: true,
        regenerationDeactivatedBy: ["poison"],
      },
    },
  });
  await delay(150);
  const suppressedDamage = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: resistantToken.id,
    amount: 3,
    damageType: "poison",
  });
  if (
    suppressedDamage?.applied !== 1 ||
    !suppressedDamage.notes?.some((note) => /Regeneration suppressed by poison/.test(note))
  ) {
    throw new Error("Matching damage did not suppress monster regeneration");
  }
  const suppressedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const suppressedRow = suppressedTable.payload.tokens.find(
    (entry) => entry.id === resistantToken.id
  );
  if (
    !suppressedRow?.conditions?.some(
      (condition) => condition.name.toLowerCase() === "regeneration suppressed"
    )
  ) {
    throw new Error("Regeneration Suppressed condition was not stored on the token");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: resistantToken.id });
  log("typed damage applies monster resistances and weaknesses, and suppresses regeneration");

  const iotonSearch = await api("/api/compendium/monsters?q=Ioton&limit=1", { cookie: gmCookie });
  const ioton = iotonSearch.payload.items?.[0];
  if (!ioton?.id) throw new Error("Could not find Ioton for damage metadata checks");
  const metadataToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Metadata Test",
      monsterId: ioton.id,
      x: 380,
      y: 320,
      size: 1,
      hpCurrent: 20,
      hpMax: 20,
      ac: 15,
    },
  });
  const doubledNonMagical = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: metadataToken.id,
    amount: 10,
    damageType: "slashing",
    magical: false,
  });
  if (doubledNonMagical?.applied !== 6) {
    throw new Error("Non-magical damage metadata did not trigger doubleVs resistance");
  }
  const magicalDamage = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: metadataToken.id,
    amount: 10,
    damageType: "slashing",
    magical: true,
  });
  if (magicalDamage?.applied !== 8) {
    throw new Error("Magical damage metadata did not bypass non-magical doubling");
  }
  const precisionDamage = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: metadataToken.id,
    amount: 10,
    damageType: "slashing",
    magical: true,
    precision: true,
  });
  if (precisionDamage?.applied !== 0) {
    throw new Error("Precision damage metadata did not respect precision immunity");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: metadataToken.id });

  const ortSearch = await api("/api/compendium/monsters?q=Ort&limit=1", { cookie: gmCookie });
  const ort = ortSearch.payload.items?.find((item) => item.name === "Ort");
  if (!ort?.id) throw new Error("Could not find Ort for material metadata checks");
  const materialToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Material Test",
      monsterId: ort.id,
      x: 380,
      y: 380,
      size: 1,
      hpCurrent: 20,
      hpMax: 20,
      ac: 15,
    },
  });
  const silverDamage = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: materialToken.id,
    amount: 10,
    damageType: "slashing",
    material: "silver",
  });
  if (silverDamage?.applied !== 10) {
    throw new Error("Silver material metadata did not bypass physical resistance");
  }
  const ironDamage = await emitAck(gmSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: materialToken.id,
    amount: 10,
    damageType: "slashing",
    material: "cold-iron",
  });
  if (ironDamage?.applied !== 7) {
    throw new Error("Non-silver material metadata did not apply physical resistance");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: materialToken.id });
  log("damage metadata applies magical, precision, and material defenses");

  const hpTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const linkedToken = hpTable.payload.tokens.find((entry) => entry.id === token.id);
  const linkedCharacter = hpTable.payload.characters.find((entry) => entry.id === character.id);
  if (!linkedToken || linkedToken.hpMax === null || !linkedCharacter?.summary) {
    throw new Error("Linked token or character summary missing for HP sync");
  }
  const targetHp = Math.max(0, linkedToken.hpMax - 1);
  const hpUpdate = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) => payload.characterId === character.id && payload.summary.currentHp === targetHp
  );
  playerSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, hpCurrent: targetHp },
  });
  await hpUpdate;
  const hpCharacter = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  if (
    hpCharacter.payload.character.data.play.hp !== targetHp ||
    hpCharacter.payload.character.summary.currentHp !== targetHp
  ) {
    throw new Error("Token HP did not write back to the linked character sheet");
  }

  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, hpMax: linkedToken.hpMax + 97 },
  });
  await delay(200);
  const maxTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const maxToken = maxTable.payload.tokens.find((entry) => entry.id === token.id);
  if (!maxToken || maxToken.hpMax !== linkedToken.hpMax) {
    throw new Error("Max HP on a linked token ignored the character sheet");
  }

  const healedDraft = JSON.parse(JSON.stringify(hpCharacter.payload.character.data));
  healedDraft.play.hp = linkedToken.hpMax;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: healedDraft, force: true },
  });
  const healedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const healedToken = healedTable.payload.tokens.find((entry) => entry.id === token.id);
  if (!healedToken || healedToken.hpCurrent !== linkedToken.hpMax) {
    throw new Error("Sheet save did not update the linked token HP");
  }
  log("token HP writes back to the sheet, sheet saves update tokens, and max HP is sheet-owned");

  const conditionUpdate = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.conditions.some((condition) => condition.startsWith("Frightened 2"))
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, conditions: [{ name: "Frightened", value: 2, duration: 3 }] },
  });
  await conditionUpdate;
  const conditionCharacter = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  if (
    conditionCharacter.payload.character.data.play.conditions[0]?.name !== "Frightened" ||
    conditionCharacter.payload.character.data.play.conditions[0]?.value !== 2
  ) {
    throw new Error("Token conditions did not write back to the linked character sheet");
  }
  const sheetConditionDraft = JSON.parse(JSON.stringify(conditionCharacter.payload.character.data));
  sheetConditionDraft.play.conditions = [{ name: "Prone", value: null, duration: null }];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: sheetConditionDraft, force: true },
  });
  const conditionTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const conditionToken = conditionTable.payload.tokens.find((entry) => entry.id === token.id);
  if (
    !conditionToken ||
    conditionToken.conditions.length !== 1 ||
    conditionToken.conditions[0]?.name !== "Prone"
  ) {
    throw new Error("Sheet conditions did not update the linked token");
  }
  const drainedBase = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  const drainedDraft = JSON.parse(JSON.stringify(drainedBase.payload.character.data));
  const maxHpBeforeDrained = drainedBase.payload.character.summary?.hp ?? 0;
  drainedDraft.play.hp = null;
  drainedDraft.play.conditions = [];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: drainedDraft, force: true },
  });
  const drainedUpdate = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.conditions.some((condition) => condition.startsWith("Drained 1"))
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, conditions: [{ name: "Drained", value: 1, duration: null }] },
  });
  await drainedUpdate;
  const drainedCharacter = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  const expectedDrainedHp = Math.max(
    0,
    maxHpBeforeDrained - Math.max(1, Math.round(drainedDraft.level ?? 1))
  );
  if (drainedCharacter.payload.character.data.play.hp !== expectedDrainedHp) {
    throw new Error("Token Drained condition did not remove level x value current HP");
  }
  const drainedTokenTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const drainedToken = drainedTokenTable.payload.tokens.find((entry) => entry.id === token.id);
  if (
    !drainedToken?.conditions?.some(
      (condition) => condition.name === "Drained" && condition.value === 1
    )
  ) {
    throw new Error("Token Drained condition did not persist");
  }
  log("sheet and token conditions share one source of truth");

  const tempSheet = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  const tempDraft = JSON.parse(JSON.stringify(tempSheet.payload.character.data));
  tempDraft.play.hp = linkedToken.hpMax;
  tempDraft.play.tempHp = 5;
  tempDraft.play.conditions = [];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: tempDraft, force: true },
  });
  const tempDamage = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) => payload.characterId === character.id && payload.summary.tempHp === 2
  );
  gmSocket.emit("token:damage", { campaignId: campaign.id, tokenId: token.id, amount: 3 });
  await tempDamage;
  const afterTemp = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  if (afterTemp.payload.character.data.play.tempHp !== 2) {
    throw new Error("Token damage did not spend temporary HP before current HP");
  }

  const downUpdate = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.conditions.some((condition) => condition.startsWith("Dying"))
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, hpCurrent: 0 },
  });
  await downUpdate;
  const downCharacter = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  if (
    !downCharacter.payload.character.data.play.conditions.some(
      (condition) => condition.name === "Dying"
    ) ||
    !downCharacter.payload.character.data.play.conditions.some(
      (condition) => condition.name === "Unconscious"
    )
  ) {
    throw new Error("Direct token HP 0 did not apply dying/unconscious to the sheet");
  }
  const downTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const downToken = downTable.payload.tokens.find((entry) => entry.id === token.id);
  if (
    !downToken ||
    !downToken.conditions.some((condition) => condition.name === "Dying") ||
    !downToken.conditions.some((condition) => condition.name === "Unconscious")
  ) {
    throw new Error("Direct token HP 0 did not apply dying/unconscious to the token");
  }

  const recoverUpdate = waitForEvent(
    gmSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.conditions.some((condition) => condition.startsWith("Wounded"))
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: token.id, hpCurrent: 1 },
  });
  await recoverUpdate;
  const recoveredCharacter = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  if (
    recoveredCharacter.payload.character.data.play.conditions.some(
      (condition) => condition.name === "Dying"
    ) ||
    !recoveredCharacter.payload.character.data.play.conditions.some(
      (condition) => condition.name === "Wounded" && condition.value === 1
    )
  ) {
    throw new Error("Healing a linked token from dying did not add wounded");
  }

  const unlinkedToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Smoke Unlinked HP", x: 780, y: 620, size: 1, hpCurrent: 10, hpMax: 10 },
  });
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: unlinkedToken.id, hpCurrent: 0 },
  });
  await delay(200);
  const unlinkedDownTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const unlinkedDown = unlinkedDownTable.payload.tokens.find(
    (entry) => entry.id === unlinkedToken.id
  );
  if (
    !unlinkedDown ||
    unlinkedDown.hpCurrent !== 0 ||
    !unlinkedDown.conditions.some((condition) => condition.name === "Dying")
  ) {
    throw new Error("Direct unlinked token HP 0 did not apply dying");
  }
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: unlinkedToken.id, hpCurrent: 3 },
  });
  await delay(200);
  const unlinkedRecoveredTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  const unlinkedRecovered = unlinkedRecoveredTable.payload.tokens.find(
    (entry) => entry.id === unlinkedToken.id
  );
  if (
    !unlinkedRecovered ||
    unlinkedRecovered.conditions.some((condition) => condition.name === "Dying") ||
    !unlinkedRecovered.conditions.some(
      (condition) => condition.name === "Wounded" && condition.value === 1
    )
  ) {
    throw new Error("Direct unlinked token healing did not add wounded");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: unlinkedToken.id });
  log("direct token HP edits share temp HP, dying, and wounded rules");

  const movedPromise = waitForEvent(
    gmSocket,
    "token:moved",
    (event) => event.tokenId === token.id && event.x === 200 && event.y === 180
  );
  const revisionPromise = waitForEvent(
    gmSocket,
    "campaign:revision",
    (payload) => typeof payload.revision === "number"
  );
  playerSocket.emit("token:move", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenId: token.id,
    x: 200,
    y: 180,
  });
  await movedPromise;
  const revisionEvent = await revisionPromise;
  if (revisionEvent.revision <= revisedTable.payload.revision) {
    throw new Error("Campaign revision did not advance for a token move");
  }
  const movedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const movedToken = movedTable.payload.tokens.find((entry) => entry.id === token.id);
  if (!movedToken || movedToken.x !== 200 || movedToken.y !== 180) {
    throw new Error("Free movement was not persisted as dragged");
  }
  log("player moved their own token freely and GM received the update");

  const mountToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Smoke Mount",
      ownerId: player.id,
      x: 300,
      y: 300,
      size: 2,
      color: "#8fae7a",
    },
  });
  if (!mountToken) throw new Error("GM could not create a larger mount token");
  const mountAck = await emitAck(playerSocket, "token:mount", {
    campaignId: campaign.id,
    riderId: token.id,
    mountId: mountToken.id,
  });
  if (!mountAck?.ok) throw new Error(`Player could not mount: ${mountAck?.error ?? "no ack"}`);
  const mountedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const mountedRider = mountedTable.payload.tokens.find((entry) => entry.id === token.id);
  if (
    !mountedRider ||
    mountedRider.mountedOnId !== mountToken.id ||
    mountedRider.x !== 300 ||
    mountedRider.y !== 300
  ) {
    throw new Error("Mounted rider did not snap to and link with its mount");
  }
  const tooSmallAck = await emitAck(playerSocket, "token:mount", {
    campaignId: campaign.id,
    riderId: mountToken.id,
    mountId: token.id,
  });
  if (tooSmallAck?.ok) throw new Error("A larger token mounted a smaller one");
  const riderFollowPromise = waitForEvent(
    gmSocket,
    "token:moved",
    (event) => event.tokenId === token.id && event.x === 340 && event.y === 260
  );
  gmSocket.emit("token:move", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenId: mountToken.id,
    x: 340,
    y: 260,
  });
  await riderFollowPromise;
  const dismountAck = await emitAck(playerSocket, "token:mount", {
    campaignId: campaign.id,
    riderId: token.id,
    mountId: null,
  });
  if (!dismountAck?.ok) throw new Error("Player could not dismount");
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: mountToken.id });
  await delay(150);
  log("mounted riders follow their mount, and a larger token cannot ride a smaller one");

  const chatPromise = waitForEvent(
    gmSocket,
    "chat:message",
    (message) => message.type === "chat" && message.content === "Smoke test message"
  );
  const chatAck = await emitAck(playerSocket, "chat:send", {
    campaignId: campaign.id,
    content: "Smoke test message",
  });
  if (!chatAck) throw new Error("Chat message was not acknowledged");
  await chatPromise;
  log("chat message reached the GM");

  const purseSnapshot = await api(`/api/characters/${character.id}`, { cookie: playerCookie });
  const purseCharacter = purseSnapshot.payload.character;
  const purseBefore = purseCharacter.data.currency;
  const purseAfterDraft = {
    ...purseCharacter.data,
    currency: { ...purseBefore, gp: purseBefore.gp + 2 },
    wealthBudgetCp: null,
  };
  const purseNoticePromise = waitForEvent(
    gmSocket,
    "chat:message",
    (message) =>
      message.type === "system" && message.visibility === "gm" && /purse:/.test(message.content)
  );
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: purseAfterDraft, expectedRevision: purseCharacter.revision },
  });
  const purseNotice = await purseNoticePromise;
  if (!purseNotice.content.includes("+2 gp")) {
    throw new Error(`Purse notice did not report the change: ${purseNotice.content}`);
  }
  const playerTableView = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  if (playerTableView.payload.messages.some((message) => message.id === purseNotice.id)) {
    throw new Error("A private purse notice leaked into the player's chat history");
  }
  log("player purse changes notify the GM privately");

  const requestPromise = waitForEvent(
    playerSocket,
    "chat:message",
    (message) => message.type === "request" && message.data?.label === "Smoke Perception"
  );
  const requestAck = await emitAck(gmSocket, "dice:request", {
    campaignId: campaign.id,
    formula: "1d20+7",
    label: "Smoke Perception",
    dc: 18,
  });
  if (!requestAck || requestAck.data?.formula !== "1d20+7") {
    throw new Error("GM roll request was not acknowledged");
  }
  await requestPromise;
  log("GM roll request reached the player");

  const groupRequest = await emitAck(gmSocket, "dice:request", {
    campaignId: campaign.id,
    formula: "1d20+3",
    label: "Group Stealth",
    dc: 15,
    group: true,
  });
  if (!groupRequest?.data?.group || !groupRequest.data.requestId) {
    throw new Error("Group roll request did not include a response id");
  }
  const groupResponse = await emitAck(playerSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d20+3",
    label: "Group Stealth",
    dc: 15,
    requestId: groupRequest.data.requestId,
  });
  if (groupResponse?.data?.requestId !== groupRequest.data.requestId) {
    throw new Error("Group check response was not linked to the request");
  }
  log("group check responses are linked to the request");

  const requestExport = await api(`/api/campaigns/${campaign.id}/export`, { cookie: gmCookie });
  const requestImport = await api("/api/campaigns/import", {
    method: "POST",
    cookie: gmCookie,
    body: requestExport.payload,
  });
  const requestTable = await api(`/api/campaigns/${requestImport.payload.campaign.id}/table`, {
    cookie: gmCookie,
  });
  const importedRequest = requestTable.payload.messages.find(
    (message) => message.type === "request" && message.data?.label === "Group Stealth"
  );
  const importedResponse = requestTable.payload.messages.find(
    (message) =>
      message.type === "roll" && message.data?.requestId === importedRequest?.data?.requestId
  );
  if (
    !importedRequest ||
    !importedResponse ||
    importedRequest.data?.requestId !== importedRequest.id ||
    importedResponse.data?.requestId !== importedRequest.id
  ) {
    throw new Error("Imported messages did not remap the roll request id");
  }
  await api(`/api/campaigns/${requestImport.payload.campaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: requestImport.payload.campaign.name },
  });
  log("import remaps roll request ids to imported messages");

  let playerSawSecret = false;
  const secretLeakHandler = (message) => {
    if (message.type === "roll" && message.content === "Smoke Secret") playerSawSecret = true;
  };
  playerSocket.on("chat:message", secretLeakHandler);
  const secretPromise = waitForEvent(
    gmSocket,
    "chat:message",
    (message) => message.type === "roll" && message.content === "Smoke Secret"
  );
  // Deliberately no ack callback: the roll must still post without one.
  gmSocket.emit("dice:roll", {
    campaignId: campaign.id,
    formula: "1d20+7",
    label: "Smoke Secret",
    dc: 20,
    visibility: "gm",
  });
  await secretPromise;
  await delay(250);
  playerSocket.off("chat:message", secretLeakHandler);
  if (playerSawSecret) throw new Error("Player received a GM-only secret roll");
  log("GM secret roll stayed out of the player chat");

  const duplicateResult = await api(
    `/api/campaigns/${campaign.id}/journal/${sharedHandout.id}/duplicate`,
    { method: "POST", cookie: gmCookie }
  );
  if (duplicateResult.payload.entry?.title !== "Smoke Handout (copy)") {
    throw new Error("Journal entry was not duplicated");
  }
  if (duplicateResult.payload.entry.attachments.length !== 1) {
    throw new Error("Duplicated handout lost its attachments");
  }
  const playerDuplicate = await fetch(
    `${base}/api/campaigns/${campaign.id}/journal/${sharedHandout.id}/duplicate`,
    { method: "POST", headers: { cookie: playerCookie } }
  );
  if (playerDuplicate.status !== 403) throw new Error("Player could duplicate a journal entry");
  log("journal handouts can be duplicated by the GM only");

  const questEntry = (
    await api(`/api/campaigns/${campaign.id}/journal`, {
      method: "POST",
      cookie: gmCookie,
      body: {
        title: "Smoke Quest",
        content: "Recover the brass key.",
        visible: true,
        kind: "handout",
        questStatus: "completed",
      },
    })
  ).payload.entry;
  if (questEntry.questStatus !== "completed" || questEntry.questXp !== undefined) {
    throw new Error("Quest status was not saved cleanly");
  }

  const startedSession = await api(`/api/campaigns/${campaign.id}/sessions/start`, {
    method: "POST",
    cookie: gmCookie,
    body: {},
  });
  if (
    startedSession.payload.session?.status !== "active" ||
    startedSession.payload.session?.number !== 1
  ) {
    throw new Error("GM could not start a session");
  }
  const sessionTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const sessionHero = sessionTable.payload.characters.find((entry) => entry.id === character.id);
  if (sessionHero?.summary?.heroPoints !== 1) {
    throw new Error("Starting a session did not restore the Hero Point");
  }

  // Secret (blind) check: the GM gets the result, the roller a concealed copy.
  const blindGmPromise = waitForEvent(
    gmSocket,
    "chat:message",
    (message) => message.type === "roll" && message.content === "Smoke Blind Recall"
  );
  const blindAck = await emitAck(playerSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d20+5",
    label: "Smoke Blind Recall",
    dc: 15,
    blind: true,
    characterId: character.id,
  });
  const blindGm = await blindGmPromise;
  if (!blindAck?.data?.concealed || blindAck.data.total !== 0 || blindAck.data.terms.length) {
    throw new Error("Blind roll leaked its result to the roller");
  }
  if (blindGm.data?.concealed || !blindGm.data?.blind || blindGm.visibility !== "gm") {
    throw new Error("GM did not receive the full blind roll");
  }
  const blindPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const blindHistory = blindPlayerTable.payload.messages.find((entry) => entry.id === blindGm.id);
  if (!blindHistory?.data?.concealed || blindHistory.data.total !== 0) {
    throw new Error("Blind roll leaked through the player's table snapshot");
  }
  log("secret checks reach the GM and stay hidden from the roller");

  // Hero Point reroll: spends the point, posts a linked reroll, only once.
  const heroRoll = await emitAck(playerSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d20+5",
    label: "Smoke Athletics",
    characterId: character.id,
  });
  const reroll = await emitAck(playerSocket, "dice:reroll", {
    campaignId: campaign.id,
    messageId: heroRoll.id,
  });
  if (!reroll?.ok || reroll.message.data?.rerollOf !== heroRoll.id) {
    throw new Error(`Hero Point reroll failed: ${JSON.stringify(reroll)}`);
  }
  const rerolledHero = (await api(`/api/characters/${character.id}`, { cookie: playerCookie }))
    .payload.character;
  if (rerolledHero.data.play.heroPoints !== 0) {
    throw new Error("Hero Point reroll did not spend the Hero Point");
  }
  const secondReroll = await emitAck(playerSocket, "dice:reroll", {
    campaignId: campaign.id,
    messageId: heroRoll.id,
  });
  if (secondReroll?.ok !== false) throw new Error("A roll could be rerolled twice");
  const rerollOfReroll = await emitAck(playerSocket, "dice:reroll", {
    campaignId: campaign.id,
    messageId: reroll.message.id,
  });
  if (rerollOfReroll?.ok !== false) throw new Error("A Hero Point reroll could be rerolled");
  log("Hero Point rerolls spend a point and apply once");

  // Encounter builder: elite/weak recompute the combatant from the bestiary.
  const templateEncounter = (
    await api(`/api/campaigns/${campaign.id}/encounters`, {
      method: "POST",
      cookie: gmCookie,
      body: { name: "Smoke Templates" },
    })
  ).payload.encounter;
  const templateMonster = (
    await api("/api/compendium/monsters?q=Apothecary&limit=1", { cookie: gmCookie })
  ).payload.items[0];
  const eliteCombatant = (
    await api(`/api/campaigns/${campaign.id}/encounters/${templateEncounter.id}/combatants`, {
      method: "POST",
      cookie: gmCookie,
      body: { monsterId: templateMonster.id, template: "elite" },
    })
  ).payload.combatant;
  if (
    eliteCombatant.name !== `${templateMonster.name} (Elite)` ||
    eliteCombatant.ac !== templateMonster.ac + 2 ||
    eliteCombatant.hp <= templateMonster.hp ||
    eliteCombatant.level <= templateMonster.level
  ) {
    throw new Error(`Elite combatant was not adjusted: ${JSON.stringify(eliteCombatant)}`);
  }
  const weakCombatant = (
    await api(
      `/api/campaigns/${campaign.id}/encounters/${templateEncounter.id}/combatants/${eliteCombatant.id}`,
      { method: "PATCH", cookie: gmCookie, body: { template: "weak", count: 2 } }
    )
  ).payload.combatant;
  if (
    weakCombatant.name !== `${templateMonster.name} (Weak)` ||
    weakCombatant.ac !== templateMonster.ac - 2 ||
    weakCombatant.hp >= templateMonster.hp ||
    weakCombatant.count !== 2
  ) {
    throw new Error(`Weak combatant was not adjusted: ${JSON.stringify(weakCombatant)}`);
  }
  const hazardList = (await api("/api/compendium/hazards?limit=200", { cookie: gmCookie })).payload
    .items;
  const simpleHazard = hazardList.find((hazard) => hazard.complexity === "simple");
  const complexHazard = hazardList.find((hazard) => hazard.complexity === "complex");
  if (!simpleHazard || !complexHazard) throw new Error("Compendium hazards are missing");
  const hazardCombatant = (
    await api(`/api/campaigns/${campaign.id}/encounters/${templateEncounter.id}/combatants`, {
      method: "POST",
      cookie: gmCookie,
      body: { hazardId: complexHazard.id },
    })
  ).payload.combatant;
  if (
    hazardCombatant.hazardId !== complexHazard.id ||
    hazardCombatant.hazardComplexity !== "complex" ||
    hazardCombatant.monsterId !== null ||
    hazardCombatant.level !== complexHazard.level
  ) {
    throw new Error(`Hazard combatant was not stored: ${JSON.stringify(hazardCombatant)}`);
  }
  const trapEncounter = (
    await api(`/api/campaigns/${campaign.id}/encounters`, {
      method: "POST",
      cookie: gmCookie,
      body: { name: "Smoke Trap Only" },
    })
  ).payload.encounter;
  await api(`/api/campaigns/${campaign.id}/encounters/${trapEncounter.id}/combatants`, {
    method: "POST",
    cookie: gmCookie,
    body: { hazardId: simpleHazard.id },
  });
  const trapLaunch = await fetch(
    `${base}/api/campaigns/${campaign.id}/encounters/${trapEncounter.id}/launch`,
    {
      method: "POST",
      headers: { cookie: gmCookie, "content-type": "application/json" },
      body: JSON.stringify({ sceneId: scene.id, mode: "reinforce" }),
    }
  );
  const trapLaunchBody = await trapLaunch.json().catch(() => ({}));
  if (
    trapLaunch.status !== 400 ||
    !/Simple hazards take no turns/.test(trapLaunchBody.error ?? "")
  ) {
    throw new Error(
      `Launching only a simple hazard returned ${trapLaunch.status}: ${JSON.stringify(trapLaunchBody)}`
    );
  }
  await api(`/api/campaigns/${campaign.id}/encounters/${trapEncounter.id}`, {
    method: "DELETE",
    cookie: gmCookie,
  });
  await api(`/api/campaigns/${campaign.id}/encounters/${templateEncounter.id}`, {
    method: "DELETE",
    cookie: gmCookie,
  });
  log(
    "encounter combatants switch elite/weak, and hazards store complexity and skip launch when simple"
  );

  // GM token notes stay out of every player payload.
  const notedToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Smoke Noted Guard", x: 140, y: 140, size: 1, hidden: false },
  });
  if (!notedToken?.id) throw new Error("Could not create the noted token");
  const playerNoteUpdate = waitForEvent(
    playerSocket,
    "token:updated",
    (token) => token.id === notedToken.id
  );
  const gmNoteUpdate = waitForEvent(
    gmSocket,
    "token:updated",
    (token) => token.id === notedToken.id && token.gmNotes === "Flees at 10 HP."
  );
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: notedToken.id, gmNotes: "Flees at 10 HP." },
  });
  const [playerNoted] = await Promise.all([playerNoteUpdate, gmNoteUpdate]);
  if ("gmNotes" in playerNoted) throw new Error("Player received GM token notes live");
  const notedPlayerTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const notedGmTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const playerSnapshotToken = notedPlayerTable.payload.tokens.find(
    (token) => token.id === notedToken.id
  );
  if (!playerSnapshotToken || "gmNotes" in playerSnapshotToken) {
    throw new Error("Player table snapshot leaked GM token notes");
  }
  if (
    notedGmTable.payload.tokens.find((token) => token.id === notedToken.id)?.gmNotes !==
    "Flees at 10 HP."
  ) {
    throw new Error("GM token notes were not saved");
  }
  const playerNoteAttempt = waitForEvent(playerSocket, "error:toast", () => true, 2000).catch(
    () => null
  );
  playerSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: notedToken.id, gmNotes: "Player edit" },
  });
  await playerNoteAttempt;
  const afterPlayerEdit = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    afterPlayerEdit.payload.tokens.find((token) => token.id === notedToken.id)?.gmNotes !==
    "Flees at 10 HP."
  ) {
    throw new Error("A player could change GM token notes");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: notedToken.id });
  log("GM token notes stay private to the GM");

  const endedSession = await api(`/api/campaigns/${campaign.id}/sessions/end`, {
    method: "POST",
    cookie: gmCookie,
    body: { title: "Smoke Session", summary: "The brass key was recovered." },
  });
  if (
    endedSession.payload.session?.status !== "ended" ||
    endedSession.payload.session?.summary !== "The brass key was recovered."
  ) {
    throw new Error("GM could not end the session with a recap");
  }
  const scheduleForbidden = await fetch(`${base}/api/campaigns/${campaign.id}/schedule`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ nextSessionAt: Date.UTC(2026, 11, 20, 19, 0) }),
  });
  if (scheduleForbidden.status !== 403) {
    throw new Error("A player could set the next-session schedule");
  }
  const scheduledAt = Date.UTC(2026, 11, 20, 19, 0);
  const scheduleSaved = await api(`/api/campaigns/${campaign.id}/schedule`, {
    method: "PUT",
    cookie: gmCookie,
    body: {
      nextSessionAt: scheduledAt,
      durationMinutes: 150,
      note: "Bring snacks & dice; be ready",
    },
  });
  if (
    scheduleSaved.payload.schedule?.nextSessionAt !== scheduledAt ||
    scheduleSaved.payload.schedule?.durationMinutes !== 150 ||
    scheduleSaved.payload.schedule?.rsvps?.length < 2
  ) {
    throw new Error("GM could not schedule the next session");
  }
  const playerScheduleView = await api(`/api/campaigns/${campaign.id}/schedule`, {
    cookie: playerCookie,
  });
  const rsvpSaved = await api(`/api/campaigns/${campaign.id}/schedule/rsvp`, {
    method: "PUT",
    cookie: playerCookie,
    body: { status: "yes" },
  });
  const playerRsvp = rsvpSaved.payload.schedule?.rsvps?.find((entry) => entry.userId === player.id);
  if (
    playerScheduleView.payload.schedule?.nextSessionAt !== scheduledAt ||
    playerRsvp?.status !== "yes" ||
    rsvpSaved.payload.schedule?.rsvps?.find((entry) => entry.userId === gm.id)?.status !== null
  ) {
    throw new Error("Member schedule view or RSVP did not persist");
  }
  const icsResponse = await fetch(`${base}/api/campaigns/${campaign.id}/schedule.ics`, {
    headers: { cookie: playerCookie },
  });
  const icsText = await icsResponse.text();
  if (
    icsResponse.status !== 200 ||
    !String(icsResponse.headers.get("content-type")).includes("text/calendar") ||
    !icsText.includes("DTSTART:20261220T190000Z") ||
    !icsText.includes("DTEND:20261220T213000Z") ||
    !icsText.includes("SUMMARY:") ||
    !icsText.includes("Bring snacks")
  ) {
    throw new Error("Next-session ICS export was not generated correctly");
  }
  const recapResponse = await fetch(`${base}/api/campaigns/${campaign.id}/recap`, {
    headers: { cookie: playerCookie },
  });
  const recapText = await recapResponse.text();
  if (
    recapResponse.status !== 200 ||
    !String(recapResponse.headers.get("content-type")).includes("text/markdown") ||
    !recapText.includes("## Session log") ||
    !recapText.includes("The brass key was recovered.") ||
    !recapText.includes("2026-12-20 19:00 UTC")
  ) {
    throw new Error("Campaign recap export did not include schedule and session log");
  }
  const clearedSchedule = await api(`/api/campaigns/${campaign.id}/schedule`, {
    method: "PUT",
    cookie: gmCookie,
    body: { nextSessionAt: null, durationMinutes: 180, note: "" },
  });
  if (clearedSchedule.payload.schedule?.nextSessionAt !== null) {
    throw new Error("GM could not clear the next-session schedule");
  }
  log("next-session scheduling, RSVPs, ICS, and recap export work for members");

  const recoveryDraft = JSON.parse(JSON.stringify(forcedSave.payload.character.data));
  recoveryDraft.skills.trained = [
    ...new Set([...(recoveryDraft.skills.trained ?? []), "medicine"]),
  ];
  recoveryDraft.play.hp = 10;
  recoveryDraft.play.tempHp = 0;
  recoveryDraft.play.conditions = [];
  recoveryDraft.play.treatWoundsImmune = false;
  recoveryDraft.play.battleMedicineImmunities = [];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: recoveryDraft, force: true },
  });

  const recovery = await api(`/api/characters/${character.id}/recovery`, {
    method: "POST",
    cookie: playerCookie,
    body: { activity: "treat-wounds", targetId: character.id, dc: 15 },
  });
  if (
    !["critical-success", "success", "failure", "critical-failure"].includes(
      recovery.payload.degree
    )
  ) {
    throw new Error("Treat Wounds did not return a degree of success");
  }
  if (recovery.payload.character.data.play.treatWoundsImmune !== true) {
    throw new Error("Treat Wounds did not record the target's immunity");
  }
  const immuneRecovery = await fetch(`${base}/api/characters/${character.id}/recovery`, {
    method: "POST",
    headers: { cookie: playerCookie, "content-type": "application/json" },
    body: JSON.stringify({ activity: "treat-wounds", targetId: character.id, dc: 15 }),
  });
  if (immuneRecovery.status !== 400) throw new Error("Treat Wounds ignored immunity");
  const notDying = await fetch(`${base}/api/characters/${character.id}/recovery`, {
    method: "POST",
    headers: { cookie: playerCookie, "content-type": "application/json" },
    body: JSON.stringify({ activity: "stabilize", targetId: character.id, dc: 15 }),
  });
  if (notDying.status !== 400) throw new Error("Stabilize accepted a target that was not dying");
  const clearedRecovery = await api(`/api/characters/${character.id}/recovery/clear`, {
    method: "POST",
    cookie: playerCookie,
  });
  if (clearedRecovery.payload.character.data.play.treatWoundsImmune !== false) {
    throw new Error("Clearing recovery immunity did not update the character");
  }
  const battleMedicineDraft = JSON.parse(JSON.stringify(recoveryDraft));
  battleMedicineDraft.feats = {
    ...battleMedicineDraft.feats,
    extras: [...(battleMedicineDraft.feats?.extras ?? []), "feat:wYerMk6F1RZb0Fwt"],
  };
  battleMedicineDraft.play.battleMedicineImmunities = [
    { healerId: character.id, expiresAt: Date.now() - 1_000 },
  ];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: battleMedicineDraft, force: true },
  });
  const battleMedicine = await api(`/api/characters/${character.id}/recovery`, {
    method: "POST",
    cookie: playerCookie,
    body: { activity: "battle-medicine", targetId: character.id, dc: 15 },
  });
  const battleEnvelope = battleMedicine.payload.character.data.play.battleMedicineImmunities;
  if (
    !Array.isArray(battleEnvelope) ||
    battleEnvelope.length !== 1 ||
    battleEnvelope[0]?.healerId !== character.id ||
    battleEnvelope[0]?.expiresAt < Date.now() + 23 * 60 * 60 * 1000
  ) {
    throw new Error("Battle Medicine did not replace an expired immunity with a one-day expiry");
  }
  const immuneBattleMedicine = await fetch(`${base}/api/characters/${character.id}/recovery`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({ activity: "battle-medicine", targetId: character.id, dc: 15 }),
  });
  if (immuneBattleMedicine.status !== 400) {
    throw new Error("Battle Medicine ignored an active timed immunity");
  }
  const clearedBattleMedicine = await api(`/api/characters/${character.id}/recovery/clear`, {
    method: "POST",
    cookie: playerCookie,
  });
  if (clearedBattleMedicine.payload.character.data.play.battleMedicineImmunities?.length !== 0) {
    throw new Error("Clearing recovery immunity did not clear Battle Medicine");
  }
  // A critical failure deals 1d8 damage, which can kill this 1-HP smoke
  // character and block the start-of-turn healing test below. Reset the
  // fixture to the known living baseline regardless of the rolled degree.
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: recoveryDraft, force: true },
  });
  log("Treat Wounds and Battle Medicine roll on the server and track timed immunity");

  const refocusDraft = JSON.parse(JSON.stringify(recoveryDraft));
  refocusDraft.spells.focus = ["spell:zNN9212H2FGfM7VS", "spell:jFmWSIpJGGebim6y"];
  refocusDraft.play.focusPoints = 0;
  refocusDraft.play.focusSpentSinceRefocus = 0;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: refocusDraft, force: true },
  });
  const combatStart = await emitAck(gmSocket, "initiative:start", {
    campaignId: campaign.id,
    sceneId: scene.id,
  });
  if (!combatStart?.ok) throw new Error("Could not start combat for the Refocus test");
  const refocusDuringCombat = await fetch(`${base}/api/characters/${character.id}/refocus`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({}),
  });
  if (refocusDuringCombat.status !== 400) {
    throw new Error(
      `Refocus was allowed during an active encounter (${refocusDuringCombat.status})`
    );
  }
  const combatEnd = await emitAck(gmSocket, "initiative:end", { campaignId: campaign.id });
  if (!combatEnd?.ok) throw new Error("Could not end combat after the Refocus test");

  const refocusOne = await api(`/api/characters/${character.id}/refocus`, {
    method: "POST",
    cookie: playerCookie,
    body: {},
  });
  if (
    refocusOne.payload.focusBefore !== 0 ||
    refocusOne.payload.focusAfter !== 1 ||
    refocusOne.payload.focusMax !== 2 ||
    refocusOne.payload.restored !== 1 ||
    refocusOne.payload.character.data.play.focusPoints !== 1
  ) {
    throw new Error("Refocus did not restore exactly 1 Focus Point from a 2-point pool");
  }
  const refocusTwo = await api(`/api/characters/${character.id}/refocus`, {
    method: "POST",
    cookie: playerCookie,
    body: {},
  });
  if (refocusTwo.payload.focusAfter !== 2) {
    throw new Error("A second Refocus did not fill the remaining focus point");
  }
  const refocusFull = await fetch(`${base}/api/characters/${character.id}/refocus`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: playerCookie },
    body: JSON.stringify({}),
  });
  if (refocusFull.status !== 400) {
    throw new Error(`Refocus at a full pool was not refused (${refocusFull.status})`);
  }
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: recoveryDraft, force: true },
  });
  log("Refocus is a 10-minute out-of-combat activity that restores 1 Focus Point");

  const libraryResponse = await fetch(`${base}/api/campaigns/${campaign.id}/audio/library`, {
    headers: { cookie: gmCookie },
  });
  if (libraryResponse.status !== 200) {
    throw new Error(`Music library failed (${libraryResponse.status})`);
  }
  const libraryPayload = await libraryResponse.json();
  if (!Array.isArray(libraryPayload.tracks) || libraryPayload.tracks.length < 55) {
    throw new Error("Bundled music library is missing tracks");
  }
  for (const mood of [
    "battle",
    "intense",
    "ambush",
    "exploration",
    "travel",
    "town",
    "tavern",
    "relaxing",
    "mystery",
    "caverns",
  ]) {
    if (!libraryPayload.tracks.some((track) => track.mood === mood)) {
      throw new Error(`Bundled music library is missing the ${mood} mood`);
    }
  }
  const battleLibraryTrack = libraryPayload.tracks.find(
    (track) => track.mood === "battle" && !track.added
  );
  if (!battleLibraryTrack?.url?.startsWith("/audio-library/")) {
    throw new Error("Bundled music library did not expose a battle track");
  }
  const libraryFile = await fetch(`${base}${battleLibraryTrack.url}`);
  if (
    libraryFile.status !== 200 ||
    !String(libraryFile.headers.get("content-type") || "").startsWith("audio/")
  ) {
    throw new Error("Bundled music file was not served as audio");
  }
  if (!String(libraryFile.headers.get("cache-control") || "").includes("max-age=")) {
    throw new Error("Bundled music file was served without cache headers");
  }
  const libraryForbidden = await fetch(`${base}/api/campaigns/${campaign.id}/audio/library`, {
    headers: { cookie: playerCookie },
  });
  if (libraryForbidden.status !== 403) {
    throw new Error("Player browsed the GM-only music library");
  }
  const addLibraryResponse = await fetch(
    `${base}/api/campaigns/${campaign.id}/audio/library/${encodeURIComponent(battleLibraryTrack.id)}`,
    { method: "POST", headers: { cookie: gmCookie } }
  );
  if (addLibraryResponse.status !== 201) {
    throw new Error(`Adding a library track failed (${addLibraryResponse.status})`);
  }
  const addedLibraryTrack = (await addLibraryResponse.json()).track;
  if (!addedLibraryTrack?.url?.startsWith("/audio-library/")) {
    throw new Error("Added library track did not keep its bundled URL");
  }
  const duplicateLibraryResponse = await fetch(
    `${base}/api/campaigns/${campaign.id}/audio/library/${encodeURIComponent(battleLibraryTrack.id)}`,
    { method: "POST", headers: { cookie: gmCookie } }
  );
  if (duplicateLibraryResponse.status !== 409) {
    throw new Error("Duplicate library track was accepted");
  }
  const libraryExport = await api(`/api/campaigns/${campaign.id}/export`, {
    cookie: gmCookie,
  });
  const importedLibrary = await api("/api/campaigns/import", {
    method: "POST",
    cookie: gmCookie,
    body: libraryExport.payload,
  });
  if (importedLibrary.payload.stats?.audioTracks !== 1) {
    throw new Error("Campaign import did not carry the bundled library track");
  }
  const importedLibraryTable = await api(
    `/api/campaigns/${importedLibrary.payload.campaign.id}/table`,
    { cookie: gmCookie }
  );
  if (
    !importedLibraryTable.payload.audioTracks?.some((track) => track.url === addedLibraryTrack.url)
  ) {
    throw new Error("Imported campaign lost the bundled library URL");
  }
  await api(`/api/campaigns/${importedLibrary.payload.campaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: importedLibrary.payload.campaign.name },
  });
  await api(`/api/campaigns/${campaign.id}/audio/${addedLibraryTrack.id}`, {
    method: "DELETE",
    cookie: gmCookie,
  });
  log("music library exposes open-licensed mood tracks and the GM can add one");

  const wav = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
    0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x40, 0x1f, 0x00, 0x00, 0x80, 0x3e, 0x00, 0x00,
    0x02, 0x00, 0x10, 0x00, 0x64, 0x61, 0x74, 0x61, 0x00, 0x00, 0x00, 0x00,
  ]);
  const audioForm = new FormData();
  audioForm.append("file", new Blob([wav], { type: "audio/wav" }), "smoke-theme.wav");
  const audioTracksPromise = waitForEvent(playerSocket, "audio:tracks", (payload) =>
    payload.tracks?.some((track) => track.name === "smoke-theme")
  );
  const audioUpload = await fetch(`${base}/api/uploads/audio`, {
    method: "POST",
    headers: { cookie: gmCookie, "x-campaign-id": campaign.id },
    body: audioForm,
  });
  if (audioUpload.status !== 201) {
    throw new Error(`Audio upload failed (${audioUpload.status})`);
  }
  const uploadedTracks = await audioTracksPromise;
  if (!uploadedTracks.tracks.some((track) => track.name === "smoke-theme")) {
    throw new Error("New soundtrack did not reach the connected player");
  }
  const audioTrack = (await audioUpload.json()).track;
  if (!audioTrack?.id || audioTrack.url.startsWith("/uploads/") === false) {
    throw new Error("Audio upload did not return a stored track");
  }
  const anonymousAudioFile = await fetch(`${base}${audioTrack.url}`);
  if (anonymousAudioFile.status !== 401) {
    throw new Error("Uploaded audio was readable without a session");
  }
  const audioStatePromise = waitForEvent(
    playerSocket,
    "audio:state",
    (payload) => payload.state?.trackId === audioTrack.id && payload.state?.playing === true
  );
  gmSocket.emit("audio:update", {
    campaignId: campaign.id,
    trackId: audioTrack.id,
    playing: true,
    position: 12.5,
  });
  await audioStatePromise;
  const audioTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    audioTable.payload.audioTracks?.length !== 1 ||
    audioTable.payload.audioState?.trackId !== audioTrack.id ||
    audioTable.payload.audioState?.playing !== true ||
    audioTable.payload.audioState?.position !== 12.5
  ) {
    throw new Error("Audio track or playback state was not persisted");
  }
  const audioExport = await api(`/api/campaigns/${campaign.id}/export`, { cookie: gmCookie });
  if (!audioExport.payload.audioTracks?.some((track) => track.id === audioTrack.id)) {
    throw new Error("Campaign export did not include the soundtrack");
  }
  const importedAudio = await api("/api/campaigns/import", {
    method: "POST",
    cookie: gmCookie,
    body: audioExport.payload,
  });
  if (importedAudio.payload.stats?.audioTracks !== 1) {
    throw new Error("Campaign import did not report the soundtrack");
  }
  const importedAudioTable = await api(
    `/api/campaigns/${importedAudio.payload.campaign.id}/table`,
    { cookie: gmCookie }
  );
  const importedAudioTrack = importedAudioTable.payload.audioTracks?.[0];
  if (
    importedAudioTable.payload.audioTracks?.length !== 1 ||
    !String(importedAudioTrack?.url).startsWith("/uploads/") ||
    importedAudioTrack?.name !== audioTrack.name ||
    importedAudioTrack?.sortOrder !== audioExport.payload.audioTracks[0]?.sortOrder
  ) {
    throw new Error("Campaign import did not carry the soundtrack metadata");
  }
  const importedAudioFile = await fetch(`${base}${importedAudioTrack.url}`, {
    headers: { cookie: gmCookie },
  });
  if (importedAudioFile.status !== 200) {
    throw new Error("Campaign import did not copy the soundtrack file");
  }
  await api(`/api/campaigns/${importedAudio.payload.campaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: importedAudio.payload.campaign.name },
  });
  log("soundtrack survives campaign export and import");
  playerSocket.emit("audio:update", {
    campaignId: campaign.id,
    trackId: audioTrack.id,
    playing: false,
    position: 0,
  });
  await delay(200);
  const audioAfterPlayer = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  if (audioAfterPlayer.payload.audioState?.playing !== true) {
    throw new Error("Player changed the shared audio state");
  }
  const audioTracksCleared = waitForEvent(
    playerSocket,
    "audio:tracks",
    (payload) => payload.tracks?.length === 0
  );
  const audioDelete = await api(`/api/campaigns/${campaign.id}/audio/${audioTrack.id}`, {
    method: "DELETE",
    cookie: gmCookie,
  });
  await audioTracksCleared;
  if (!audioDelete.payload.ok) throw new Error("GM could not delete the audio track");
  const deletedAudioFile = await fetch(`${base}${audioTrack.url}`, {
    headers: { cookie: gmCookie },
  });
  if (deletedAudioFile.status !== 404) {
    throw new Error("Deleting a soundtrack left its backing file behind");
  }
  const audioTableAfter = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  if (
    audioTableAfter.payload.audioTracks?.length !== 0 ||
    audioTableAfter.payload.audioState?.trackId !== null
  ) {
    throw new Error("Deleted audio track or state was not cleared");
  }
  log("GM uploads and controls the shared soundtrack; players cannot change it");

  const initiativePromise = waitForEvent(playerSocket, "initiative:updated", (payload) =>
    payload.entries.some((entry) => entry.tokenId === token.id)
  );
  gmSocket.emit("initiative:roll", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenIds: [token.id],
  });
  const initiative = await initiativePromise;
  const entry = initiative.entries.find((item) => item.tokenId === token.id);
  if (!entry) throw new Error("Token missing from initiative order");
  const rerollPromise = waitForEvent(playerSocket, "initiative:updated", (payload) =>
    payload.entries.some((item) => item.id === entry.id)
  );
  gmSocket.emit("initiative:reroll", { campaignId: campaign.id, entryId: entry.id });
  await rerollPromise;
  log("initiative roll and individual reroll reached the player");

  // The last pending roll starts combat automatically; the first combatant
  // must still get its start-of-turn fast healing.
  const startHealSnapshot = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const startHealMax = startHealSnapshot.payload.character.summary.hp;
  const startHealAmount = Math.min(5, Math.max(1, startHealMax - 1));
  const startHealDraft = JSON.parse(JSON.stringify(startHealSnapshot.payload.character.data));
  startHealDraft.play.conditions = [];
  startHealDraft.play.tempHp = 0;
  startHealDraft.play.fastHealing = startHealAmount;
  startHealDraft.play.fastHealingActive = true;
  startHealDraft.play.hp = startHealMax - startHealAmount;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: startHealDraft, force: true },
  });

  const setupPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 0 &&
      payload.entries.some((item) => item.tokenId === token.id && item.pending)
  );
  const setupResult = await emitAck(gmSocket, "initiative:start", {
    campaignId: campaign.id,
    sceneId: scene.id,
  });
  const setup = await setupPromise;
  if (!setupResult?.ok || setupResult.pending !== 1) {
    throw new Error("Starting combat did not create one pending player roll");
  }
  const pendingEntry = setup.entries.find((item) => item.tokenId === token.id);
  if (!pendingEntry?.pending) throw new Error("Player token was not pending initiative");

  const submittedPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 1 &&
      payload.entries.some((item) => item.id === pendingEntry.id && !item.pending)
  );
  const startHealPromise = waitForEvent(
    playerSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.currentHp === startHealMax &&
      payload.data?.play?.fastHealing === startHealAmount,
    15_000
  );
  const initiativeRollCardPromise = waitForEvent(
    gmSocket,
    "chat:message",
    (message) =>
      message.type === "roll" &&
      typeof message.content === "string" &&
      message.content.startsWith("Initiative (")
  );
  const submitted = await emitAck(playerSocket, "initiative:submit", {
    campaignId: campaign.id,
    entryId: pendingEntry.id,
  });
  await submittedPromise;
  if (!submitted?.ok || typeof submitted.initiative !== "number") {
    throw new Error("Player initiative submission did not produce a roll");
  }
  const initiativeRollCard = await initiativeRollCardPromise;
  if (
    initiativeRollCard.visibility !== "all" ||
    initiativeRollCard.data?.total !== submitted.initiative ||
    typeof initiativeRollCard.data?.d20 !== "number" ||
    !/^1d20[+-]\d+$/.test(initiativeRollCard.data?.formula ?? "")
  ) {
    throw new Error("Prompted initiative roll was not shared as a public roll card");
  }
  log("prompted initiative rolls post a public roll card");
  await startHealPromise;
  const clearedStartHeal = JSON.parse(JSON.stringify(startHealDraft));
  clearedStartHeal.play.fastHealing = 0;
  clearedStartHeal.play.hp = startHealMax;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: clearedStartHeal, force: true },
  });
  log("the last initiative submission runs the first start-of-turn healing");

  const endedTurnPromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.round === 2
  );
  const endedTurn = await emitAck(playerSocket, "initiative:end-turn", {
    campaignId: campaign.id,
  });
  await endedTurnPromise;
  if (!endedTurn?.ok) throw new Error("The active player could not end their turn");

  const endRoundSheet = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const endRoundDraft = JSON.parse(JSON.stringify(endRoundSheet.payload.character.data));
  endRoundDraft.play.hp = endRoundSheet.payload.character.summary.hp;
  endRoundDraft.play.persistentDamage = [
    { id: "pd_end_round", formula: "1d6", type: "fire", dc: 15 },
  ];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: endRoundDraft, force: true },
  });
  const endRoundHpPromise = waitForEvent(
    playerSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.currentHp < endRoundSheet.payload.character.summary.hp
  );
  const endedRoundPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) => payload.round === 3
  );
  const endedRound = await emitAck(gmSocket, "initiative:end-round", {
    campaignId: campaign.id,
  });
  await endedRoundPromise;
  await endRoundHpPromise;
  if (!endedRound?.ok) throw new Error("The GM could not end the round");
  log("GM end round advances the round through the turn pipeline");

  const endedCombatPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) => payload.entries.length === 0
  );
  const endedCombat = await emitAck(gmSocket, "initiative:end", {
    campaignId: campaign.id,
  });
  await endedCombatPromise;
  if (!endedCombat?.ok) throw new Error("The GM could not end combat");
  log("combat setup, player initiative, end turn, and end combat work");

  // Delay / Ready: the player delays, returns after the next foe, and a
  // readied action clears when the player's turn begins.
  const delayEntries = [
    {
      id: "dly_g1",
      tokenId: null,
      name: "Delay Foe One",
      initiative: 25,
      color: "#a33",
      ownerId: null,
      sceneId: null,
    },
    {
      id: "dly_p",
      tokenId: null,
      name: "Delay Hero",
      initiative: 20,
      color: "#3a3",
      ownerId: player.id,
      sceneId: null,
    },
    {
      id: "dly_g2",
      tokenId: null,
      name: "Delay Foe Two",
      initiative: 10,
      color: "#a33",
      ownerId: null,
      sceneId: null,
    },
  ];
  const delaySetupPromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.entries.some((item) => item.id === "dly_p") && payload.turnIndex === 1
  );
  gmSocket.emit("initiative:update", {
    campaignId: campaign.id,
    entries: delayEntries,
    round: 1,
    turnIndex: 1,
  });
  const delaySetupState = await delaySetupPromise;
  if (typeof delaySetupState.version !== "string") {
    throw new Error("The GM initiative broadcast did not include a version");
  }
  const readyResult = await emitAck(playerSocket, "initiative:ready", {
    campaignId: campaign.id,
    entryId: "dly_p",
    readied: true,
  });
  if (!readyResult?.ok) throw new Error(`Player could not Ready: ${JSON.stringify(readyResult)}`);
  const delayedPromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) =>
      payload.turnIndex === 2 &&
      payload.entries.find((item) => item.id === "dly_p")?.delayed === true
  );
  const delayResult = await emitAck(playerSocket, "initiative:delay", {
    campaignId: campaign.id,
    entryId: "dly_p",
  });
  const delayedState = await delayedPromise;
  if (!delayResult?.ok) throw new Error(`Player could not Delay: ${JSON.stringify(delayResult)}`);
  if (delayedState.entries.find((item) => item.id === "dly_p")?.readied) {
    throw new Error("Delaying kept the readied action");
  }
  // A GM edit based on the order from before the player's Delay is refused,
  // so it can't silently undo the Delay.
  const staleOrderToast = waitForEvent(gmSocket, "error:toast", (payload) =>
    /initiative order changed/.test(payload.message)
  );
  gmSocket.emit("initiative:update", {
    campaignId: campaign.id,
    entries: delayEntries,
    round: 1,
    turnIndex: 1,
    baseVersion: delaySetupState.version,
  });
  await staleOrderToast;
  const afterStaleOrder = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    afterStaleOrder.payload.turnIndex !== 2 ||
    afterStaleOrder.payload.initiativeVersion !== delayedState.version
  ) {
    throw new Error("A stale initiative edit overwrote the player's Delay");
  }
  log("stale initiative edits are refused instead of overwriting newer turns");
  const notActiveDelay = await emitAck(playerSocket, "initiative:delay", {
    campaignId: campaign.id,
    entryId: "dly_p",
  });
  if (notActiveDelay?.ok !== false) throw new Error("A combatant could Delay off-turn");
  const returnedPromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.entries.map((item) => item.id).join(",") === "dly_g1,dly_g2,dly_p"
  );
  const returnResult = await emitAck(playerSocket, "initiative:return", {
    campaignId: campaign.id,
    entryId: "dly_p",
  });
  const returnedState = await returnedPromise;
  const returnedEntry = returnedState.entries.find((item) => item.id === "dly_p");
  if (
    !returnResult?.ok ||
    returnedState.turnIndex !== 1 ||
    returnedEntry?.delayed ||
    returnedEntry?.initiative !== 10
  ) {
    throw new Error(`Return from Delay was wrong: ${JSON.stringify(returnedState)}`);
  }
  await emitAck(playerSocket, "initiative:ready", {
    campaignId: campaign.id,
    entryId: "dly_p",
    readied: true,
  });
  const heroTurnPromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) =>
      payload.turnIndex === 2 &&
      payload.entries.find((item) => item.id === "dly_p")?.readied === false
  );
  const foeTurnEnd = await emitAck(gmSocket, "initiative:end-turn", { campaignId: campaign.id });
  await heroTurnPromise;
  if (!foeTurnEnd?.ok) throw new Error("GM could not end the foe's turn");
  await emitAck(gmSocket, "initiative:end", { campaignId: campaign.id });
  log("Delay returns after the next creature and Ready clears at the turn start");

  const automationSheet = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const automationDraft = JSON.parse(JSON.stringify(automationSheet.payload.character.data));
  automationDraft.play.hp = automationSheet.payload.character.summary.hp;
  automationDraft.play.tempHp = 0;
  automationDraft.play.conditions = [
    { name: "Frightened", value: 2, duration: null },
    { name: "Clumsy", value: 1, duration: 2 },
  ];
  automationDraft.play.persistentDamage = [
    { id: "pd_smoke", formula: "1d6", type: "fire", dc: 15 },
  ];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: automationDraft, force: true },
  });

  const automationSetupPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 0 &&
      payload.entries.some((entry) => entry.tokenId === token.id && entry.pending)
  );
  const automationSetup = await emitAck(gmSocket, "initiative:start", {
    campaignId: campaign.id,
    sceneId: scene.id,
  });
  const automationOrder = await automationSetupPromise;
  const automationEntry = automationOrder.entries.find((entry) => entry.tokenId === token.id);
  if (!automationSetup?.ok || !automationEntry?.pending) {
    throw new Error("Persistent-damage combat setup did not create a pending player roll");
  }
  const automationSubmitPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 1 &&
      payload.entries.some((entry) => entry.id === automationEntry.id && !entry.pending)
  );
  await emitAck(playerSocket, "initiative:submit", {
    campaignId: campaign.id,
    entryId: automationEntry.id,
  });
  await automationSubmitPromise;

  const automationChatPromise = waitForEvent(
    playerSocket,
    "chat:message",
    (message) => message.authorName === "Combat automation" && /end of turn/i.test(message.content)
  );
  const undoAvailablePromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.canUndoTurn === true && payload.undoTurnKind === "turn"
  );
  const automationHpPromise = waitForEvent(
    playerSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.currentHp < automationSheet.payload.character.summary.hp
  );
  const automationTurn = await emitAck(playerSocket, "initiative:end-turn", {
    campaignId: campaign.id,
  });
  await automationHpPromise;
  await automationChatPromise;
  await undoAvailablePromise;
  if (!automationTurn?.ok) throw new Error("The active player could not end their turn");
  const automationAfter = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  if (
    automationAfter.payload.character.summary.currentHp >=
    automationSheet.payload.character.summary.hp
  ) {
    throw new Error("End turn did not apply persistent damage to the linked character");
  }
  const automationConditions = automationAfter.payload.character.data.play.conditions ?? [];
  const frightened = automationConditions.find(
    (condition) => String(condition.name).toLowerCase() === "frightened"
  );
  const clumsy = automationConditions.find(
    (condition) => String(condition.name).toLowerCase() === "clumsy"
  );
  if (frightened?.value !== 1 || clumsy?.duration !== 1) {
    throw new Error("End turn did not tick Frightened and round-based condition durations");
  }

  const deniedUndo = await emitAck(playerSocket, "initiative:undo-turn", {
    campaignId: campaign.id,
  });
  if (deniedUndo?.ok) throw new Error("A player could undo the last turn");
  const undoStatePromise = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.round === 1 && payload.canUndoTurn === false
  );
  const undoSheetPromise = waitForEvent(
    playerSocket,
    "character:updated",
    (payload) =>
      payload.characterId === character.id &&
      payload.summary.currentHp === automationSheet.payload.character.summary.hp
  );
  const undoResult = await emitAck(gmSocket, "initiative:undo-turn", {
    campaignId: campaign.id,
  });
  await undoStatePromise;
  await undoSheetPromise;
  if (!undoResult?.ok) throw new Error("The GM could not undo the last end of turn");
  const undoneSheet = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const undoneConditions = undoneSheet.payload.character.data.play.conditions ?? [];
  const restoredFrightened = undoneConditions.find(
    (condition) => String(condition.name).toLowerCase() === "frightened"
  );
  const restoredClumsy = undoneConditions.find(
    (condition) => String(condition.name).toLowerCase() === "clumsy"
  );
  if (
    undoneSheet.payload.character.summary.currentHp !==
      automationSheet.payload.character.summary.hp ||
    restoredFrightened?.value !== 2 ||
    restoredClumsy?.duration !== 2 ||
    (undoneSheet.payload.character.data.play.persistentDamage ?? []).length !== 1
  ) {
    throw new Error("GM undo did not restore HP, conditions, and persistent damage");
  }
  const secondUndo = await emitAck(gmSocket, "initiative:undo-turn", {
    campaignId: campaign.id,
  });
  if (secondUndo?.ok) throw new Error("The undo snapshot was reusable");
  log("GM undo restores end-of-turn HP, conditions, and the turn marker once");

  const staleUndoAvailable = waitForEvent(
    gmSocket,
    "initiative:updated",
    (payload) => payload.canUndoTurn === true && payload.undoTurnKind === "turn"
  );
  const staleTurn = await emitAck(playerSocket, "initiative:end-turn", {
    campaignId: campaign.id,
  });
  if (!staleTurn?.ok) throw new Error("Could not start the stale-undo check");
  await staleUndoAvailable;
  const staleSheet = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const staleDraft = JSON.parse(JSON.stringify(staleSheet.payload.character.data));
  staleDraft.play.hp = 1;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: staleDraft, force: true },
  });
  const staleUndo = await emitAck(gmSocket, "initiative:undo-turn", {
    campaignId: campaign.id,
  });
  if (staleUndo?.ok) throw new Error("Turn undo overwrote a sheet edit made after the turn ended");
  const staleAfter = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  if (staleAfter.payload.character.summary.currentHp !== 1) {
    throw new Error("Refused turn undo still changed the edited sheet");
  }
  log("turn undo refuses to overwrite a later sheet edit");

  gmSocket.emit("initiative:end", { campaignId: campaign.id });
  await delay(150);
  log("end turn applies persistent damage and posts combat automation");

  const dyingSheet = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const dyingDraft = JSON.parse(JSON.stringify(dyingSheet.payload.character.data));
  dyingDraft.play.hp = 0;
  dyingDraft.play.tempHp = 0;
  dyingDraft.play.conditions = [{ name: "Dying", value: 1, duration: null }];
  dyingDraft.play.heroPoints = 1;
  dyingDraft.play.fastHealing = 0;
  dyingDraft.play.fastHealingActive = true;
  dyingDraft.play.regeneration = 0;
  dyingDraft.play.persistentDamage = [];
  dyingDraft.play.afflictions = [];
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: dyingDraft, force: true },
  });

  const dyingSetupPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 0 &&
      payload.entries.some((entry) => entry.tokenId === token.id && entry.pending)
  );
  const dyingSetup = await emitAck(gmSocket, "initiative:start", {
    campaignId: campaign.id,
    sceneId: scene.id,
  });
  const dyingOrder = await dyingSetupPromise;
  const dyingEntry = dyingOrder.entries.find((entry) => entry.tokenId === token.id);
  if (!dyingSetup?.ok || !dyingEntry?.pending) {
    throw new Error("Dying combat setup did not create a pending player roll");
  }
  const dyingSubmitPromise = waitForEvent(
    playerSocket,
    "initiative:updated",
    (payload) =>
      payload.round === 1 &&
      payload.entries.some((entry) => entry.id === dyingEntry.id && !entry.pending)
  );
  const dyingPromptPromise = waitForEvent(playerSocket, "initiative:updated", (payload) =>
    payload.entries.some(
      (entry) =>
        entry.id === dyingEntry.id &&
        entry.pendingStart?.kind === "dying" &&
        entry.pendingStart?.recoveryDc === 11
    )
  );
  await emitAck(playerSocket, "initiative:submit", {
    campaignId: campaign.id,
    entryId: dyingEntry.id,
  });
  await dyingSubmitPromise;
  const dyingPrompt = await dyingPromptPromise;
  const dyingPromptEntry = dyingPrompt.entries.find((entry) => entry.id === dyingEntry.id);
  if (dyingPromptEntry?.pendingStart?.heroPoints !== 1) {
    throw new Error("Dying start-of-turn prompt did not carry the Hero Point count");
  }

  const blockedEndTurn = await emitAck(playerSocket, "initiative:end-turn", {
    campaignId: campaign.id,
  });
  if (blockedEndTurn?.ok) {
    throw new Error("End turn was not blocked by the pending Heroic Recovery choice");
  }

  const dyingResolvedPromise = waitForEvent(playerSocket, "initiative:updated", (payload) =>
    payload.entries.some((entry) => entry.id === dyingEntry.id && !entry.pendingStart)
  );
  const dyingResolved = await emitAck(playerSocket, "initiative:resolve-start", {
    campaignId: campaign.id,
    entryId: dyingEntry.id,
    choice: "heroic-recovery",
  });
  await dyingResolvedPromise;
  if (!dyingResolved?.ok) throw new Error("The player could not use Heroic Recovery");
  const stabilized = await api(`/api/characters/${character.id}`, {
    cookie: playerCookie,
  });
  const stabilizedConditions = stabilized.payload.character.data.play.conditions ?? [];
  if (
    stabilized.payload.character.data.play.heroPoints !== 0 ||
    stabilizedConditions.some((condition) => String(condition.name).toLowerCase() === "dying") ||
    !stabilizedConditions.some(
      (condition) => String(condition.name).toLowerCase() === "unconscious"
    )
  ) {
    throw new Error("Heroic Recovery did not spend the point and leave the hero unconscious");
  }
  gmSocket.emit("initiative:end", { campaignId: campaign.id });
  await delay(150);
  log("dying start-of-turn pauses for Heroic Recovery and blocks End turn");

  const restoredDraft = JSON.parse(JSON.stringify(stabilized.payload.character.data));
  restoredDraft.play.hp = stabilized.payload.character.summary.hp;
  restoredDraft.play.tempHp = 0;
  restoredDraft.play.conditions = [];
  restoredDraft.play.heroPoints = 0;
  await api(`/api/characters/${character.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: { data: restoredDraft, force: true },
  });

  const smokeGroup = "grp_smoke";
  const goblinOne = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Smoke Goblin 1",
      x: 300,
      y: 300,
      size: 1,
      color: "#a34a4a",
      hpCurrent: 6,
      hpMax: 6,
      ac: 16,
      initiativeBonus: 2,
      groupId: smokeGroup,
      groupName: "Smoke Goblins",
    },
  });
  const goblinTwo = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: {
      name: "Smoke Goblin 2",
      x: 370,
      y: 300,
      size: 1,
      color: "#a34a4a",
      hpCurrent: 6,
      hpMax: 6,
      ac: 16,
      initiativeBonus: 2,
      groupId: smokeGroup,
      groupName: "Smoke Goblins",
    },
  });
  if (goblinOne?.groupName !== "Smoke Goblins" || goblinTwo?.groupId !== smokeGroup) {
    throw new Error("Group metadata missing from smoke tokens");
  }
  const groupInitiativePromise = waitForEvent(playerSocket, "initiative:updated", (payload) =>
    payload.entries.some((entry) => entry.groupId === smokeGroup)
  );
  gmSocket.emit("initiative:roll", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenIds: [goblinOne.id, goblinTwo.id],
  });
  const groupInitiative = await groupInitiativePromise;
  const groupEntries = groupInitiative.entries.filter((entry) => entry.groupId === smokeGroup);
  if (groupEntries.length !== 1 || !groupEntries[0].name.includes("×2")) {
    throw new Error("Grouped monsters did not share one initiative entry");
  }
  log("monster groups shared one initiative roll");

  const beforeReconnect = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  playerSocket.disconnect();
  await delay(150);
  const offlineMove = waitForEvent(
    gmSocket,
    "token:moved",
    (event) => event.tokenId === token.id && event.x === 420 && event.y === 360
  );
  gmSocket.emit("token:move", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenId: token.id,
    x: 420,
    y: 360,
  });
  await offlineMove;
  const reconnectedPlayer = await connectSocket(playerCookie);
  await emitAck(reconnectedPlayer, "campaign:join", { campaignId: campaign.id });
  const reconnectedTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const reconnectedToken = reconnectedTable.payload.tokens.find((entry) => entry.id === token.id);
  if (!reconnectedToken || reconnectedToken.x !== 420 || reconnectedToken.y !== 360) {
    throw new Error("Reconnected client did not receive the authoritative token position");
  }
  if (reconnectedTable.payload.revision <= beforeReconnect.payload.revision) {
    throw new Error("Reconnect snapshot did not advance the campaign revision");
  }
  reconnectedPlayer.close();
  log("disconnected client caught up from the authoritative snapshot");

  // Assistive combat: optional roll targets, GM-confirmed application, and undo.
  const rollPlayerSocket = await connectSocket(playerCookie);
  await emitAck(rollPlayerSocket, "campaign:join", { campaignId: campaign.id });
  const targetedRoll = await emitAck(gmSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "2d6+3",
    label: "Smoke targeting damage",
    rollKind: "damage",
    damage: { damageType: "fire" },
    targetTokenIds: [goblinOne.id, "tok_missing"],
  });
  if (
    !targetedRoll?.data?.targets?.some((target) => target.tokenId === goblinOne.id) ||
    targetedRoll.data.targets.length !== 1 ||
    targetedRoll.data.rollKind !== "damage" ||
    targetedRoll.data.damage?.damageType !== "fire"
  ) {
    throw new Error("Targeted roll did not record the resolved target and metadata");
  }
  const untargetedRoll = await emitAck(rollPlayerSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d20",
    label: "Smoke untargeted roll",
    rollKind: "attack",
  });
  if (untargetedRoll?.data?.targets?.length) {
    throw new Error("An untargeted roll unexpectedly attached targets");
  }
  const hiddenRollTarget = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Hidden Roll Target", x: 40, y: 40, hidden: true, hpCurrent: 5, hpMax: 5 },
  });
  const hiddenTargetRoll = await emitAck(rollPlayerSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d20",
    label: "Smoke hidden target roll",
    rollKind: "attack",
    targetTokenIds: [hiddenRollTarget.id],
  });
  if (hiddenTargetRoll?.data?.targets?.length) {
    throw new Error("A player roll attached a hidden token target");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: hiddenRollTarget.id });
  log("roll targets resolve visible tokens and stay optional");

  const damageEffect = { kind: "damage", amount: 4, damageType: "fire" };
  const deniedApply = await emitAck(rollPlayerSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: targetedRoll.id,
    tokenIds: [goblinOne.id],
    effect: damageEffect,
    preview: true,
  });
  if (deniedApply?.ok) throw new Error("A player could preview a roll-card effect");
  const previewDamage = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: targetedRoll.id,
    tokenIds: [goblinOne.id],
    effect: damageEffect,
    preview: true,
  });
  if (
    !previewDamage?.ok ||
    previewDamage.preview.length !== 1 ||
    previewDamage.preview[0].hpBefore !== 6 ||
    previewDamage.preview[0].hpAfter !== 2
  ) {
    throw new Error("Roll-card damage preview did not report the expected HP change");
  }
  const previewTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const previewGoblin = previewTable.payload.tokens.find((entry) => entry.id === goblinOne.id);
  if (previewGoblin?.hpCurrent !== 6) {
    throw new Error("Previewing a roll-card effect changed token HP");
  }
  const zeroDamage = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: targetedRoll.id,
    tokenIds: [goblinOne.id],
    effect: { kind: "damage", amount: 0 },
    preview: true,
  });
  if (zeroDamage?.ok) throw new Error("Zero damage was accepted by roll-card apply");
  const damageUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => typeof event.label === "string" && event.label.startsWith("4 fire damage")
  );
  const appliedDamage = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: targetedRoll.id,
    tokenIds: [goblinOne.id],
    effect: damageEffect,
  });
  await damageUndoOffer;
  if (!appliedDamage?.ok || appliedDamage.preview[0]?.hpAfter !== 2 || !appliedDamage.undoLabel) {
    throw new Error("Roll-card damage was not applied");
  }
  const appliedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (appliedTable.payload.tokens.find((entry) => entry.id === goblinOne.id)?.hpCurrent !== 2) {
    throw new Error("Applied roll-card damage did not update the token");
  }
  const damageUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!damageUndo?.ok) throw new Error("The GM could not undo applied roll-card damage");
  const damageUndoneTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: gmCookie,
  });
  if (
    damageUndoneTable.payload.tokens.find((entry) => entry.id === goblinOne.id)?.hpCurrent !== 6
  ) {
    throw new Error("Undo did not restore roll-card damage");
  }
  log("GM previews, applies, and undoes roll-card damage");

  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: goblinTwo.id, hpCurrent: 2 },
  });
  await delay(120);
  const previewHeal = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: untargetedRoll.id,
    tokenIds: [goblinTwo.id],
    effect: { kind: "heal", amount: 3 },
    preview: true,
  });
  if (!previewHeal?.ok || previewHeal.preview[0]?.hpAfter !== 5) {
    throw new Error("Roll-card healing preview was not correct");
  }
  const healUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => typeof event.label === "string" && event.label.startsWith("3 healing")
  );
  const appliedHeal = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: untargetedRoll.id,
    tokenIds: [goblinTwo.id],
    effect: { kind: "heal", amount: 3 },
  });
  await healUndoOffer;
  if (!appliedHeal?.ok || appliedHeal.preview[0]?.hpAfter !== 5) {
    throw new Error("Roll-card healing was not applied");
  }
  const healUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!healUndo?.ok) throw new Error("The GM could not undo roll-card healing");
  const healUndoneTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (healUndoneTable.payload.tokens.find((entry) => entry.id === goblinTwo.id)?.hpCurrent !== 2) {
    throw new Error("Undo did not restore the pre-heal hit points");
  }
  log("GM applies and undoes healing from an untargeted roll");

  const conditionEffect = {
    kind: "condition",
    name: "Frightened",
    value: 2,
    duration: 3,
  };
  const previewCondition = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: untargetedRoll.id,
    tokenIds: [goblinTwo.id],
    effect: conditionEffect,
    preview: true,
  });
  if (
    !previewCondition?.ok ||
    !previewCondition.preview[0]?.conditionsAfter.some((label) => label.startsWith("Frightened 2"))
  ) {
    throw new Error("Roll-card condition preview was not correct");
  }
  const conditionUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => typeof event.label === "string" && event.label.startsWith("Frightened condition 2")
  );
  const appliedCondition = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: untargetedRoll.id,
    tokenIds: [goblinTwo.id],
    effect: conditionEffect,
  });
  await conditionUndoOffer;
  if (!appliedCondition?.ok) throw new Error("Roll-card condition was not applied");
  const conditionedTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (
    !conditionedTable.payload.tokens
      .find((entry) => entry.id === goblinTwo.id)
      ?.conditions.some((entry) => entry.name === "Frightened" && entry.value === 2)
  ) {
    throw new Error("Applied roll-card condition was not stored on the token");
  }
  const conditionUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!conditionUndo?.ok) throw new Error("The GM could not undo the roll-card condition");
  log("GM applies and undoes conditions from a roll card");

  const guardToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Undo Guard Token", x: 80, y: 80, hpCurrent: 10, hpMax: 10 },
  });
  await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: untargetedRoll.id,
    tokenIds: [guardToken.id],
    effect: { kind: "damage", amount: 2 },
  });
  gmSocket.emit("token:update", {
    campaignId: campaign.id,
    token: { id: guardToken.id, hpCurrent: 7 },
  });
  await delay(120);
  const guardedUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (guardedUndo?.ok) {
    throw new Error("Undo overwrote a token that changed after the roll-card apply");
  }
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: guardToken.id });
  const cleanupTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const cleanupGoblin = cleanupTable.payload.tokens.find((entry) => entry.id === goblinTwo.id);
  if (cleanupGoblin?.hpCurrent === 2) {
    gmSocket.emit("token:update", {
      campaignId: campaign.id,
      token: { id: goblinTwo.id, hpCurrent: 6 },
    });
  }
  rollPlayerSocket.close();
  log("roll-card undo refuses to overwrite a later token change");

  // One-step GM undo for common table and party mistakes.
  const undoToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: scene.id,
    token: { name: "Undo Test Token", x: 120, y: 120 },
  });
  if (!undoToken?.id) throw new Error("Could not create the undo test token");
  const deleteUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "token delete"
  );
  gmSocket.emit("token:delete", { campaignId: campaign.id, tokenId: undoToken.id });
  await deleteUndoOffer;
  const undoPlayerSocket = await connectSocket(playerCookie);
  await emitAck(undoPlayerSocket, "campaign:join", { campaignId: campaign.id });
  const playerUndo = await emitAck(undoPlayerSocket, "campaign:undo", {
    campaignId: campaign.id,
  });
  undoPlayerSocket.close();
  if (playerUndo?.ok) throw new Error("A player could use the general undo");
  const restoredTokenEvent = waitForEvent(
    gmSocket,
    "token:created",
    (event) => event.id === undoToken.id
  );
  const deleteUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  await restoredTokenEvent;
  if (!deleteUndo?.ok) throw new Error("The GM could not undo the token delete");
  const afterDeleteUndo = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (!afterDeleteUndo.payload.tokens.some((entry) => entry.id === undoToken.id)) {
    throw new Error("Token delete undo did not restore the token");
  }
  log("GM undo restores a deleted token");

  const bulkTokens = [];
  for (const name of ["Bulk Undo A", "Bulk Undo B", "Bulk Undo C"]) {
    const created = await emitAck(gmSocket, "token:create", {
      campaignId: campaign.id,
      sceneId: scene.id,
      token: { name, x: 160, y: 160 },
    });
    if (!created?.id) throw new Error(`Could not create bulk undo token ${name}`);
    bulkTokens.push(created.id);
  }
  const bulkUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "bulk token delete"
  );
  gmSocket.emit("tokens:delete", { campaignId: campaign.id, tokenIds: bulkTokens });
  await bulkUndoOffer;
  const bulkUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!bulkUndo?.ok) throw new Error("The GM could not undo the bulk token delete");
  const afterBulkUndo = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  for (const tokenId of bulkTokens) {
    if (!afterBulkUndo.payload.tokens.some((entry) => entry.id === tokenId)) {
      throw new Error("Bulk token delete undo did not restore every token");
    }
  }
  log("GM undo restores every token removed by a bulk delete");

  const moveUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "token move"
  );
  gmSocket.emit("token:move", {
    campaignId: campaign.id,
    sceneId: scene.id,
    tokenId: undoToken.id,
    x: 220,
    y: 220,
  });
  await moveUndoOffer;
  const moveUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!moveUndo?.ok) throw new Error("The GM could not undo the token move");
  const afterMoveUndo = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const movedBack = afterMoveUndo.payload.tokens.find((entry) => entry.id === undoToken.id);
  if (!movedBack || movedBack.x !== 120 || movedBack.y !== 120) {
    throw new Error("Token move undo did not restore the previous position");
  }
  log("GM undo restores a token move");

  const undoScene = await emitAck(gmSocket, "scene:create", {
    campaignId: campaign.id,
    scene: { name: "Undo Scene", width: 800, height: 600, gridSize: 70, visible: true },
  });
  if (!undoScene?.id) throw new Error("Could not create the undo test scene");
  const sceneUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "scene switch"
  );
  const activateAck = await emitAck(gmSocket, "scene:activate", {
    campaignId: campaign.id,
    sceneId: undoScene.id,
  });
  await sceneUndoOffer;
  if (!activateAck?.ok) throw new Error("Could not activate the undo test scene");
  const sceneUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!sceneUndo?.ok) throw new Error("The GM could not undo the scene switch");
  const afterSceneUndo = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (afterSceneUndo.payload.activeSceneId !== scene.id) {
    throw new Error("Scene switch undo did not restore the previous scene");
  }
  log("GM undo restores the previous scene");

  const undoDrawing = await emitAck(gmSocket, "drawing:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    drawing: {
      points: [20, 20, 120, 120],
      color: "#ff0000",
      width: 4,
    },
  });
  if (!undoDrawing?.id) throw new Error("Could not create the undo test drawing");
  const drawingUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "clear drawings"
  );
  gmSocket.emit("drawing:clear", {
    campaignId: campaign.id,
    sceneId: scene.id,
    scope: "all",
  });
  await drawingUndoOffer;
  const drawingRestored = waitForEvent(
    gmSocket,
    "scene:drawings",
    (event) =>
      event.sceneId === scene.id && event.drawings.some((entry) => entry.id === undoDrawing.id)
  );
  const drawingUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  await drawingRestored;
  if (!drawingUndo?.ok) throw new Error("The GM could not undo the drawing clear");
  log("GM undo restores cleared drawings");

  const undoAreaLabel = `Undo Area ${Date.now()}`;
  const areaAdded = waitForEvent(
    gmSocket,
    "scene:templates",
    (event) =>
      event.sceneId === scene.id && event.templates.some((entry) => entry.label === undoAreaLabel)
  );
  gmSocket.emit("template:add", {
    campaignId: campaign.id,
    sceneId: scene.id,
    template: { kind: "burst", size: 20, x: 200, y: 200, label: undoAreaLabel },
  });
  const areaEvent = await areaAdded;
  const areaId = areaEvent.templates.find((entry) => entry.label === undoAreaLabel)?.id;
  if (!areaId) throw new Error("Could not create the undo test area");
  const areaUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "clear areas"
  );
  gmSocket.emit("template:clear", { campaignId: campaign.id, sceneId: scene.id });
  await areaUndoOffer;
  const areaRestored = waitForEvent(
    gmSocket,
    "scene:templates",
    (event) => event.sceneId === scene.id && event.templates.some((entry) => entry.id === areaId)
  );
  const areaUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  await areaRestored;
  if (!areaUndo?.ok) throw new Error("The GM could not undo the area clear");
  log("GM undo restores cleared areas");

  const beforeLevel = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  const levelUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "level grant"
  );
  const levelResult = await api(`/api/campaigns/${campaign.id}/level-up`, {
    method: "POST",
    cookie: gmCookie,
    body: { characterId: character.id },
  });
  await levelUndoOffer;
  if (levelResult.payload.leveled !== 1) throw new Error("The undo test level grant did not land");
  const levelUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!levelUndo?.ok) throw new Error("The GM could not undo the level grant");
  const afterLevel = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  if (
    afterLevel.payload.character.summary.level !== beforeLevel.payload.character.summary.level ||
    JSON.stringify(afterLevel.payload.character.data) !==
      JSON.stringify(beforeLevel.payload.character.data)
  ) {
    throw new Error("Level grant undo did not restore the character");
  }
  log("GM undo restores a level grant");

  const beforeAward = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  const awardUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "gold award"
  );
  await api(`/api/campaigns/${campaign.id}/awards`, {
    method: "POST",
    cookie: gmCookie,
    body: {
      target: "character",
      characterId: character.id,
      kind: "gold",
      currency: { gp: 1, sp: 0, cp: 0 },
    },
  });
  await awardUndoOffer;
  const awardUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!awardUndo?.ok) throw new Error("The GM could not undo the gold award");
  const afterAward = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  if (
    JSON.stringify(afterAward.payload.character.data.currency) !==
    JSON.stringify(beforeAward.payload.character.data.currency)
  ) {
    throw new Error("Gold award undo did not restore the purse");
  }
  log("GM undo restores a gold award");

  const beforeRest = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  const restUndoOffer = waitForEvent(
    gmSocket,
    "campaign:undo-available",
    (event) => event.label === "party long rest"
  );
  const restResult = await api(`/api/campaigns/${campaign.id}/long-rest`, {
    method: "POST",
    cookie: gmCookie,
  });
  await restUndoOffer;
  if (!restResult.payload.rested) throw new Error("The undo test long rest did not land");
  const restUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!restUndo?.ok) throw new Error("The GM could not undo the party long rest");
  const afterRest = await api(`/api/characters/${character.id}`, { cookie: gmCookie });
  if (
    JSON.stringify(afterRest.payload.character.data) !==
    JSON.stringify(beforeRest.payload.character.data)
  ) {
    throw new Error("Long rest undo did not restore the character");
  }
  log("GM undo restores a party long rest");

  const necroInitial = (
    await api("/api/characters", {
      method: "POST",
      cookie: playerCookie,
      body: { name: "Smoke Necromancer", campaignId: campaign.id },
    })
  ).payload.character;
  const necromancer = (
    await api(`/api/characters/${necroInitial.id}`, {
      method: "PUT",
      cookie: playerCookie,
      body: {
        expectedRevision: necroInitial.revision,
        data: {
          ...necroInitial.data,
          classId: "cls:x0vpqoK830wozKMH",
          keyAbility: "int",
          spells: {
            ...necroInitial.data.spells,
            focus: ["spell:zNN9212H2FGfM7VS", "spell:jFmWSIpJGGebim6y"],
          },
          play: { ...necroInitial.data.play, focusPoints: 0 },
          classChoices: {
            ...necroInitial.data.classChoices,
            "cf:lM2qUPIKrxDGp5HQ:necromancer-fatal-method": ["cf:vt0idZAV9EDD1UN1"],
            "cf:PGUiN4995rreH3aU:necromancer-grim-fascination": ["cf:qle7hjEReQK0nByC"],
          },
        },
      },
    })
  ).payload.character;
  if (!necroInitial || !necromancer) throw new Error("Could not create the smoke necromancer");
  const thrallTable = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const thrallScene =
    thrallTable.payload.scenes.find((entry) => entry.id === thrallTable.payload.activeSceneId) ??
    thrallTable.payload.scenes[0];
  if (!thrallScene) throw new Error("No active scene for the thrall smoke test");
  const necroToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: thrallScene.id,
    token: { name: "Smoke Necromancer", characterId: necromancer.id, x: 420, y: 320, size: 1 },
  });
  if (!necroToken) throw new Error("Could not place the necromancer's caster token");
  const thrallPlayerSocket = await connectSocket(playerCookie);
  await emitAck(thrallPlayerSocket, "campaign:join", { campaignId: campaign.id });
  const refocusPath = `/api/characters/${necromancer.id}/refocus`;
  await emitAck(gmSocket, "initiative:end", { campaignId: campaign.id });
  const withoutThrall = await fetch(`${base}${refocusPath}`, {
    method: "POST",
    headers: { Cookie: playerCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ destroyThrall: true }),
  });
  const withoutThrallBody = await withoutThrall.json();
  if (withoutThrall.status !== 400 || !withoutThrallBody.error?.includes("living thralls")) {
    throw new Error(
      `Expected Grave Spells to require a living thrall: ${JSON.stringify(withoutThrallBody)}`
    );
  }
  const notNecromancerThralls = await emitAck(thrallPlayerSocket, "thrall:create", {
    campaignId: campaign.id,
    characterId: character.id,
    count: 2,
  });
  if (notNecromancerThralls?.ok) {
    throw new Error("A non-necromancer was allowed to create thralls");
  }
  const foreignThralls = await emitAck(thrallPlayerSocket, "thrall:create", {
    campaignId: campaign.id,
    characterId: foreignCompanionOwner.id,
    count: 1,
  });
  if (foreignThralls?.ok) {
    throw new Error("A player created thralls for another player's character");
  }
  const thrallResult = await emitAck(thrallPlayerSocket, "thrall:create", {
    campaignId: campaign.id,
    characterId: necromancer.id,
    count: 3,
    size: "small",
  });
  if (!thrallResult?.ok || thrallResult.tokens?.length !== 3) {
    throw new Error(`Creating thralls failed: ${JSON.stringify(thrallResult)}`);
  }
  for (const token of thrallResult.tokens) {
    if (
      token.name !== "Thrall" ||
      token.hpCurrent !== 1 ||
      token.hpMax !== 1 ||
      token.ownerId !== player.id ||
      token.thrall?.ownerCharacterId !== necromancer.id ||
      token.thrall?.damageDice !== 1 ||
      token.thrall?.damageFormula !== "1d6" ||
      token.thrall?.maxPerCast !== 3 ||
      token.thrall?.speed !== 15 ||
      token.thrall?.grimFascination !== "spirit" ||
      !token.thrall?.damageTypes.includes("spirit") ||
      Math.hypot(token.x - necroToken.x, token.y - necroToken.y) > thrallScene.gridSize * 6 + 1
    ) {
      throw new Error(`Unexpected thrall token payload: ${JSON.stringify(token)}`);
    }
  }
  const thrallPositions = new Set(thrallResult.tokens.map((token) => `${token.x},${token.y}`));
  if (thrallPositions.size !== 3) {
    throw new Error("Thralls were created on duplicate squares");
  }
  const playerThrallTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const visibleThralls = playerThrallTable.payload.tokens.filter(
    (token) => token.thrall?.ownerCharacterId === necromancer.id
  );
  if (
    visibleThralls.length !== 3 ||
    visibleThralls.some((token) => token.hpCurrent !== 1 || token.hpMax !== 1)
  ) {
    throw new Error("Player table snapshot did not preserve thrall token sheets");
  }
  log("necromancer Create Thrall placement, ownership, stats, and player visibility verified");
  const createdThrallIds = new Set(thrallResult.tokens.map((token) => token.id));
  const consumed = waitForEvent(thrallPlayerSocket, "token:deleted", ({ tokenId }) =>
    createdThrallIds.has(tokenId)
  );
  const graveRefocus = await api(refocusPath, {
    method: "POST",
    cookie: playerCookie,
    body: { destroyThrall: true },
  });
  const { tokenId: consumedId } = await consumed;
  if (graveRefocus.payload.focusBefore !== 0 || graveRefocus.payload.restored !== 2) {
    throw new Error("Consuming a thrall did not restore two Focus Points");
  }
  const expiredIds = [...createdThrallIds].filter((id) => id !== consumedId);
  const afterRefocus = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  const remainingThralls = afterRefocus.payload.tokens.filter((token) =>
    createdThrallIds.has(token.id)
  );
  if (
    remainingThralls.length !== expiredIds.length ||
    remainingThralls.some((token) => token.id === consumedId)
  ) {
    throw new Error("Grave Spells did not remove exactly one thrall");
  }
  const expired = expiredIds.map((id) =>
    waitForEvent(thrallPlayerSocket, "token:deleted", ({ tokenId }) => tokenId === id)
  );
  const smokeDb = new DatabaseSync(databasePath);
  try {
    smokeDb.exec("PRAGMA busy_timeout = 5000");
    for (const id of expiredIds) {
      smokeDb
        .prepare("UPDATE tokens SET thrall = json_set(thrall, '$.expiresAt', ?) WHERE id = ?")
        .run(Date.now() - 1, id);
    }
  } finally {
    smokeDb.close();
  }
  await Promise.all(expired);
  const afterThralls = await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie });
  if (afterThralls.payload.tokens.some((token) => createdThrallIds.has(token.id))) {
    throw new Error("Consumed or expired thralls remained in the table snapshot");
  }
  log(
    "Grave Spells consumes one living thrall and expired thralls disappear for connected players"
  );
  thrallPlayerSocket.close();

  // Companion and summon tokens: a player's own Large summon lands at its real
  // size with statblock stats they can see, and table damage survives the next
  // sheet save instead of being reset from the stale roster.
  const companionPlayerSocket = await connectSocket(playerCookie);
  await emitAck(companionPlayerSocket, "campaign:join", { campaignId: campaign.id });
  const rangerInitial = (
    await api("/api/characters", {
      method: "POST",
      cookie: playerCookie,
      body: { name: "Smoke Summoner", campaignId: campaign.id },
    })
  ).payload.character;
  const blackBearId = "mon:xxP5FJotshmUQNtY";
  const ranger = (
    await api(`/api/characters/${rangerInitial.id}`, {
      method: "PUT",
      cookie: playerCookie,
      body: {
        expectedRevision: rangerInitial.revision,
        data: {
          ...rangerInitial.data,
          companions: [
            {
              id: "comp_smoke_bear",
              name: "Summoned Bear",
              kind: "summon",
              level: 2,
              hpCurrent: null,
              hpMax: null,
              ac: null,
              monsterId: blackBearId,
              commands: "",
              notes: "",
            },
          ],
        },
      },
    })
  ).payload.character;
  const bearToken = await emitAck(companionPlayerSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: thrallScene.id,
    token: { companionId: "comp_smoke_bear", x: 600, y: 320 },
  });
  if (
    !bearToken ||
    bearToken.size !== 2 ||
    bearToken.hpMax !== 32 ||
    bearToken.hpCurrent !== 32 ||
    bearToken.ac !== 18 ||
    bearToken.monsterId !== blackBearId
  ) {
    throw new Error(`Companion token did not use its statblock: ${JSON.stringify(bearToken)}`);
  }
  const playerBearTable = await api(`/api/campaigns/${campaign.id}/table`, {
    cookie: playerCookie,
  });
  const playerBear = playerBearTable.payload.tokens.find((token) => token.id === bearToken.id);
  if (playerBear?.hpCurrent !== 32 || playerBear.hpMax !== 32 || playerBear.ac !== 18) {
    throw new Error("Players could not see their own companion token's HP and AC");
  }
  const bearDamage = await emitAck(companionPlayerSocket, "token:damage", {
    campaignId: campaign.id,
    tokenId: bearToken.id,
    amount: 10,
    damageType: "slashing",
  });
  if (bearDamage?.applied !== 10) {
    throw new Error(`Companion damage was not applied: ${JSON.stringify(bearDamage)}`);
  }
  const rangerAfterDamage = (await api(`/api/characters/${ranger.id}`, { cookie: playerCookie }))
    .payload.character;
  if (rangerAfterDamage.data.companions[0]?.hpCurrent !== 22) {
    throw new Error("Companion token damage was not written back to the owner's roster");
  }
  await api(`/api/characters/${ranger.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: {
      expectedRevision: rangerAfterDamage.revision,
      data: {
        ...rangerAfterDamage.data,
        details: { ...rangerAfterDamage.data.details, notes: "x" },
      },
    },
  });
  const bearAfterSave = (
    await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie })
  ).payload.tokens.find((token) => token.id === bearToken.id);
  if (bearAfterSave?.hpCurrent !== 22) {
    throw new Error(
      `An unrelated sheet save reset companion token HP to ${bearAfterSave?.hpCurrent}`
    );
  }
  // A roll-card effect that hits the owner and the companion together must
  // keep both, and a single undo must restore the roster and the token.
  const summonerToken = await emitAck(gmSocket, "token:create", {
    campaignId: campaign.id,
    sceneId: thrallScene.id,
    token: { name: "Smoke Summoner", characterId: ranger.id, x: 700, y: 320, size: 1 },
  });
  const blastRoll = await emitAck(gmSocket, "dice:roll", {
    campaignId: campaign.id,
    formula: "1d4",
    label: "Smoke companion blast",
    rollKind: "damage",
    targetTokenIds: [bearToken.id, summonerToken.id],
  });
  const summonerBefore = (await api(`/api/characters/${ranger.id}`, { cookie: gmCookie })).payload
    .character;
  const blast = await emitAck(gmSocket, "roll:apply", {
    campaignId: campaign.id,
    messageId: blastRoll.id,
    tokenIds: [bearToken.id, summonerToken.id],
    effect: { kind: "damage", amount: 1 },
  });
  if (!blast?.ok || !blast.undoLabel) {
    throw new Error(`Roll-card damage on a companion failed: ${JSON.stringify(blast)}`);
  }
  const summonerAfterBlast = (await api(`/api/characters/${ranger.id}`, { cookie: gmCookie }))
    .payload.character;
  const bearAfterBlast = (
    await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie })
  ).payload.tokens.find((token) => token.id === bearToken.id);
  if (
    summonerAfterBlast.data.companions[0]?.hpCurrent !== 21 ||
    bearAfterBlast?.hpCurrent !== 21 ||
    summonerAfterBlast.data.play.hp === summonerBefore.data.play.hp
  ) {
    throw new Error("Roll-card damage on owner and companion lost one of the HP changes");
  }
  const blastUndo = await emitAck(gmSocket, "campaign:undo", { campaignId: campaign.id });
  if (!blastUndo?.ok) {
    throw new Error(`Could not undo roll-card damage on a companion: ${JSON.stringify(blastUndo)}`);
  }
  const summonerAfterUndo = (await api(`/api/characters/${ranger.id}`, { cookie: gmCookie }))
    .payload.character;
  const bearAfterUndo = (
    await api(`/api/campaigns/${campaign.id}/table`, { cookie: gmCookie })
  ).payload.tokens.find((token) => token.id === bearToken.id);
  if (
    summonerAfterUndo.data.companions[0]?.hpCurrent !== 22 ||
    bearAfterUndo?.hpCurrent !== 22 ||
    summonerAfterUndo.data.play.hp !== summonerBefore.data.play.hp
  ) {
    throw new Error("Undo did not restore both the companion roster and its token");
  }
  const summonSpellId = "spell:4YnON9JHYqtLzccu";
  const summonCastId = "summon:smoke-animal";
  const summonSheet = (
    await api(`/api/characters/${ranger.id}`, {
      method: "PUT",
      cookie: playerCookie,
      body: {
        expectedRevision: summonerAfterUndo.revision,
        data: {
          ...summonerAfterUndo.data,
          play: {
            ...summonerAfterUndo.data.play,
            sustainedSpells: [
              { id: summonCastId, spellId: summonSpellId, name: "Summon Animal", rank: 1 },
            ],
          },
          spells: {
            ...summonerAfterUndo.data.spells,
            castLog: [{ spellId: summonSpellId, resource: "slot", rank: 1, castRank: 1 }],
          },
        },
      },
    })
  ).payload.character;
  const summonRequest = {
    campaignId: campaign.id,
    characterId: ranger.id,
    spellId: summonSpellId,
    castId: summonCastId,
    rank: 1,
    monsterId: blackBearId,
  };
  const overRank = await emitAck(companionPlayerSocket, "summon:create", summonRequest);
  if (overRank?.ok || !overRank?.error?.includes("traits or rank")) {
    throw new Error(
      `Summon Animal accepted a creature above its level cap: ${JSON.stringify(overRank)}`
    );
  }
  const eagleRequest = { ...summonRequest, monsterId: "mon:WBPEvEqIGvxeQKlp" };
  const placed = await emitAck(companionPlayerSocket, "summon:create", eagleRequest);
  if (!placed?.ok)
    throw new Error(`Summon Animal failed to place an eagle: ${JSON.stringify(placed)}`);
  const retry = await emitAck(companionPlayerSocket, "summon:create", eagleRequest);
  const summonedTokens = (
    await api(`/api/campaigns/${campaign.id}/table`, { cookie: playerCookie })
  ).payload.tokens.filter((token) => token.summoned);
  const eagle = summonedTokens[0];
  if (
    !retry?.ok ||
    summonedTokens.length !== 1 ||
    eagle.name !== "Eagle" ||
    eagle.ownerId !== player.id ||
    !eagle.hpMax ||
    !eagle.ac ||
    Math.hypot(eagle.x - summonerToken.x, eagle.y - summonerToken.y) > thrallScene.gridSize * 6
  ) {
    throw new Error(`Unexpected spell summon snapshot: ${JSON.stringify(summonedTokens)}`);
  }
  const summonRemoved = waitForEvent(
    companionPlayerSocket,
    "token:deleted",
    ({ tokenId }) => tokenId === eagle.id
  );
  await api(`/api/characters/${ranger.id}`, {
    method: "PUT",
    cookie: playerCookie,
    body: {
      expectedRevision: summonSheet.revision,
      data: { ...summonSheet.data, play: { ...summonSheet.data.play, sustainedSpells: [] } },
    },
  });
  await summonRemoved;
  log("spell summons enforce rank, place an owned creature once, and disappear when sustain ends");
  companionPlayerSocket.close();
  log("companion summons use statblock size and stats, stay visible, and keep table damage");

  // Movement, speed limits, and wall/prop collision are table judgement calls now.

  gmSocket.close();
  playerSocket.close();

  const transfer = await api(`/api/campaigns/${campaign.id}/transfer`, {
    method: "POST",
    cookie: gmCookie,
    body: { userId: player.id },
  });
  if (transfer.payload.campaign.gmId !== player.id) {
    throw new Error("GM transfer did not change the campaign owner");
  }
  const playerCampaignExport = await fetch(`${base}/api/campaigns/${campaign.id}/export`, {
    headers: { cookie: playerCookie },
  });
  const formerGmCampaignExport = await fetch(`${base}/api/campaigns/${campaign.id}/export`, {
    headers: { cookie: gmCookie },
  });
  if (playerCampaignExport.status !== 200 || formerGmCampaignExport.status !== 403) {
    throw new Error("GM permissions did not change immediately after transfer");
  }
  const transferBack = await api(`/api/campaigns/${campaign.id}/transfer`, {
    method: "POST",
    cookie: playerCookie,
    body: { userId: gm.id },
  });
  if (transferBack.payload.campaign.gmId !== gm.id) {
    throw new Error("The new GM could not transfer the campaign back");
  }
  log("campaign ownership transfers between members");

  const unconfirmedDelete = await fetch(`${base}/api/campaigns/${campaign.id}`, {
    method: "DELETE",
    headers: { cookie: gmCookie },
  });
  if (unconfirmedDelete.status !== 400) {
    throw new Error("Campaign deletion did not require the campaign name");
  }
  await api(`/api/campaigns/${importedCampaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: importedCampaign.name },
  });
  await api(`/api/campaigns/${campaign.id}`, {
    method: "DELETE",
    cookie: gmCookie,
    body: { confirmName: campaign.name },
  });
  log("GM deleted the temporary campaigns");

  console.log(`\nSmoke test passed for users ${gm.username} and ${player.username}.`);
  exitCode = 0;
}

try {
  await main();
} catch (error) {
  console.error("\nSmoke test failed.");
  if (serverOutput.trim()) console.error(serverOutput.slice(-16000));
  console.error(error);
  exitCode = 1;
} finally {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => child.once("exit", resolve)), delay(1500)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  try {
    fs.rmSync(tempDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  } catch (error) {
    console.warn(
      `Could not remove temporary smoke directory ${tempDir}:`,
      error instanceof Error ? error.message : error
    );
  }
  process.exit(exitCode);
}

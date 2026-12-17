# Deployment and hardening

Runehall is designed to run on one trusted machine first. This is the shortest supported production path.

## Fresh internet-facing server (recommended)

This is the handoff path for a friend hosting the game on a small Linux server.

```bash
# 1. Clone the public repository
git clone https://github.com/jaymoh2010-max/runehall.git
cd runehall

# 2. Configure the host
cp .env.example .env
# Edit .env before continuing:
#   BOOTSTRAP_TOKEN=<long random one-time setup token>
#   COOKIE_SECURE=0             (temporarily, for localhost/SSH-tunnel setup)
#   REGISTRATION_MODE=invite    (or closed after all accounts exist)
#   TRUSTED_ORIGINS=https://your-domain.example
# Keep RUNEHALL_BIND=127.0.0.1 and RUNEHALL_PORT=3001 unless you know why not to change them.

# 3. Prepare persistent bind mounts (Linux)
mkdir -p data/uploads backups
sudo chown -R 1000:1000 data backups

# 4. Build and start bound to loopback only
docker compose up -d --build
curl http://127.0.0.1:3001/api/health

# 5. Create the first administrator from the server (or an SSH tunnel) BEFORE exposing the proxy
#    Open http://127.0.0.1:3001/register on the server/SSH tunnel and enter BOOTSTRAP_TOKEN.
# 6. Switch to secure cookies, remove BOOTSTRAP_TOKEN, and recreate before exposing:
#    COOKIE_SECURE=1
#    BOOTSTRAP_TOKEN=            (remove or comment out)
docker compose up -d
```

The first account becomes the instance administrator. Create it **before** exposing the site through
the proxy. Production refuses the first account unless `BOOTSTRAP_TOKEN` is set, and the registration
form requires that token. After the administrator exists, use **Admin → Hall controls** to create
single-use registration invite codes for your friends. Do not expose port 3001 directly; bind it to loopback and close it at the firewall
or cloud security group. See the reverse-proxy examples below.

After the first session, take a backup and verify the restore drill:

```bash
docker compose exec runehall npm run backup -- --keep 14
docker compose exec runehall npm run restore-drill
```

The repository ships the compendium data and the open-licensed music library. The only state that must be
backed up is `./data` (SQLite, uploads) and, if you want off-machine copies, `./backups`.

For the table-facing handoff — campaign creation, player onboarding, and the session-1 checklist —
see [FIRST-CAMPAIGN.md](FIRST-CAMPAIGN.md).

## Public production gate (runehallvtt.com)

Public production is <https://runehallvtt.com>, hosted on an Oracle Cloud
Infrastructure Always Free compute instance in `us-ashburn-1` (Ashburn) behind
Caddy with Let's Encrypt HTTPS. The app runs on loopback port 3001. The legacy
home instance `runehall.cavillis.com` is untouched and is not part of the public
deploy path. Treat `dev` as the integration branch and `master` as the promotion
branch:

1. Work lands on `dev` (or a short-lived branch merged into `dev`).
2. `npm run check`, `npm run smoke`, `npm run e2e`, `npm run restore-drill`, and
   relevant simulations pass on the candidate.
3. Promotion to `master` is explicitly approved. Merge on GitHub and use the
   GitLab protected-branch merge-request flow; both `master` branches carry the
   same promoted tree (merge SHAs can differ because the histories diverge).
4. Deploy the reviewed `master` commit on the Oracle host between sessions, then
   check health, login, uploads, and a table round-trip. See
   [HOME-SERVER.md](HOME-SERVER.md) for the current Oracle topology, manual
   pull/build deploy, rollback, backups, and off-machine sync.

The tagged-release scripts (`npm run deploy -- --tag ...`), staging Compose
stack, and `npm run staging:restore` were built for the earlier home-server
target. They remain available as optional tools on a separate admin host, but
the public Oracle instance is currently updated with the manual pull/build flow
in [HOME-SERVER.md](HOME-SERVER.md); no tagged release has been deployed to
public production.

The GitHub workflow (`.github/workflows/ci.yml`) runs on GitHub `master`/`main` and pull
requests. The GitLab pipeline in `.gitlab-ci.yml` runs the same
check/smoke/restore-drill/E2E gates on `dev` and `master`. Keep both aligned when changing
the release process.

### Pre-deploy gate

From a clean `master` checkout, install the browser once and run the repository gate:

```bash
npm ci
npx playwright install --with-deps chromium
npm run release:gate
```

It refuses a non-`master` branch or a dirty tree, then runs `check`, `verify:data`, `smoke`,
`restore-drill`, and the browser E2E suite. Use `--skip-e2e` only when the same
candidate already passed E2E in CI. The script does not deploy anything.

### Pre-deploy

```bash
# On the host, before switching the running build:
docker compose exec -T runehall npm run backup -- --keep 14
docker compose exec -T runehall npm run restore-drill
git fetch --all --tags
git log --oneline -1
```

Confirm the candidate is the reviewed `master` commit, not a local change. Check free disk space for
the database, uploads, backups, and migration snapshot.

### Scripted tagged deploy (optional home-server tooling)

The public Oracle host is currently updated with the manual pull/build steps in
[HOME-SERVER.md](HOME-SERVER.md). The tagged-release script below remains for
the earlier home-server/staging flow on a host with a clean `master` checkout
and Node/npm. It deploys `master` only through an immutable release tag; the tag
must already be an ancestor of `master`, and `deploy.mjs` refuses a tag that
exists only on `dev`.

```bash
git checkout master
git pull --ff-only
# The tag was created on the reviewed master commit during the release step.
npm run deploy -- --tag <release-tag> --yes
```

The deploy script takes a pre-deploy backup, records the previously deployed
tag, tags the previous image, checks out the immutable tag, rebuilds, and
checks health. With `HEALTH_DETAIL_TOKEN` configured it calls
`/api/admin/health` and requires `ok`, `degraded: false`, and writable uploads;
without the token it falls back to the public `/api/health` liveness check. It
writes the deployed tag to `.deployed-release` for the next rollback. For local
development only, `docker compose up -d --build` on a working branch is fine;
never use it for production.

### Rollback (scripted tagged flow)

For the current Oracle manual deploy, use the previous-image rollback steps in
[HOME-SERVER.md](HOME-SERVER.md). For the scripted tag flow:

- The deploy script tags the previously running image as `runehall:previous`.
  To roll back the image, check out the previous release recorded in
  `.deployed-release-previous`, then run `docker tag runehall:previous runehall:local`
  and `docker compose up -d --no-build` (not `--build`, which would rebuild the
  failed release).
- Keep the pre-migration snapshot until the new build is verified. If migrations ran, restore that
  snapshot instead of rolling back code only.
- If the app fails to boot, stop it and follow the pre-migration database-only
  restore procedure in `docs/BACKUP.md`. Do not run the full-archive restore
  command against a database-only snapshot, and do not restore while the app is
  running.

### After deploy

- Take a fresh backup.
- Check the audit log for failed sign-ins or unexpected moderation actions.
- Confirm the backup schedule and off-machine shipping are still running.
- Record the deployed commit and verification result in the release notes or session log.

### Health and instance lock

`GET /api/health` is the public unauthenticated liveness endpoint and returns
only `{ ok, name, time }`; it does not run filesystem probes or expose
operational detail. `GET /api/admin/health` requires an administrator session
(or `x-health-token` matching `HEALTH_DETAIL_TOKEN`) and returns
database/compendium readiness plus:

- schema version;
- upload-directory writability;
- free/total disk on the data volume;
- SQLite WAL size;
- connected socket count;
- process id and uptime;
- last local backup time and age;
- a `degraded` flag for upload or low-disk warnings.

With `HEALTH_DETAIL_TOKEN` configured, the deploy and staging scripts require
the detailed endpoint to report `ok`, `degraded: false`, and writable uploads
before reporting success; without it they verify public liveness.

The lock file `data/runehall.lock` prevents a second server process from opening
the same data directory; with a custom `DATABASE_PATH` it lives beside that
database, so different `DATA_DIR` values cannot bypass it. It is refreshed by a
heartbeat. Startup replaces a same-host lock whose PID is dead, but treats a fresh
lock from another container
hostname as live until its heartbeat is more than 30 seconds old. `npm run
restore` checks the same lock before touching data, so a restore container cannot
ignore the production container's lock through PID-namespace differences. Set
`INSTANCE_LOCK=off` only for disposable test or development databases that
intentionally run in parallel.

An upgrade that crosses migration 58 (retired session/loot/shop/travel tables)
refuses to run without a verified pre-migration snapshot. Keep that snapshot
until the upgrade is verified.

### Existing-campaign compatibility gate

Runehall hosts ongoing campaigns. A release is not promotable unless it preserves every existing campaign, character, scene, token, chat entry, journal handout, and upload.

Before promotion:

1. **No destructive schema change.** Migrations in a release must be additive and nullable. Never drop, rename, or rewrite a column or table that existing campaign data uses. Use expand/contract: ship the new shape, backfill, verify, then remove the old shape in a later release.
2. **Restore a production copy.** Restore the newest production backup into an isolated directory on the host — never the live data directory. Run the candidate build against that copy.
3. **Exercise real data.** Sign in, open at least two existing campaigns, activate a scene with an uploaded map, open a player character sheet, send a chat message, open a journal handout, and confirm token art loads.
4. **Check migrations.** Confirm the pre-migration snapshot was created and passed `PRAGMA integrity_check`, and that the schema version is the expected one.
5. **Keep the rollback path.** Retain the previous image/commit and the pre-migration snapshot until the post-deploy checks pass.

Deploy between sessions, not during active play. Announce the window, take a backup, deploy, and verify before players return.

After deploy, repeat step 3 against production. If an existing campaign fails to load, roll back immediately instead of editing live rows.

## Option 1 — local production process

```bash
npm ci
npm run build
# First run only: set BOOTSTRAP_TOKEN in .env before creating the administrator.
NODE_ENV=production COOKIE_SECURE=0 npm start
```

Open `http://localhost:3001`. Production refuses the first account until
`BOOTSTRAP_TOKEN` is set. This serves the built client and the API from the same
Fastify process.

## Option 2 — Docker Compose

```bash
docker compose up -d --build
```

Open `http://localhost:3001`. The compose file uses `./data` for the SQLite database, compendium, and uploads, and `./backups` for backup archives. Compose defaults to secure cookies; for plain-HTTP localhost testing, run `COOKIE_SECURE=0 docker compose up -d --build`. On Linux, make sure those directories are writable by the container user (UID 1000):

```bash
mkdir -p data/uploads backups
sudo chown -R 1000:1000 data backups
```

The production image is built and health-checked in CI. It uses Node 26 Alpine, runs as the non-root `node` user, writes only to `/app/data`, `/app/backups`, and an optional `/app/shipped` mount, and serves the compiled client and API from one process.

Useful commands:

```bash
docker compose logs -f runehall
docker compose exec runehall npm run backup
docker compose exec runehall npm run cleanup-assets
docker compose down
```

To use a different host port, set `RUNEHALL_PORT=8080` before `docker compose up`.
`deploy.mjs` uses that variable for its production health check; set
`DEPLOY_HEALTH_URL` to override it entirely.

### Trusted LAN only (no proxy)

For a home LAN where everyone is on the same trusted network, set these in `.env` and restart:

```ini
RUNEHALL_BIND=0.0.0.0
COOKIE_SECURE=0
TRUST_PROXY_HOPS=0
```

Allow port 3001 only on the LAN interface in the host firewall. Do not use this configuration on a
public server.

## HTTPS reverse proxy

Do not expose port 3001 directly to the internet. Put Caddy or Nginx in front and proxy both HTTP and WebSocket traffic.

### Caddy

```caddyfile
runehall.example.com {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3001
}
```

If Caddy runs in Compose on the same network, proxy to `runehall:3001` instead.

### Nginx

```nginx
server {
  listen 443 ssl http2;
  server_name runehall.example.com;

  ssl_certificate     /etc/letsencrypt/live/runehall.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/runehall.example.com/privkey.pem;

  # Image uploads cap at 15 MB and audio at 25 MB. Campaign imports accept up to
  # 128 MB of JSON; 50 MB of embedded assets expands to about 67 MB in base64.
  # Leave headroom above CAMPAIGN_IMPORT_MAX_MB.
  client_max_body_size 140m;

  location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    # Overwrite the client-supplied header so clients cannot spoof their IP.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
  }
}
```

Runehall already enables `trustProxy`, so keep `Host`, `X-Forwarded-For`, and `X-Forwarded-Proto` intact.

## Required production settings

| Variable | Recommended | Why |
| --- | --- | --- |
| `NODE_ENV` | `production` | Disables pretty logging and enables production defaults. |
| `HOST` | `127.0.0.1` native; `0.0.0.0` inside Docker | Binds the API. Keep the host publish on loopback unless a proxy is in front. |
| `COOKIE_SECURE` | `1` behind HTTPS | Prevents session cookies from being sent over plain HTTP. |
| `ENABLE_CSP` | `1` | Enables the Content Security Policy. It is on by default in production. |
| `REGISTRATION_MODE` | `invite` or `closed` on the internet | Controls who can create an account. Runtime changes in Hall controls override it. |
| `TRUSTED_ORIGINS` | Your public origin | Extra allowed origins for state-changing requests when using a split frontend. |
| `TRUST_PROXY_HOPS` | `1` for one Caddy/Nginx | How many proxy hops may set the client IP. Use `0` when exposing directly. |
| `TRUST_PROXY_ADDRESSES` | Optional comma-separated proxy IPs/CIDRs | Loopback and private proxy addresses are trusted automatically; add public proxy addresses here when needed. |
| `AUTH_RATE_LIMIT_MAX` | `30` | Login/register attempts per IP per window. |
| `UPLOAD_RATE_LIMIT_MAX` | `60` | Uploads per IP per window. |
| `UPLOAD_CAMPAIGN_QUOTA_MB` | `1024` | Total uploaded bytes per campaign; `0` disables the cap. |
| `UPLOAD_USER_QUOTA_MB` | `512` | Total uploaded bytes per account; `0` disables the cap. |
| `UPLOAD_MIN_FREE_MB` | `512` | Refuse uploads when the data volume has less free space than this. |
| `IMPORT_RATE_LIMIT_MAX` | `5` | Campaign imports per IP per window. |
| `IMPORT_RATE_LIMIT_WINDOW_MS` | `600000` | Campaign import rate-limit window in milliseconds. |
| `CAMPAIGN_IMPORT_MAX_MB` | `128` | JSON body cap for a campaign import; keep it large enough for the 50 MB embedded-asset budget, and set the reverse proxy's `client_max_body_size` above it (the Nginx example uses `140m`). |
| `INSTANCE_LOCK` | `on` | Refuses a second process on the same data directory. Set `off` only for disposable test databases run in parallel. |

Campaign imports are rate limited and bounded. A large archive is imported in one synchronous transaction, so the table can pause briefly; import during downtime rather than mid-session. The importer validates row counts and embedded-asset sizes before opening the transaction.

Security headers are always sent: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and cross-origin isolation headers. Production also sends CSP; `COOKIE_SECURE=1` adds HSTS. Uploaded campaign files under `/uploads/` require a signed-in session and, when the file belongs to a campaign, that campaign's membership.

State-changing API requests from a foreign `Origin` are rejected in production. Same-origin requests and requests without an `Origin` header (CLI, health checks) are allowed.

## Data and backups

The Docker volume layout is:

```text
data/
  compendium/        local PF2e rules data
  runehall.db        SQLite database
  uploads/           maps, portraits, token art
backups/             backup archives created by npm run backup
  pre-migration/     automatic snapshots taken before schema upgrades
```

Back up before updates and before the first asset cleanup:

```bash
docker compose exec runehall npm run backup
docker compose exec runehall npm run cleanup-assets
# then, when the report looks right:
docker compose exec runehall npm run cleanup-assets -- --delete
```

To update a local, non-production checkout:

```bash
docker compose exec runehall npm run backup
docker compose build --pull
docker compose up -d
curl http://127.0.0.1:3001/api/health
```

Public production uses the manual reviewed-`master` pull/build/health flow in
[HOME-SERVER.md](HOME-SERVER.md); do not deploy an unreviewed `dev` branch or
local changes. The tagged `npm run deploy -- --tag <release-tag> --yes` path is
optional tooling for the earlier home-server/staging target, not the public
Oracle deploy; see [HOME-SERVER.md](HOME-SERVER.md) for the current rollback
steps.

Pending schema migrations also take a database-only snapshot in
`backups/pre-migration/` before they run. If an upgrade fails, the snapshot is
restored and the server exits with the migration error. See `docs/BACKUP.md`
for retention and manual rollback steps.

## Registration, admin recovery, and audit

The first account created on a fresh install becomes the instance administrator. In production, set `BOOTSTRAP_TOKEN` and enter it on the registration form. That account sees **Admin → Hall controls** in the top navigation.

Registration modes:

| Mode | Behavior |
| --- | --- |
| `open` | Anyone who reaches the hall can create an account. Good for a trusted LAN. |
| `invite` | New accounts need a single-use invite code created in **Hall controls**. |
| `closed` | No new accounts. Existing accounts still sign in. |

Set the default with `REGISTRATION_MODE` in the environment. A value saved in **Hall controls** overrides the environment on later boots. The first user is always allowed, even when the mode is `invite` or `closed`.

If an administrator loses access, run the local recovery command on the host:

```bash
# Inside Docker
docker compose exec runehall npm run reset-password -- --username alice
# Native install
npm run reset-password -- --username alice
```

The command prints a temporary password once, signs out every session for that account, closes its live sockets within 30 seconds, and writes an audit entry. Add `--password "<value>"` to supply your own, `--admin` to grant administrator, or `--list` to list accounts.

Signed-in users can change their own password from **Account & security**. Other sessions are signed out.

The audit log records sign-ins, failed sign-ins, password changes, campaign creation/deletion, member removal, party level-ups, invite creation, and registration-mode changes. It is stored in SQLite and shown in **Hall controls**. Admins can filter it and export the current view as CSV.

Retention is configurable in **Hall controls** from 0 (keep forever) to 3650 days. The value is stored in `app_settings` and can be seeded with `AUDIT_RETENTION_DAYS`. Expired entries are pruned when retention is saved and at server startup. To preview or prune manually while the server is stopped:

```bash
npm run audit-prune
npm run audit-prune -- --days 180
npm run audit-prune -- --days 180 --delete
```

The command is a dry run unless `--delete` is present. Audit entries are not forwarded to an external log service.

Before exposing the hall to the internet, set `REGISTRATION_MODE=invite` or `closed`, or keep the reverse proxy behind a VPN/access list.

## Scheduled backups

`npm run backup` is safe while the server is running. Add `--keep N` to retain the newest N archives:

```bash
npm run backup -- --keep 14
```

Linux cron example (daily at 03:15, archives in `/srv/runehall/backups`):

```cron
15 3 * * * cd /srv/runehall && BACKUP_DIR=/srv/runehall/backups npm run backup -- --keep 14 >> /var/log/runehall-backup.log 2>&1
```

systemd timer:

```ini
# /etc/systemd/system/runehall-backup.service
[Unit]
Description=Runehall backup

[Service]
Type=oneshot
WorkingDirectory=/srv/runehall
Environment=BACKUP_DIR=/srv/runehall/backups
ExecStart=/usr/bin/npm run backup -- --keep 14
```

```ini
# /etc/systemd/system/runehall-backup.timer
[Unit]
Description=Daily Runehall backup

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true

[Install]
WantedBy=timers.target
```

Windows Task Scheduler: create a daily task with the program `npm.cmd`, arguments `run backup -- --keep 14`, and start-in set to the project folder.

For the public Oracle host, the same retention policy runs daily at 03:15 UTC
inside the checkout at `/home/ubuntu/runehall`:

```cron
15 3 * * * cd /home/ubuntu/runehall && /usr/bin/docker compose exec -T runehall npm run backup -- --keep 14 >> /home/ubuntu/runehall-backup.log 2>&1
```

A second daily job at 03:30 UTC runs `/home/ubuntu/runehall-offsite-sync.sh`,
which checks for a valid local backup manifest and copies archives with
`rclone copy` (not `sync`) to the private OCI Object Storage bucket
`runehall-backups` using instance-principal auth (`oracle-runehall` rclone
remote, dynamic group `runehall-backup-dg`, policy `runehall-backup-policy`).
Copying keeps earlier off-machine archives when local retention prunes them;
prune off-machine history separately only after verifying the newest copy.
See [HOME-SERVER.md](HOME-SERVER.md) for the off-machine setup and
verification.

For Docker on a home server, run the same command from the host schedule:

```bash
docker compose exec -T runehall npm run backup -- --keep 14
BACKUP_DIR=./backups npm run ship-backup -- --to /mnt/nas/runehall --keep 14
```

`ship-backup` verifies the archive checksums, copies it, verifies the destination, and prunes old off-machine generations. For cloud APIs without a mounted filesystem, use rclone/restic or your normal sync tool after the local backup. A backup that only exists on the same disk is not a backup.

### Restore drill

Run the automated drill after setup and before trusting a release:

```bash
npm run restore-drill
```

It creates real campaign and upload data in a temporary directory, takes a live backup, ships it, rejects a corrupted copy, restores into a fresh directory, and boots the restored server to compare the data. The CI workflow runs it on a fresh runner, so it also serves as the clean-machine check.

For the regular restore drill, run `docker compose exec -T runehall npm run
restore-drill` or `npm run restore-drill` from the admin checkout/CI. The drill
uses temporary isolated directories and verifies a backup, corrupted-archive
refusal, live-lock refusal, and restored-server startup without touching live
production data.

The optional staging Compose stack (`docker-compose.staging.yml` plus
`npm run staging:restore`) can restore a production backup into isolated
`./data-staging` directories to exercise a candidate build against real data;
never point staging or a drill at `./data`.

The commands below are for **disaster recovery**, not a routine drill: they
replace live data with a chosen backup. Stop production, verify the chosen
archive first, and keep the safety copy created by `restore` until the host is
healthy again.

Docker disaster recovery:

```bash
docker compose stop
docker compose run --rm runehall npm run restore -- --from /app/backups/<backup-directory> --yes
docker compose start
```

Native disaster recovery:

1. Stop the server (`npm start`).
2. Move the current `data/` directory aside.
3. Restore the newest archive with `npm run restore -- --from <archive> --yes`.
4. Start the server and check `/api/health`.

Then complete the same checks for either flow:

1. Sign in, open a campaign, open a character sheet, and open a scene with an uploaded map.
2. Confirm the newest audit entries and journal handout images are present.
3. Delete the moved-aside directory only after the check passes.

## Compendium version pinning

`npm run ingest` now records `sourceCommit`, `sourceRef`, and `sourceDirty` in `data/compendium/manifest.json`. The current shipped data is pinned to Foundry PF2e commit `fd0fd918a6b49c0812430db7c5a4662942709c4b` (2026-12-04). Re-run ingest against that commit for a reproducible rebuild, and compare the manifest after upgrades.

## Known hosting gaps

- SQLite is the only database adapter. One process and one machine is the supported deployment.
- Public Oracle deploys are manual SSH pull/build steps; there is no automated CI deploy or automatic rollback.
- The off-machine OCI Object Storage sync is a host cron/rclone job; its age is not yet exposed by `/api/admin/health`, and no external uptime monitor is configured by default.
- The legacy home instance at `runehall.cavillis.com` remains separate and untouched; retiring it is a manual operator decision.
- Password recovery is local only; there is no email provider integration yet. Accounts may optionally store a private recovery email in Account Settings for future use (never sent mail and never required).
- Audit entries are stored locally with configurable retention and CSV export; they are not forwarded to an external log service.
- Uploaded assets live on local disk; use the backup archive to move them between machines.
- There is no built-in scheduler. Use cron, a systemd timer, or Task Scheduler.

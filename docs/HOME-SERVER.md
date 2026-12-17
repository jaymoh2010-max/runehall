# Hosting and release runbook

Runehall is publicly hosted at `https://runehallvtt.com` on an Oracle Cloud
Infrastructure Always Free compute instance. The legacy home-server instance at
`runehall.cavillis.com` is not the public production target and is left
untouched. This file keeps its original name so existing links keep working.

## The model

```text
feature branch -> dev -> CI gates -> explicit approval
                                          |
                               GitHub + GitLab master
                                          |
                               manual deploy on Oracle host
```

`dev` is the integration branch. `master` is the promotion branch and must only
receive reviewed, verified commits after explicit approval. Public production
runs a reviewed `master` commit; never deploy an unmerged `dev` branch or the
tip of `master` without the pre-deploy checks below.

The optional tagged-release and staging helpers (`npm run deploy`,
`npm run staging:restore`, and `docker-compose.staging.yml`) were built for the
earlier home-server target. They remain available for a separate admin machine,
but the public Oracle instance is currently updated with the manual
pull/build/health-check flow in this file.

## Public production topology (Oracle Cloud Infrastructure)

| Item | Current value |
| --- | --- |
| Public URL | <https://runehallvtt.com> (`www.runehallvtt.com` redirects to the apex) |
| Provider / region | Oracle Cloud Infrastructure, `us-ashburn-1` (Ashburn, US East) |
| Shape | `VM.Standard.E2.1.Micro` (Always Free), Ubuntu 24.04, 1 GB RAM + 4 GB swap |
| Host checkout | `/home/ubuntu/runehall`, pulled from GitHub `origin` `master` |
| Runtime | Docker Compose service `runehall`, image `runehall:local`, bound to `127.0.0.1:3001` |
| Reverse proxy / TLS | Caddy on 80/443 with Let's Encrypt (`/etc/caddy/Caddyfile`); proxies to `127.0.0.1:3001` and redirects `www` to the apex |
| Data | `./data` on the host disk: SQLite database, uploads, and bundled compendium |
| Local backups | `./backups`, up to 14 daily archives plus pre-migration snapshots |
| Off-machine backups | Private OCI Object Storage bucket `runehall-backups` in Ashburn |

Production `.env` settings (secrets are not stored in the repository):

- `COOKIE_SECURE=1`, `ENABLE_CSP=1`, `REGISTRATION_MODE=invite`
- `TRUST_PROXY_HOPS=1`
- `TRUSTED_ORIGINS=https://runehallvtt.com,https://www.runehallvtt.com`
- `BOOTSTRAP_TOKEN` removed after the first administrator was created
- `HEALTH_DETAIL_TOKEN` configured for detailed health checks

Caddy is the only public listener besides SSH. Keep port 3001 bound to
loopback. The Oracle host currently has no Node/npm dependency on the host
itself; the backup and health commands run inside the `runehall` container.

The legacy home instance at `runehall.cavillis.com` is separate. Do not deploy
public changes there, migrate its database into public production, or run tests
or maintenance commands against it as part of the public release flow.

## One-time GitLab setup

Create a project access token with the `api` scope and Maintainer or Owner
access, then run:

```bash
GITLAB_TOKEN=<token> npm run gitlab:configure
```

The current project is already configured. Re-run the script or the manual
settings below if the project is recreated or the settings drift.

The script protects `master` (no direct pushes), protects `dev` (maintainers can
push, force-push disabled), requires a passing pipeline for merges, enables
source-branch cleanup, and protects `v*` release tags. Preview it with:

```bash
npm run gitlab:configure -- --dry-run
```

If a setting is unavailable on the current GitLab plan, the script prints a
warning; set that one manually in **Settings → Merge requests**.

The OAuth token Git Credential Manager uses for `git push` usually has repository
scope only, not `api`. Create a separate project access token with the `api`
scope for this one-time configuration. Do not store that token in the repo.

Google SSO may be rejected inside embedded in-app browsers. Create the token in
a normal browser or run `npm run gitlab:configure` from a terminal.

Manual fallback: **Settings → Repository → Protected branches**:

| Branch | Allowed to push | Allowed to merge |
| --- | --- | --- |
| `master` | No one | Maintainers |
| `dev` | Maintainers | Maintainers |

Do **not** enable an automatic deploy on a push to `master`.

## Promotion flow

1. Work lands on `dev` (or a short-lived branch merged into `dev`) and is
   pushed to both remotes: `git push origin dev && git push gitlab dev`.
2. Verification passes on the candidate: `npm run check`, `npm run smoke`,
   relevant/full E2E, `npm run simulate:campaign` when rules or the table are
   touched, and `npm run restore-drill` before a promotion.
3. Ask for explicit approval before promoting. Never merge or push to `master`
   automatically.
4. Merge `dev` into `master`. On GitHub, merge the reviewed branch normally.
   On GitLab, open a merge request from `dev` to protected `master`, resolve
   every thread, wait for the pipeline to pass, and merge. Both remotes should
   carry the same promoted tree; their merge SHAs can differ because the
   histories are intentionally divergent. Do not force-push one remote over the
   other.

5. Deploy the reviewed `master` commit to Oracle between sessions (not during
   active play), using the manual flow below.

## Manual production deploy (Oracle host)

Review the commit before touching the host. The working tree must match the
reviewed `master` commit; only runtime data such as `data/runehall.lock` may be
untracked.

Before promotion, run `npm run restore-drill` from the admin checkout/CI (or
`docker compose exec -T runehall npm run restore-drill` on the host when memory
allows) and confirm at least one verified local backup is present.

```bash
ssh -i <oracle-key> ubuntu@<oracle-host>
cd /home/ubuntu/runehall

# Back up BEFORE changing the checkout so the archive matches the running
# deployment and its tracked compendium data.
docker compose exec -T runehall npm run backup -- --keep 14
docker tag runehall:local runehall:previous || true

git fetch origin --prune
test -z "$(git status --porcelain --untracked-files=no)"
git checkout master
git pull --ff-only origin master
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)"
git log --oneline -1

# Build while the old image keeps serving, then switch.
docker compose build
docker compose up -d
for attempt in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3001/api/health; then break; fi
  sleep 2
done
curl -fsS http://127.0.0.1:3001/api/health
echo

# Load HEALTH_DETAIL_TOKEN from the host .env for the authenticated report.
set -a
. ./.env
set +a
curl -fsS -H "x-health-token: $HEALTH_DETAIL_TOKEN" \
  http://127.0.0.1:3001/api/admin/health
echo

# Confirm a pre-migration snapshot exists when the release adds migrations.
ls -1t backups/pre-migration/ 2>/dev/null | head -5
docker compose exec -T runehall npm run backup -- --keep 14
```

The deploy is not complete until the public checks pass:

1. Open <https://runehallvtt.com> and confirm the certificate and redirect from
   `https://www.runehallvtt.com`.
2. Sign in and open at least two existing campaigns, one scene with an uploaded
   map, one player character sheet, and one handout.
3. Confirm chat and sockets still connect and tokens render.
4. Confirm the detailed health report (or Server health card in Hall controls)
   reports `ok`, `degraded: false`, writable uploads, the expected schema
   version, and a fresh local backup.
5. Check the off-machine sync log and bucket after the next scheduled run, or
   run the sync check manually:

```bash
tail -n 50 /home/ubuntu/runehall-backup.log
rclone ls oracle-runehall:runehall-backups | tail
```

Keep `runehall:previous` and any pre-migration snapshot until the release has
been played through or the next promotion is ready. Deploy between sessions,
not during active play.

Schema migrations in a release must be additive and backward-compatible. If a
migration ran, keep its pre-migration snapshot in `backups/pre-migration/`;
rollback of a failed migration requires restoring that database snapshot, not
just the previous code.

## Rollback

`docker tag runehall:local runehall:previous` preserves the image that was
running before the rebuild. Roll back the image with:

```bash
docker tag runehall:previous runehall:local
docker compose up -d --no-build
curl -fsS http://127.0.0.1:3001/api/health
```

Do not use `docker compose up -d --build` for a rollback; it rebuilds from the
current checkout instead of restoring the previous image. The first deploy on a
fresh host may not have `runehall:previous`; record the pre-deploy commit/image
manually before promoting.

If a schema migration ran, do not roll back code alone. Stop the server and
restore the pre-migration snapshot using `docs/BACKUP.md` and `docs/DEPLOY.md`.
To keep failed data for inspection, copy `data/runehall.db` and the pre-upgrade
snapshot before the attempt; never restore while the API is running or the
instance lock is held.

## Optional staged / tagged release tooling

These helpers are not used for the current public Oracle deploy. They are kept
for a separate admin host that has Node 26/npm, Docker Compose, Git, and a local
copy of production backups. Never point staging or restore commands at the live
Oracle data directory.

- `npm run staging:restore -- --yes` restores the newest local backup into the
  isolated `./data-staging` directory.
- `docker-compose.staging.yml` runs a separate staging copy on
  `127.0.0.1:3002`; start it only after a restore, and open it through a local
  tunnel, never the public internet.
- `npm run deploy -- --tag <release-tag> --yes` rejects tags that are not on
  `master`, takes a pre-deploy backup, tags the previous image, checks out the
  release tag, rebuilds, checks health, and takes a post-deploy backup.

Staging restore fallback:

```bash
docker compose -f docker-compose.staging.yml down
docker compose -f docker-compose.staging.yml build
docker compose -f docker-compose.staging.yml run --rm --entrypoint node \
  runehall-staging scripts/restore.mjs \
  --from /app/production-backups/<backup-directory> --yes
docker compose -f docker-compose.staging.yml up -d
```

Staging uses:

- `./data-staging` for its database, uploads, and restored compendium;
- `./backups-staging` for safety copies;
- `./backups` read-only for production archives;
- `127.0.0.1:3002` only (configurable with `STAGING_PORT`).

The production backup includes the compendium, so `staging:restore` populates
`data-staging/compendium`. Start staging only after a restore; a fresh staging
directory without rules data will not be healthy. It is intentionally not a
second public site.

## Backups

The Oracle host runs two daily cron jobs at 03:15 and 03:30 UTC:

```cron
15 3 * * * cd /home/ubuntu/runehall && /usr/bin/docker compose exec -T runehall npm run backup -- --keep 14 >> /home/ubuntu/runehall-backup.log 2>&1
30 3 * * * /home/ubuntu/runehall-offsite-sync.sh >> /home/ubuntu/runehall-backup.log 2>&1
```

The first job creates a local archive and keeps the newest 14. The second runs
`/home/ubuntu/runehall-offsite-sync.sh`, which refuses to sync when no valid
local backup manifest is present and otherwise copies current archives to
separate off-machine history (for example with `rclone copy`, not `rclone sync`):

```bash
rclone copy /home/ubuntu/runehall/backups oracle-runehall:runehall-backups \
  --fast-list --log-file /home/ubuntu/runehall-backup.log --log-level INFO
```

Copying instead of mirroring means a local prune or a later corrupted archive
cannot delete earlier off-machine copies. Retain off-machine history with a
separate OCI Object Storage lifecycle rule or a verified archive-pruning job;
only prune off-machine archives after confirming the newest one restores.

Off-machine backups use OCI Object Storage instance-principal authentication,
not static S3 keys:

- rclone remote `oracle-runehall` lives in `/home/ubuntu/.config/rclone/rclone.conf`
  with `type = oracleobjectstorage`, `provider = instance_principal_auth`,
  the tenancy's Object Storage namespace, and region `us-ashburn-1`.
- Dynamic group `runehall-backup-dg` matches the compute instance OCID.
- Policy `runehall-backup-policy` lets that dynamic group manage objects in the
  private `runehall-backups` bucket.
- Do not create or store static S3 customer secret keys for this sync.
- Logs for both jobs go to `/home/ubuntu/runehall-backup.log`; the private
  bucket is not publicly readable.

Backup rules:

- At least one copy must leave the machine. A backup on the same disk is not a
  backup.
- Run `npm run restore-drill` before every production promotion and at least
  monthly, on an isolated test directory — never against live production data.
- The admin health endpoint reports the latest local backup age; it does not yet
  report off-machine sync age. Check the rclone log/bucket manually or with an
  external monitor.
- Keep the pre-migration snapshot until the release has been played through.
- For a manual drill on the host, stop the service between sessions, restore
  from the newest archive into an isolated data directory, verify, and restart;
  see [BACKUP.md](BACKUP.md) and [DEPLOY.md](DEPLOY.md).

## Monitoring

`GET https://runehallvtt.com/api/health` is the public unauthenticated liveness
check and returns only `{ ok, name, time }`.

Detailed health lives at `GET /api/admin/health` and requires an administrator
session or `x-health-token: $HEALTH_DETAIL_TOKEN`. The in-app Server health card
(Hall controls) reads the same endpoint. It reports schema version, upload
writability, free/total disk, SQLite WAL size, connected sockets, uptime, and
last local backup age.

Alert on:

- non-200 responses from the public or detailed health endpoint;
- `ok: false`;
- `degraded: true` (detailed endpoint);
- `disk.freeBytes` below a comfortable threshold;
- `backup.ageSeconds` older than expected;
- repeated container restarts.

No external uptime monitor is configured by default; add one pointed at the
public endpoint when an operator account is available. The detailed payload
includes enough fields for an authenticated probe without exposing operational
detail publicly.

## Oracle host hygiene

- Keep the API on loopback (`127.0.0.1:3001`); expose only Caddy on 80/443 and
  restrict SSH to the operator.
- Keep Caddy's automatic HTTPS renewal working; do not hard-code certificate
  paths in the app.
- Use key-only SSH. Keep the instance's OCI security list and host firewall
  closed except for required ports.
- The host is a 1 GB micro instance with 4 GB swap; avoid running heavy builds,
  staging copies, or Compose stacks alongside production. Run the release gate
  and staging checks on another machine.
- Apply Ubuntu security updates and Docker image updates on a planned schedule,
  not during a session. Take a backup first.
- Set `TRUST_PROXY_HOPS=1` because Caddy is in front; keep `INSTANCE_LOCK=on`.
- Do not store secrets, tokens, or `.env` values in the repository or in docs.
- Keep `data/` and `backups/` owned by the container's runtime user and watch
  free disk space; uploads and backups share the VM disk.
- The legacy `runehall.cavillis.com` home instance is out of the public release
  path. Do not run public tests, migrations, imports, or restores against it.

## Instance lock recovery

If startup reports another instance while nothing is running, check:

```bash
cat data/runehall.lock   # beside DATABASE_PATH when one is set
# The PID may live inside a container, so host `ps` cannot see it:
docker compose exec runehall ps -fp <pid>
```

The lock is a heartbeat file. A same-host dead PID is replaced immediately; a
lock from another container hostname is only treated as stale after 30 seconds
without a heartbeat. Restore never ignores a fresh cross-host lock, even when
the PID is not visible on the host, and holds its own `runehall.restore.lock`
marker while replacing data. If a live process truly owns the data directory,
stop it instead of deleting the lock.

## What not to do

- Do not deploy from a dirty checkout or from an unverified/unmerged branch.
- Do not run tests, migrations, imports, simulations, or manual DB commands
  against the live `runehallvtt.com` data directory or database.
- Do not restore while the API is running or the lock is held.
- Do not delete `runehall:previous`, a pre-migration snapshot, or off-machine
  backup until the release has been verified in play.
- Do not expose the app port, staging port, `.env`, or the Object Storage bucket
  to the public internet.
- Do not merge or push to `master` without explicit approval and the GitLab
  protected-branch/MR flow.

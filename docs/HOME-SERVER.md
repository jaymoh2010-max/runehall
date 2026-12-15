# Home-server release runbook

Runehall is hosted for a private group on a home server at
`runehall.cavillis.com`. The server is updated from GitLab `master`. This
runbook keeps that simple setup while making updates recoverable.

## The model

```text
feature branch -> dev -> CI gates -> release-candidate tag
                                           |
                                   staging restore + test
                                           |
                                 approved dev -> master
                                           |
                                  final tag -> production deploy
```

`master` is a promotion branch, not a rolling deploy branch. The intended path is
that production runs an immutable release tag such as `v2026.12.11-1`; currently
the live server still runs the pre-tag GitLab `master` build until the first
tagged release is approved and deployed.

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

Do **not** enable an automatic deploy on a push to `master`. Deploy from the
home server with the tagged-release command below.

## Host prerequisites

The home server needs:

- Docker Engine with Compose;
- `git`;
- Node 26 and npm for `release:gate`, `backup`, `staging:restore`, and `deploy`;
- Playwright Chromium and its system dependencies for the release gate:
  `npm ci && npx playwright install --with-deps chromium`.

If Node is not installed on the host, the manual shell fallbacks below perform
the same deploy without the helper scripts. Run them from the repository
checkout on the host.

## Manual deploy fallback

```bash
# On the host, with the release tag fetched
git fetch --tags
docker compose exec -T runehall npm run backup -- --keep 14
docker tag runehall:local runehall:previous || true
git checkout --detach v2026.12.11-1
docker compose build
docker compose up -d
curl -fsS http://127.0.0.1:3001/api/health
docker compose exec -T runehall npm run backup -- --keep 14
```

Manual staging restore fallback:

```bash
docker compose -f docker-compose.staging.yml down
docker compose -f docker-compose.staging.yml build
docker compose -f docker-compose.staging.yml run --rm --entrypoint node \
  runehall-staging scripts/restore.mjs \
  --from /app/production-backups/<backup-directory> --yes
docker compose -f docker-compose.staging.yml up -d
```

## Normal release

1. Work lands on `dev`; GitLab CI runs `.gitlab-ci.yml`. Push `dev` to both
   remotes before tagging:
   `git push origin dev && git push gitlab dev`.
2. Tag the candidate on `dev` and push the tag:

```bash
git checkout dev
git pull --ff-only
git tag -a v2026.12.11-1-rc.1 -m "Runehall release candidate 2026.12.11-1"
git push origin --tags
git push gitlab --tags
```

3. Restore the latest production backup into staging and deploy the candidate:

```bash
npm run staging:restore -- --yes
npm run deploy -- --tag v2026.12.11-1-rc.1 --yes --staging
```

Open staging through an SSH tunnel, Tailscale SSH, or `tailscale serve` pointed
at `127.0.0.1:3002`, not the public internet. A Tailscale IP cannot reach
loopback directly.

```bash
ssh -L 3002:127.0.0.1:3002 friend@home-server
# then open http://127.0.0.1:3002
```

Check at least two existing campaigns, a scene with an uploaded map, a player
character sheet, a handout, and chat.

4. Open a merge request from `dev` to `master` and review the diff.
5. Merge only after the pipeline passes and the staging checks pass. After the
   GitLab merge, update local `master` from GitLab and push it to GitHub so the
   two remotes do not diverge:

```bash
git checkout master
git pull --ff-only gitlab master
git push origin master
```

6. On a clean `master` checkout, run the full gate:

```bash
git checkout master
git pull --ff-only
npm ci
npx playwright install --with-deps chromium
npm run release:gate
```

7. Tag the reviewed master commit and push the final tag:

```bash
git tag -a v2026.12.11-1 -m "Runehall release 2026.12.11-1"
git push origin --tags
git push gitlab --tags
```

8. Deploy to production only between sessions:

```bash
npm run deploy -- --tag v2026.12.11-1 --yes
```

The script takes a pre-deploy backup, tags the previous image, checks out the
release tag, rebuilds, waits for health, and takes a post-deploy backup. Set
`HEALTH_DETAIL_TOKEN` in `.env` so the deploy can verify `/api/admin/health`
(schema, upload writability, and `degraded: false`); otherwise it falls back to
the public `/api/health` liveness check. If health fails it prints rollback steps.

9. After deploy, verify the public URL, login, two existing campaigns, one scene,
one character sheet, and one uploaded image. Keep the previous image tag and
pre-migration snapshot until the next session is confirmed healthy.

## Rollback

`deploy.mjs` records the deployed tag in `.deployed-release` and tags the
previously running image as `runehall:previous`. Roll back the image with:

```bash
git checkout --detach "$(cat .deployed-release-previous)"
docker tag runehall:previous runehall:local
docker compose up -d --no-build
curl -fsS http://127.0.0.1:3001/api/health
```

Do not run `docker compose up -d --build` for a rollback; it rebuilds the failed
release from its checkout. The first tagged deploy has no
`.deployed-release-previous`; record the pre-tag running commit/image manually
before promoting. If a schema migration ran, **do not roll back code
alone**. Stop the server and restore the pre-migration snapshot documented in
`docs/BACKUP.md` and `docs/DEPLOY.md`. To keep the failed database for
inspection, set `MIGRATION_ROLLBACK=off` **before** restarting the failed
upgrade, or copy `data/runehall.db` before the attempt.

## Staging

`docker-compose.staging.yml` uses:

- `./data-staging` for its database, uploads, and restored compendium;
- `./backups-staging` for safety copies;
- `./backups` read-only for production archives;
- `127.0.0.1:3002` only.

The production backup includes the compendium, so `staging:restore` populates
`data-staging/compendium`. Start staging only after a restore; a fresh staging
directory without rules data will not be healthy.

It is intentionally not a second public site. Do not expose port 3002.

Create the staging bind mounts with the container's user before the first run:

```bash
mkdir -p data-staging backups-staging
sudo chown -R 1000:1000 data-staging backups-staging
```

Reset it from the latest production backup:

```bash
npm run staging:restore -- --yes
# or a specific archive:
npm run staging:restore -- --from backups/runehall-2026-12-10T... --yes
```

Stop it when not testing:

```bash
docker compose -f docker-compose.staging.yml down
```

## Backups

Adopt this schedule on the home server:

```cron
15 3 * * * cd /srv/runehall && docker compose exec -T runehall npm run backup -- --keep 14 >> /var/log/runehall-backup.log 2>&1
30 3 * * 0 cd /srv/runehall && BACKUP_DIR=./backups npm run ship-backup -- --to /mnt/nas/runehall --keep 14 >> /var/log/runehall-ship.log 2>&1
```

- At least one copy must leave the home server. A backup on the same disk is not
  a backup.
- Encrypt off-machine copies if they leave your control.
- Run `npm run restore-drill` before every production promotion and at least
  monthly.
- Keep the pre-migration snapshot until the release has been played through.

## Monitoring

Poll `http://127.0.0.1:3001/api/health` from Uptime Kuma, healthchecks.io, or a
similar monitor for public liveness (`ok`, no operational details). For detailed
alerting, call `http://127.0.0.1:3001/api/admin/health` with an administrator
session or `x-health-token: $HEALTH_DETAIL_TOKEN`. Alert on:

- non-200 responses;
- `ok: false`;
- `degraded: true` (detailed endpoint);
- `disk.freeBytes` below a comfortable threshold (detailed endpoint);
- `backup.ageSeconds` older than expected (detailed endpoint);
- repeated container restarts.

The detailed payload includes schema version, upload writability, disk, WAL
size, connected sockets, pid/uptime, and last local backup age.

## Home-server hygiene

- Put the host behind a UPS and enable clean shutdown.
- Monitor SMART/disk health and keep an eye on free space.
- Use a filesystem/VM snapshot before major host or Docker changes if available.
- Keep the API on loopback; expose only Caddy/Nginx on 443.
- Use key-only SSH, a firewall, and Tailscale or Cloudflare Tunnel for admin
  access where possible.
- Keep Docker images and the host OS patched on a planned schedule, not during a
  session.
- Set `TRUST_PROXY_HOPS=1` when one Caddy/Nginx is in front; set `0` when the
  container is exposed directly. Keep `INSTANCE_LOCK=on`.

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

- Do not deploy from a dirty checkout or from the tip of `master`.
- Do not run tests, migrations, imports, or restore commands against the live
  data directory.
- Do not restore while the API is running or the lock is held.
- Do not delete the previous image, pre-migration snapshot, or off-machine
  backup until the release has been verified in play.
- Do not expose the staging port or the API port to the public internet.

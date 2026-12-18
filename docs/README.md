# Runehall documentation

Start with the current status and the active plan. Older plans and audits are kept as evidence in [`archive/`](archive/); they are not current specifications.

## Start here

| Document | Purpose |
| --- | --- |
| [STATUS.md](STATUS.md) | **Current** live/partial/retired feature matrix, known P0/P1 issues, and verification baseline. If another document conflicts with this, STATUS wins. |
| [SPRINT-PLAN.md](SPRINT-PLAN.md) | **Current** locked decisions, sprint sequence, delivery notes, and decision log. |
| [PRIVACY.md](PRIVACY.md) | Draft privacy/no-AI/data-handling page surfaced in the app at `/privacy`, describing the public Oracle-hosted `runehallvtt.com` instance. Operator/counsel review still required. |
| [LICENSING-REVIEW.md](LICENSING-REVIEW.md) | Licensing facts, risks, action checklist, and questions for counsel. Not legal advice. |
| [LICENSES.md](../LICENSES.md) | Code/data/art license map for the repository and the in-app licensing summary. |
| [FIRST-CAMPAIGN.md](FIRST-CAMPAIGN.md) | GM/host handoff guide for the first campaign. |

## Product and rules

| Document | Status | Notes |
| --- | --- | --- |
| [TRUST-MODEL.md](TRUST-MODEL.md) | Current | What the server enforces versus what the table is trusted to do. |
| [RULES-AUDIT.md](RULES-AUDIT.md) | Current snapshot | PF2e rules coverage and known gaps. Some P1 items are scheduled in Sprint 9/10. |
| [DATA.md](DATA.md) | Current | Compendium sources, ingestion, and license metadata. |
| [PLAN.md](archive/PLAN.md) | Historical | Product/architecture plan. Some surfaces were removed or partially wired during the manual-first reset. |
| [ROADMAP.md](archive/ROADMAP.md) | Historical | Sprint-by-sprint execution history. Many `[x]` items describe surfaces that are not currently exposed. |
| [CAMPAIGN-READINESS.md](archive/CAMPAIGN-READINESS.md) | Historical snapshot | December readiness review. Some claims overstate current UI exposure; use STATUS. |

## Audits

| Document | Status | Notes |
| --- | --- | --- |
| [AUDIT.md](archive/AUDIT.md) | Historical | First read-only audit. |
| [AUDIT-2.md](archive/AUDIT-2.md) | Historical | Follow-up tabletop polish audit. |
| [AUDIT-3.md](archive/AUDIT-3.md) | Historical | Rules/content audit. |
| [AUDIT-4.md](archive/AUDIT-4.md) | Historical | Later hardening audit. Its “current” note is older than STATUS. |
| [COMPENDIUM-AUDIT-2026-11-26.md](archive/COMPENDIUM-AUDIT-2026-11-26.md) | Historical | Compendium content review. |
| [COMPENDIUM-AUDIT-2026-12-04.md](archive/COMPENDIUM-AUDIT-2026-12-04.md) | Historical | Later compendium content review. |
| [SPELLCASTING-REVIEW.md](SPELLCASTING-REVIEW.md) | Historical | Spellcasting review and fixes. |

## Operations

| Document | Purpose |
| --- | --- |
| [DEPLOY.md](DEPLOY.md) | Hosting, reverse proxy, security, backup, restore, compatibility gate, and production checklist. |
| [HOME-SERVER.md](HOME-SERVER.md) | Current public hosting and release runbook for `runehallvtt.com` on Oracle Cloud Infrastructure: topology, manual deploy/rollback, daily local backup cron, OCI Object Storage off-machine sync, monitoring, hygiene, and optional staged/tagged tooling. |
| [BACKUP.md](BACKUP.md) | Backup, shipping, retention, and restore drill. |
| [DATA.md](DATA.md) | Compendium data pipeline and source/license metadata. |

## Documentation rules

1. **STATUS.md is the current truth.**
2. **README.md is the current feature overview.**
3. **Historical documents stay as evidence but must not be presented as current specs.** Add a banner if a document is easy to confuse with current behavior.
4. **Every feature change updates STATUS and the relevant doc in the same sprint.**
5. **Test counts and verification snapshots include a date/commit.** Do not hard-code the same count in several documents.
6. **Legal/privacy wording is reviewed before public promotion.**

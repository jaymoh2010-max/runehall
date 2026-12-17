# Privacy and data handling

**Status:** draft surfaced in the app at `/privacy`; operator/counsel review still required, 17 December 2026.
**Instance:** <https://runehallvtt.com>.
**Scope:** this page describes the public Runehall instance at runehallvtt.com.

> This is a product draft, not legal advice. Have the final public copy reviewed before promoting the site.

## The short version

- Runehall is a Pathfinder 2e table for your group. This public instance stores campaign data, characters, chat, journals, and uploads in an SQLite database and uploads folder on its Oracle Cloud Infrastructure server in US East (Ashburn).
- There is no third-party analytics, telemetry, advertising, or generative-AI service in the app.
- The site uses a session cookie for sign-in. It does not use tracking cookies.
- The operator can export or delete campaign data. Account deletion is handled by the operator.
- Uploaded maps, portraits, handouts, and token art remain the uploader’s responsibility.

## What is stored

- **Account data:** username, display name, optional avatar, password hash, account creation date, administrator status, and an optional email address stored only for future password recovery. Email resets are not available yet; you can change or remove your address in Account Settings.
- **Session and security data:** hashed session tokens, expiry, device/user-agent metadata, IP address, last-seen information, and audit-log entries for sign-ins, campaign changes, moderation, and similar actions.
- **Campaign data:** campaign name/description, ruleset, members and roles, invitations, settings, sessions, characters, scenes, tokens, fog state, walls/props/templates, journals, handouts, quests, chat messages, dice rolls, audio track metadata, and revisions.
- **Uploads:** images and audio uploaded to campaigns, characters, tokens, scenes, journal handouts, or the soundtrack.
- **Character data:** the full character draft, derived summary, inventory, coins, spells, conditions, and play state. Pathbuilder imports are user-supplied data.
- **Backups:** database and uploaded-file archives created by or for the operator. Backups may contain all of the above.

## Where it lives

This public instance runs on an Oracle Cloud Infrastructure compute instance in the US East (Ashburn) region. Account and campaign data are stored in the instance’s SQLite database and uploads folder on that server’s disk.

Runehall keeps up to 14 daily backups on the same Oracle server and synchronizes a copy to a private Oracle Cloud Infrastructure Object Storage bucket in Ashburn for off-machine recovery. Hosting and off-machine backup storage are provided by Oracle Cloud Infrastructure.

You do not need a cloud account to use Runehall, and campaign data is not sent to a separate Runehall cloud service, analytics provider, or AI processor.

## What is not collected

- No third-party analytics or advertising scripts.
- No telemetry or usage beacons.
- No generative-AI processing.
- No email address is required for an account.
- No tracking cookies. The session cookie is HTTP-only and used only for authentication.

## Cookies

Runehall sets a session cookie after sign-in. It is used to keep the account signed in and is not used for advertising or cross-site tracking. The operator can enable secure cookies behind HTTPS.

## Uploads and third-party content

Uploaded files are served from the instance. Users are responsible for having the right to upload maps, art, handouts, and audio. Do not upload Paizo art, paid adventure text, or other material you do not have permission to share.

If a user enters an external image URL, the browser may load that image from a third-party host. The operator does not control that host.

## Retention and deletion

- **Campaign data:** the operator can export a campaign or delete it. Deleting a campaign removes its live database rows and associated uploads through the normal cleanup path.
- **Audit log:** retention is configurable by the administrator. Expired entries are pruned.
- **Backups:** up to 14 daily backups are kept on the Oracle server and synchronized to a private Oracle Object Storage bucket. A deleted live row may remain in older backup archives until those archives are pruned.
- **Accounts:** there is no self-service account-deletion button in the current build. Contact the operator to request account deletion; the operator can remove the account and related data directly.
- **Character/campaign export:** character and campaign export exists for portability.

## Security

- Passwords are hashed with scrypt; session tokens are stored as hashes.
- Campaign membership and GM/player permissions are enforced on the server.
- Uploads are validated for type, size, and dimensions.
- HTTPS is required for a public deployment. The operator should keep `COOKIE_SECURE=1` behind TLS.
- No system is perfectly secure. Use a unique password and report suspected account or campaign access issues to the operator.

## AI

Runehall does not use generative AI, AI assistants, AI-generated content, or AI training on campaign data. The product position is human-run, manual-first, and private.

## Changes and contact

The operator may update this page as the product changes. For privacy, deletion, or takedown requests, contact the operator of <https://runehallvtt.com>. Add a monitored contact address before publishing this page.

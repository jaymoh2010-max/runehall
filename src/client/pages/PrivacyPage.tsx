import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Calculator,
  LockKeyhole,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useSession } from "../stores";
import { PageEyebrow } from "../components/ui";

const NOTICES_URL = "https://github.com/jaymoh2010-max/runehall/blob/master/THIRD_PARTY_NOTICES.md";
const LICENSES_URL = "https://github.com/jaymoh2010-max/runehall/blob/master/LICENSES.md";

export function PrivacyPage() {
  const user = useSession((state) => state.user);
  useEffect(() => {
    document.title = "Privacy, data, and AI · Runehall";
  }, []);

  return (
    <div className="privacy-page">
      <header className="landing-nav">
        <Link to="/" className="brand">
          <img src="/rune.svg" alt="" />
          <span className="brand-word">
            Rune<span>hall</span>
          </span>
        </Link>
        <div className="landing-nav-actions">
          <Link className="btn btn-ghost btn-md" to="/rules">
            <ScrollText size={15} /> Rules
          </Link>
          <Link className="btn btn-primary btn-md" to={user ? "/campaigns" : "/login"}>
            {user ? "Open your campaigns" : "Sign in"} <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main className="privacy-main">
        <section className="privacy-hero">
          <PageEyebrow>
            <LockKeyhole size={12} /> Privacy &amp; trust
          </PageEyebrow>
          <h1>Your table stays yours.</h1>
          <p className="hero-lede">
            Runehall is a self-hostable table. This public instance runs on Oracle Cloud
            Infrastructure in the US East (Ashburn) region, where campaign data lives in its SQLite
            database and uploads folder. There is no telemetry, advertising, or generative AI in the
            app.
          </p>
          <div className="privacy-badges">
            <span>
              <ShieldCheck size={14} /> No analytics or telemetry
            </span>
            <span>
              <Sparkles size={14} /> No AI processing
            </span>
            <span>
              <LockKeyhole size={14} /> Session cookie only
            </span>
          </div>
        </section>

        <div className="privacy-grid">
          <section className="card privacy-section">
            <h2>What is stored</h2>
            <ul>
              <li>
                Account username, display name, optional avatar, password hash, and admin flag.
              </li>
              <li>
                Hashed session tokens, expiry, device metadata, IP address, last-seen information,
                and audit-log entries.
              </li>
              <li>
                Campaign data: name, ruleset, members and roles, invitations, settings, sessions,
                characters, scenes, tokens, fog state, walls/props, journals, handouts, quests,
                chat, dice rolls, audio metadata, and revisions.
              </li>
              <li>Uploaded maps, portraits, handouts, token art, and audio.</li>
              <li>
                Character drafts, derived summaries, inventory, coins, spells, conditions, and play
                state.
              </li>
              <li>
                Backups created by or for the operator, including daily on-server backups and copies
                stored in private Oracle Object Storage. Backups can contain all of the above.
              </li>
            </ul>
          </section>

          <section className="card privacy-section">
            <h2>Where it lives</h2>
            <p>
              This public instance runs on an Oracle Cloud Infrastructure compute instance in the US
              East (Ashburn) region. Account and campaign data are stored in the instance&apos;s
              SQLite database and uploads folder on that server&apos;s disk.
            </p>
            <p>
              Runehall keeps up to 14 daily backups on the same Oracle server and synchronizes a
              copy to a private Oracle Cloud Infrastructure Object Storage bucket in Ashburn for
              off-machine recovery. Hosting and off-machine backup storage are provided by Oracle
              Cloud Infrastructure.
            </p>
            <p>
              You do not need a cloud account to use Runehall, and campaign data is not sent to a
              separate Runehall cloud service, analytics provider, or AI processor. Self-hosted
              copies store their data wherever their operator runs them.
            </p>
          </section>

          <section className="card privacy-section">
            <h2>Cookies</h2>
            <p>
              Runehall sets an HTTP-only session cookie after sign-in. It keeps the account signed
              in and is not used for advertising or cross-site tracking. There are no tracking
              cookies.
            </p>
          </section>

          <section className="card privacy-section">
            <h2>AI and automation</h2>
            <p>
              Runehall does not use generative AI, AI assistants, AI-generated content, or AI
              training on campaign data. The table is human-run and manual-first.
            </p>
            <p>
              The sheet applies the PF2e math it can verify and labels the rest as partly automated,
              manual, or <strong>no structured automation known</strong>. See the{" "}
              <Link to="/automation">
                <Calculator size={12} /> automation coverage
              </Link>{" "}
              page for the current gaps.
            </p>
          </section>

          <section className="card privacy-section">
            <h2>Uploads and third-party content</h2>
            <p>
              Uploaded files are served from the instance. Users are responsible for having the
              right to upload maps, art, handouts, and audio. Do not upload Paizo art, paid
              adventure text, or other material you do not have permission to share.
            </p>
            <p>
              If a user enters an external image URL, the browser may load that image from a
              third-party host. The operator does not control that host.
            </p>
          </section>

          <section className="card privacy-section">
            <h2>Retention and deletion</h2>
            <ul>
              <li>
                <strong>Campaign data:</strong> the operator can export or delete a campaign.
                Deleting a campaign removes its live rows and associated uploads through the normal
                cleanup path.
              </li>
              <li>
                <strong>Audit log:</strong> retention is configurable in Hall controls. Expired
                entries are pruned.
              </li>
              <li>
                <strong>Backups:</strong> retention is controlled by the operator. A deleted live
                row may remain in older backup archives until those archives are pruned.
              </li>
              <li>
                <strong>Accounts:</strong> there is no self-service account-deletion button in the
                current build. Contact the operator to request deletion.
              </li>
            </ul>
          </section>

          <section className="card privacy-section">
            <h2>Security</h2>
            <ul>
              <li>Passwords are hashed with scrypt; session tokens are stored as hashes.</li>
              <li>Campaign membership and GM/player permissions are enforced on the server.</li>
              <li>Uploads are validated for type, size, and dimensions.</li>
              <li>
                HTTPS is required for a public deployment. The operator should keep secure cookies
                on behind TLS.
              </li>
              <li>
                No system is perfectly secure. Use a unique password and report suspected access
                issues.
              </li>
            </ul>
          </section>

          <section className="card privacy-section">
            <h2>Licensing</h2>
            <p>
              Runehall&apos;s source code is MIT-licensed. The generated rules compendium is built
              from multiple sources and preserves each entry&apos;s source/license metadata. It
              includes Open Game License 1.0a and ORC-licensed material and is <strong>not</strong>{" "}
              blanket-licensed as Apache-2.0. The Foundry VTT PF2e system&apos;s code is Apache-2.0;
              its Pathfinder content is used by Foundry under a separate Paizo agreement. Runehall
              ships no Paizo artwork.
            </p>
            <p className="tiny muted">
              See the{" "}
              <a href={LICENSES_URL} target="_blank" rel="noreferrer">
                license map
              </a>{" "}
              and{" "}
              <a href={NOTICES_URL} target="_blank" rel="noreferrer">
                third-party notices
              </a>
              . Pathfinder and all related marks are trademarks of Paizo Inc. Runehall is
              independent and unofficial.
            </p>
          </section>

          <section className="card privacy-section">
            <h2>Contact</h2>
            <p>
              For privacy, deletion, or takedown requests, contact the operator of this public
              instance at runehallvtt.com. Self-hosted copies are controlled by whoever runs them.
            </p>
            <p className="tiny muted">
              This page describes the product&apos;s data handling. It is not legal advice; the
              operator should have the final public copy reviewed before promoting the instance.
            </p>
          </section>
        </div>

        <footer className="privacy-footer">
          <Link to="/">Back to the landing page</Link>
          <span>·</span>
          <Link to="/demo">Demo showcase</Link>
          <span>·</span>
          <Link to="/rules">Rules reference</Link>
        </footer>
      </main>
    </div>
  );
}

import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Scale, ScrollText } from "lucide-react";
import licensesText from "../../../LICENSES.md?raw";
import noticesText from "../../../THIRD_PARTY_NOTICES.md?raw";
import { JournalBody } from "../components/JournalBody";
import { useSession } from "../stores";
import { PageEyebrow } from "../components/ui";
import { HighContrastToggle } from "../components/HighContrastToggle";

export function LegalPage({ kind }: { kind: "licenses" | "notices" }) {
  const user = useSession((state) => state.user);
  const title = kind === "licenses" ? "License map" : "Third-party notices";
  const content = kind === "licenses" ? licensesText : noticesText;

  useEffect(() => {
    document.title = `${title} · Runehall`;
  }, [title]);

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
          <HighContrastToggle />
          <Link className="btn btn-ghost btn-md" to="/privacy">
            <ScrollText size={15} /> Privacy
          </Link>
          <Link className="btn btn-primary btn-md" to={user ? "/campaigns" : "/login"}>
            {user ? "Open your campaigns" : "Sign in"} <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main className="privacy-main">
        <section className="privacy-hero">
          <PageEyebrow>
            <Scale size={12} /> Legal
          </PageEyebrow>
          <h1>{title}</h1>
        </section>

        <section className="card privacy-section legal-document journal-body">
          <JournalBody content={content} />
        </section>

        <footer className="privacy-footer">
          <Link to="/privacy">Privacy &amp; no AI</Link>
          <span>·</span>
          {kind === "licenses" ? (
            <Link to="/third-party-notices">Third-party notices</Link>
          ) : (
            <Link to="/licenses">License map</Link>
          )}
          <span>·</span>
          <Link to="/">Back to the landing page</Link>
        </footer>
      </main>
    </div>
  );
}

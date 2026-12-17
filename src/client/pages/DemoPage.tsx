import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Dices,
  KeyRound,
  Map,
  Server,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { DEMO_HEROES, DEMO_MONSTERS } from "../../shared/demoArt";
import { useSession } from "../stores";
import { useRegistrationStatus } from "../useRegistrationStatus";

const SHOTS = [
  {
    src: "/demo/player-table.jpg",
    alt: "Runehall player table with a cavern map, tokens, initiative, and chat",
    title: "The shared table",
    body: "Map, tokens, initiative, dice, and chat in one view.",
  },
  {
    src: "/demo/player-sheet.jpg",
    alt: "Alden Voss’s character sheet with his stats, skills, and weapons",
    title: "A live character sheet",
    body: "PF2e math, inventory, spells, conditions, and rolls.",
  },
  {
    src: "/demo/gm-table.jpg",
    alt: "Runehall GM table with scenes, party rail, and encounter tools",
    title: "GM controls",
    body: "Scenes, encounters, hidden tokens, handouts, and undo.",
  },
  {
    src: "/demo/scenes.jpg",
    alt: "Runehall scene manager with built-in tactical maps",
    title: "Scenes and maps",
    body: "Upload a map or start from a built-in tactical scene.",
  },
];

export function DemoPage() {
  const user = useSession((state) => state.user);
  const registration = useRegistrationStatus();
  const canRegister = registration?.canRegister !== false;
  const accountTarget = user ? "/campaigns" : canRegister ? "/register" : "/login";
  const accountLabel = user ? "Open your campaigns" : canRegister ? "Create account" : "Sign in";
  useEffect(() => {
    document.title = "Demo · Runehall";
  }, []);

  return (
    <div className="demo-page">
      <header className="landing-nav">
        <Link to="/" className="brand">
          <img src="/rune.svg" alt="" />
          <span className="brand-word">
            Rune<span>hall</span>
          </span>
        </Link>
        <div className="landing-nav-actions">
          <Link className="btn btn-ghost btn-md" to="/">
            <ArrowLeft size={15} /> Home
          </Link>
          <Link className="btn btn-primary btn-md" to={accountTarget}>
            {accountLabel} <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main className="demo-main">
        <section className="demo-hero">
          <div>
            <div className="page-eyebrow">
              <Sparkles size={12} /> Demo showcase
            </div>
            <h1>The Sunken Vault</h1>
            <p className="hero-lede">
              Four level-4 heroes face a cavern troll and two giant bats beneath Gloomwater. See
              their shared table, a live character sheet, and the GM’s controls in this read-only
              showcase of a real Runehall campaign.
            </p>
            <div className="hero-actions">
              <Link className="btn btn-primary btn-lg" to={accountTarget}>
                {user
                  ? "Start your own table"
                  : canRegister
                    ? "Create your free account"
                    : "Sign in to your account"}
                <ChevronRight size={17} />
              </Link>
              <Link className="btn btn-secondary btn-lg" to="/rules">
                <BookOpen size={16} /> Browse the rules
              </Link>
            </div>
            <div className="hero-notes">
              <span>
                <ShieldCheck size={14} /> Account-gated, no guest mode
              </span>
              <span>
                <Users size={14} /> Four pregens
              </span>
              <span>
                <Dices size={14} /> Server-rolled dice
              </span>
              {registration?.inviteRequired ? (
                <span>
                  <KeyRound size={14} /> Hall invite required
                </span>
              ) : null}
            </div>
          </div>
          <div className="demo-hero-art">
            <img
              src="/demo/player-table.jpg"
              alt="Four hero portraits face a cavern troll and two giant bats on the Sunken Vault map"
              loading="eager"
            />
          </div>
        </section>

        <section className="demo-section">
          <div className="section-title">
            <div>
              <div className="page-eyebrow">What is in the showcase</div>
              <h2>Four heroes, one drowned vault</h2>
            </div>
            <p>Everything shown is synthetic demo data; player data is not exposed.</p>
          </div>
          <div className="demo-party">
            {DEMO_HEROES.map(({ name, role, portraitUrl }) => (
              <div className="demo-party-card" key={name}>
                <img className="demo-portrait" src={portraitUrl} alt="" />
                <div>
                  <strong>{name}</strong>
                  <small>Level 4 {role}</small>
                </div>
              </div>
            ))}
          </div>
          <h3 className="demo-encounter-heading">Cavern Ambush</h3>
          <div className="demo-party demo-encounter">
            {DEMO_MONSTERS.map(({ id, name, count, portraitUrl }) => (
              <div className="demo-party-card demo-monster-card" key={id}>
                <img className="demo-portrait" src={portraitUrl} alt="" />
                <div>
                  <strong>{count > 1 ? `${name}s` : name}</strong>
                  <small>{count === 1 ? "1 combatant" : `${count} combatants`}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="demo-facts">
            <span>
              <Map size={15} /> Gloomwater Cavern
            </span>
            <span>
              <BookOpen size={15} /> Shared journal and handouts
            </span>
          </div>
        </section>

        <section className="demo-gallery">
          {SHOTS.map((shot) => (
            <figure className="demo-shot" key={shot.src}>
              <img src={shot.src} alt={shot.alt} loading="lazy" />
              <figcaption>
                <strong>{shot.title}</strong>
                <span>{shot.body}</span>
              </figcaption>
            </figure>
          ))}
        </section>

        <section className="demo-note">
          <div>
            <h2>Want the real thing?</h2>
            <p>
              Create an account, make a campaign, and invite your table with a link or QR code.
              Runehall is free to use and can be self-hosted.
            </p>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <Link className="btn btn-primary btn-lg" to={accountTarget}>
              {user ? "Open your campaigns" : accountLabel}
            </Link>
            <a
              className="btn btn-secondary btn-lg"
              href="https://github.com/jaymoh2010-max/runehall"
              target="_blank"
              rel="noreferrer"
            >
              <Server size={16} /> Self-host
            </a>
          </div>
        </section>

        <p className="demo-legal">
          Demo screenshots use the bundled open/free map and portrait libraries; see{" "}
          <a
            href="https://github.com/jaymoh2010-max/runehall/blob/master/THIRD_PARTY_NOTICES.md"
            target="_blank"
            rel="noreferrer"
          >
            third-party notices
          </a>
          . Pathfinder and related marks are trademarks of Paizo Inc. Runehall is independent and
          unofficial. <Link to="/privacy">Privacy &amp; no AI</Link> ·{" "}
          <Link to="/automation">Automation coverage</Link>.
        </p>
      </main>
    </div>
  );
}

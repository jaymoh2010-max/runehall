import { Suspense } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { BookOpen, Calculator, LockKeyhole } from "lucide-react";
import { HighContrastToggle } from "./HighContrastToggle";
import { LoadingScreen } from "./ui";

/** Header/footer shell for public reference pages when nobody is signed in. */
export function PublicShell() {
  return (
    <div className="app-shell public-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Runehall home">
          <img src="/rune.svg" alt="" />
          <span className="brand-word">
            Rune<span>hall</span>
          </span>
        </Link>
        <nav className="topnav" aria-label="Public reference">
          <NavLink
            to="/rules"
            aria-label="Rules"
            title="Rules"
            className={({ isActive }) => `topnav-link ${isActive ? "is-active" : ""}`}
          >
            <BookOpen size={16} />
            <span>Rules</span>
          </NavLink>
          <NavLink
            to="/automation"
            aria-label="Automation coverage"
            title="Automation coverage"
            className={({ isActive }) => `topnav-link ${isActive ? "is-active" : ""}`}
          >
            <Calculator size={16} />
            <span>Automation</span>
          </NavLink>
          <Link to="/demo" className="topnav-link public-shell-demo" aria-label="Demo" title="Demo">
            <LockKeyhole size={16} />
            <span>Demo</span>
          </Link>
        </nav>
        <div className="topbar-user public-shell-actions">
          <HighContrastToggle />
          <Link className="btn btn-ghost btn-sm" to="/login">
            Sign in
          </Link>
          <Link className="btn btn-primary btn-sm" to="/register" aria-label="Create account">
            <span className="public-action-long">Create account</span>
            <span className="public-action-short" aria-hidden="true">
              Join
            </span>
          </Link>
        </div>
      </header>
      <main className="app-main" id="main-content" tabIndex={-1}>
        <Suspense fallback={<LoadingScreen label="Opening this page." />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

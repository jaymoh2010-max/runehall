import { ShieldCheck } from "lucide-react";
import type { PrerequisiteOverrideSummary, ValidationIssue } from "../../../shared/types";

/**
 * Shared legality ledger shown in the builder review and on the sheet sidebar.
 * It surfaces unresolved builder checks and GM prerequisite overrides so both
 * sides of the table see the same record.
 */
export function LegalityLedger({
  issues,
  overrides,
}: {
  issues: ValidationIssue[];
  overrides: PrerequisiteOverrideSummary[];
}) {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  if (!errors.length && !warnings.length && !overrides.length) return null;
  return (
    <section
      className="pb-remember legality-ledger"
      aria-labelledby="legality-ledger-title"
      data-testid="legality-ledger"
    >
      <div className="pb-build-heading">
        <span id="legality-ledger-title">
          <ShieldCheck size={12} /> Rules ledger
        </span>
        <span className="pb-remember-count">{errors.length + warnings.length}</span>
      </div>
      <p className="pb-remember-intro">
        {errors.length
          ? `${errors.length} blocking issue${errors.length === 1 ? "" : "s"} still need attention.`
          : "No blocking builder issues."}{" "}
        {warnings.length
          ? `${warnings.length} item${warnings.length === 1 ? "" : "s"} to verify.`
          : ""}
      </p>
      <div className="pb-remember-list">
        {errors.slice(0, 8).map((issue, index) => (
          <article className="pb-remember-item" key={`ledger-error-${index}`}>
            <div className="pb-remember-head">
              <strong>Blocking issue</strong>
              <span className="pb-remember-source">Error</span>
            </div>
            <p>{issue.message}</p>
          </article>
        ))}
        {warnings.slice(0, 8).map((issue, index) => (
          <article className="pb-remember-item" key={`ledger-warning-${index}`}>
            <div className="pb-remember-head">
              <strong>Table check</strong>
              <span className="pb-remember-source">Warning</span>
            </div>
            <p>{issue.message}</p>
          </article>
        ))}
        {overrides.map((entry) => (
          <article className="pb-remember-item" key={`ledger-override-${entry.featId}`}>
            <div className="pb-remember-head">
              <strong>GM override: {entry.featName}</strong>
              <span className="pb-remember-source">{entry.active ? "Active" : "Stored"}</span>
            </div>
            <p>
              {entry.note || "No note recorded."}
              {entry.waived.length ? ` — waived: ${entry.waived.join("; ")}` : ""}
            </p>
          </article>
        ))}
      </div>
      {errors.length + warnings.length > 16 ? (
        <p className="tiny muted">Open the builder review for the full list.</p>
      ) : null}
    </section>
  );
}

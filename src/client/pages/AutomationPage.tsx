import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Calculator, Search } from "lucide-react";
import type { CompendiumEntry } from "../components/CompendiumDetail";
import type { Equipment, Feat } from "../../shared/types";
import {
  AUTOMATION_HINTS,
  automationForEquipment,
  automationForFeat,
  type AutomationLevel,
} from "../../shared/automation";
import { compendiumEntryPath } from "../../shared/compendium";
import { api } from "../api";
import {
  AutomationTag,
  Badge,
  EmptyState,
  ErrorState,
  Input,
  PageEyebrow,
  Spinner,
} from "../components/ui";

interface CoverageEntry {
  id: string;
  name: string;
  kind: "feat" | "equipment";
  category: string;
  level: number;
  automation: AutomationLevel;
  reason: string;
}

interface CoverageSummary {
  total: number;
  full: number;
  partial: number;
  manual: number;
  unknown: number;
  truncated: boolean;
  entries: CoverageEntry[];
}

interface CoverageResponse {
  feats: CoverageSummary;
  equipment: CoverageSummary;
}

type Kind = "feat" | "equipment";
type Filter = "all" | Exclude<AutomationLevel, "full">;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All gaps" },
  { id: "partial", label: "Partly automated" },
  { id: "manual", label: "Manual" },
  { id: "unknown", label: "Unknown" },
];

function entryKind(entryId: string): Kind | null {
  if (entryId.startsWith("feat:")) return "feat";
  if (entryId.startsWith("item:")) return "equipment";
  return null;
}

export function AutomationPage() {
  const [searchParams] = useSearchParams();
  const entryId = searchParams.get("entry") ?? "";
  const [coverage, setCoverage] = useState<CoverageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>(entryKind(entryId) ?? "feat");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [report, setReport] = useState<{
    name: string;
    level: AutomationLevel;
    reason: string;
    kind: Kind;
  } | null>(null);
  const [reportError, setReportError] = useState("");

  useEffect(() => {
    document.title = "Automation coverage · Runehall";
    let cancelled = false;
    setLoading(true);
    api<CoverageResponse>("/api/compendium/automation-coverage")
      .then((result) => {
        if (!cancelled) setCoverage(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load coverage.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!entryId) {
      setReport(null);
      setReportError("");
      return;
    }
    const reportKind = entryKind(entryId);
    if (!reportKind) {
      setReport(null);
      setReportError("Automation reports are available for feats and equipment.");
      return;
    }
    let cancelled = false;
    setReportError("");
    api<{ item: CompendiumEntry }>(`/api/compendium/entries/${encodeURIComponent(entryId)}`)
      .then((result) => {
        if (cancelled) return;
        const info =
          reportKind === "feat"
            ? automationForFeat(result.item as Feat)
            : automationForEquipment(result.item as Equipment);
        setReport({
          name: result.item.name,
          level: info.level,
          reason: info.reason,
          kind: reportKind,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setReport(null);
          setReportError(err instanceof Error ? err.message : "Could not load that entry.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entryId]);

  const summary = coverage ? (kind === "feat" ? coverage.feats : coverage.equipment) : null;
  const entries = useMemo(() => {
    if (!summary) return [];
    const search = query.trim().toLowerCase();
    return summary.entries.filter(
      (entry) =>
        (filter === "all" || entry.automation === filter) &&
        (!search || entry.name.toLowerCase().includes(search))
    );
  }, [filter, query, summary]);

  return (
    <div className="page automation-page">
      <div className="page-head">
        <div>
          <PageEyebrow>
            <Calculator size={12} /> Trust layer
          </PageEyebrow>
          <h1>Automation coverage</h1>
          <p className="sub">
            What Runehall applies automatically, what it applies partly, and what the table still
            tracks by hand. The sheet never claims more automation than it has.
          </p>
        </div>
        <div className="page-head-actions">
          <Link className="btn btn-secondary btn-md" to="/rules">
            Rules reference
          </Link>
        </div>
      </div>

      {report ? (
        <section className="card automation-report">
          <div className="row-between">
            <div>
              <PageEyebrow>Entry report</PageEyebrow>
              <h2>{report.name}</h2>
            </div>
            <AutomationTag level={report.level} />
          </div>
          <p className="muted">{report.reason}</p>
          <p className="tiny muted">{AUTOMATION_HINTS[report.level]}</p>
          <Link className="btn btn-secondary btn-sm" to={compendiumEntryPath(report.kind, entryId)}>
            Open the entry
          </Link>
        </section>
      ) : reportError ? (
        <div className="card automation-report">
          <p className="muted">{reportError}</p>
        </div>
      ) : null}

      {loading ? <Spinner label="Counting automation coverage…" /> : null}
      {!loading && error ? <ErrorState message={error} /> : null}
      {!loading && !error && !coverage ? (
        <EmptyState
          icon={<Calculator size={28} />}
          title="Coverage is unavailable"
          description="The compendium could not be read."
        />
      ) : null}

      {coverage && summary ? (
        <>
          <div className="automation-kind-tabs" role="tablist" aria-label="Coverage category">
            {(["feat", "equipment"] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={kind === id}
                className={kind === id ? "is-active" : ""}
                onClick={() => setKind(id)}
              >
                {id === "feat" ? "Feats" : "Equipment"}
                <span>{coverage[id === "feat" ? "feats" : "equipment"].total}</span>
              </button>
            ))}
          </div>

          <div className="automation-summary">
            <div className="automation-stat">
              <span>Total</span>
              <strong>{summary.total}</strong>
            </div>
            <div className="automation-stat is-full">
              <span>Automated</span>
              <strong>{summary.full}</strong>
            </div>
            <div className="automation-stat is-partial">
              <span>Partly</span>
              <strong>{summary.partial}</strong>
            </div>
            <div className="automation-stat is-manual">
              <span>Manual</span>
              <strong>{summary.manual}</strong>
            </div>
            <div className="automation-stat is-unknown">
              <span>Unknown</span>
              <strong>{summary.unknown}</strong>
            </div>
          </div>

          <div className="automation-toolbar">
            <div className="automation-filters">
              {FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={filter === entry.id ? "is-active" : ""}
                  onClick={() => setFilter(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <label className="automation-search">
              <Search size={14} />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`Filter ${kind === "feat" ? "feats" : "equipment"}…`}
                aria-label={`Filter ${kind === "feat" ? "feats" : "equipment"}`}
              />
            </label>
          </div>

          <div className="automation-list">
            {entries.length ? (
              entries.map((entry) => (
                <article className="automation-row" key={entry.id}>
                  <div>
                    <div className="automation-row-title">
                      <Link to={compendiumEntryPath(entry.kind, entry.id)}>{entry.name}</Link>
                      <Badge tone="neutral">Level {entry.level}</Badge>
                      <span className="tiny muted">{entry.category}</span>
                    </div>
                    <p>{entry.reason}</p>
                  </div>
                  <AutomationTag level={entry.automation} />
                </article>
              ))
            ) : (
              <EmptyState
                icon={<Search size={24} />}
                title="No entries match"
                description="Try a different filter or search term."
              />
            )}
          </div>
          {summary.truncated ? (
            <p className="tiny muted">
              Showing the first 300 gaps in this category. Use the Library filters for the rest.
            </p>
          ) : null}
          <p className="tiny muted">
            “No structured automation known” means the prose was not recognized; it does not mean
            the option is safe to ignore. Read the entry and use the Remember rail on the sheet.
          </p>
        </>
      ) : null}
    </div>
  );
}

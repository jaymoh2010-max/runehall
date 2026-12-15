import { useCallback, useEffect, useState } from "react";
import { Database, HardDrive, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Card, ErrorState, PageEyebrow, Spinner } from "../ui";

interface HealthResponse {
  ok: boolean;
  version: string;
  node: string;
  database: "ok" | "error";
  schemaVersion: number;
  compendium: "ok" | "missing";
  counts: { feats: number; monsters: number };
  uploads: { status: "ok" | "error"; error?: string };
  disk: { freeBytes: number | null; totalBytes: number | null };
  walBytes: number;
  sockets: number;
  pid: number;
  uptimeSeconds: number;
  backup: { lastAt: number; ageSeconds: number } | null;
  degraded: boolean;
  compendiumVersion: {
    generatedAt: string | null;
    sourceCommit: string | null;
    count: number | null;
  };
}

function bytes(value: number | null): string {
  if (value === null) return "unknown";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${Math.round(value / 1024 ** 2)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function age(seconds: number): string {
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

export function ServerHealthCard() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setHealth(await api<HealthResponse>("/api/admin/health"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read server health.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card className="admin-card server-health">
      <div className="row-between">
        <div>
          <PageEyebrow>Operations</PageEyebrow>
          <h2>Server health</h2>
          <p className="muted small">
            Running version, schema, storage, sockets, and the latest local backup.
          </p>
        </div>
        <Button
          size="sm"
          icon={<RefreshCw size={14} />}
          loading={loading}
          onClick={() => void load()}
        >
          Refresh
        </Button>
      </div>

      {loading && !health ? <Spinner label="Checking the server…" /> : null}
      {error && !health ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {health ? (
        <>
          <div className="server-health-badges">
            <Badge tone={health.ok && !health.degraded ? "green" : "gold"}>
              <ShieldCheck size={11} /> {health.ok && !health.degraded ? "Healthy" : "Degraded"}
            </Badge>
            <Badge tone={health.database === "ok" ? "green" : "violet"}>
              <Database size={11} /> Database {health.database}
            </Badge>
            <Badge tone={health.uploads.status === "ok" ? "green" : "violet"}>
              <Upload size={11} /> Uploads {health.uploads.status}
            </Badge>
            <Badge tone="neutral">
              <HardDrive size={11} /> {bytes(health.disk.freeBytes)} free
            </Badge>
          </div>

          <div className="server-health-grid">
            <div>
              <span>Version</span>
              <strong>{health.version}</strong>
            </div>
            <div>
              <span>Node</span>
              <strong>{health.node}</strong>
            </div>
            <div>
              <span>Schema</span>
              <strong>{health.schemaVersion}</strong>
            </div>
            <div>
              <span>Compendium</span>
              <strong>
                {health.compendium} · {health.counts.feats.toLocaleString()} feats
              </strong>
            </div>
            <div>
              <span>WAL</span>
              <strong>{bytes(health.walBytes)}</strong>
            </div>
            <div>
              <span>Sockets</span>
              <strong>{health.sockets}</strong>
            </div>
            <div>
              <span>Uptime</span>
              <strong>{age(health.uptimeSeconds).replace(" ago", "")}</strong>
            </div>
            <div>
              <span>Last backup</span>
              <strong>{health.backup ? age(health.backup.ageSeconds) : "none found"}</strong>
            </div>
          </div>

          <p className="tiny muted server-health-note">
            Backup policy: 14 daily local generations, one verified off-machine copy each week, and
            a restore drill before promotion. The latest local backup is{" "}
            {health.backup ? age(health.backup.ageSeconds) : "missing"}.
          </p>
          {health.uploads.error ? (
            <p className="tiny muted server-health-note">{health.uploads.error}</p>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

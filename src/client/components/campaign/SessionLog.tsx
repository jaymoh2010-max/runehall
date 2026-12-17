import { useState } from "react";
import { CalendarClock, Download, Play, Square } from "lucide-react";
import type { CampaignSession } from "../../../shared/types";
import { formatDate } from "../../api";
import { errorMessage, useToasts } from "../../stores";
import { Badge, Button, Card, EmptyState, PageEyebrow } from "../ui";

function formatDuration(startedAt: number, endedAt: number | null): string {
  if (!endedAt) return "In progress";
  const minutes = Math.max(0, Math.round((endedAt - startedAt) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function SessionLog({
  sessions,
  isGm,
  activeSession,
  onStart,
  onEnd,
  busy,
  campaignId,
  campaignName,
}: {
  sessions: CampaignSession[];
  isGm: boolean;
  activeSession: CampaignSession | null;
  onStart: () => void;
  onEnd: () => void;
  busy: boolean;
  campaignId?: string;
  campaignName?: string;
}) {
  const toast = useToasts((state) => state.push);
  const [exporting, setExporting] = useState(false);
  const history = sessions.filter((session) => session.status === "ended").reverse();
  const exportRecap = async () => {
    if (!campaignId || exporting) return;
    setExporting(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/recap`, {
        credentials: "include",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Could not export the recap.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${campaignName ? campaignName.replace(/[^a-z0-9-_ ]/gi, "").trim() || "campaign" : "campaign"}-recap.md`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="session-log" aria-labelledby="session-log-title">
      <div className="section-title">
        <div>
          <PageEyebrow>At the table</PageEyebrow>
          <h2 id="session-log-title">Session log</h2>
          <p>
            Start a session when the table sits down. Ending it writes the recap and keeps the
            campaign history together.
          </p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {campaignId ? (
            <Button
              variant="ghost"
              icon={<Download size={14} />}
              loading={exporting}
              onClick={() => void exportRecap()}
            >
              Export recap
            </Button>
          ) : null}
          {isGm ? (
            activeSession ? (
              <Button variant="gold" icon={<Square size={14} />} loading={busy} onClick={onEnd}>
                End session {activeSession.number}
              </Button>
            ) : (
              <Button variant="primary" icon={<Play size={14} />} loading={busy} onClick={onStart}>
                Start session
              </Button>
            )
          ) : null}
        </div>
      </div>

      {activeSession ? (
        <Card className="session-active">
          <div className="session-active-head">
            <Badge tone="green">Live</Badge>
            <strong>
              Session {activeSession.number}
              {activeSession.title && activeSession.title !== `Session ${activeSession.number}`
                ? ` · ${activeSession.title}`
                : ""}
            </strong>
            <span className="tiny muted">
              Started {formatDate(activeSession.startedAt)} ·{" "}
              {formatDuration(activeSession.startedAt, null)}
            </span>
          </div>
          <p className="tiny muted">
            Hero Points were restored to 1 when this session started. Grant levels from the party
            cards or the party button whenever the story calls for it.
          </p>
        </Card>
      ) : null}

      {history.length ? (
        <div className="session-history">
          {history.map((session) => (
            <article key={session.id} className="session-entry">
              <div className="session-entry-head">
                <span className="session-number">#{session.number}</span>
                <div className="grow">
                  <strong>{session.title || `Session ${session.number}`}</strong>
                  <p className="tiny muted">
                    {formatDate(session.startedAt)}
                    {session.endedAt
                      ? ` · ${formatDuration(session.startedAt, session.endedAt)}`
                      : " · In progress"}
                  </p>
                </div>
                {session.status === "active" ? <Badge tone="green">Live</Badge> : null}
              </div>
              {session.summary ? (
                <p className="session-summary">{session.summary}</p>
              ) : (
                <p className="tiny muted">No recap recorded.</p>
              )}
            </article>
          ))}
        </div>
      ) : !activeSession ? (
        <EmptyState
          icon={<CalendarClock size={28} />}
          title="No sessions logged yet"
          description={
            isGm
              ? "Start the first session when the table is ready."
              : "The GM can start a session when the table sits down."
          }
        />
      ) : null}
    </section>
  );
}

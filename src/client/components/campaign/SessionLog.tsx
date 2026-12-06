import { CalendarClock, Play, Square } from "lucide-react";
import type { CampaignSession } from "../../../shared/types";
import { formatDate } from "../../api";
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
}: {
  sessions: CampaignSession[];
  isGm: boolean;
  activeSession: CampaignSession | null;
  onStart: () => void;
  onEnd: () => void;
  busy: boolean;
}) {
  const history = sessions.filter((session) => session.status === "ended").reverse();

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

import { useState } from "react";
import { CalendarClock, CalendarPlus, Pencil } from "lucide-react";
import type { CampaignSchedule, RsvpStatus } from "../../../shared/types";
import { api } from "../../api";
import { errorMessage, useToasts } from "../../stores";
import { Button, Card, Field, Input, Modal, Textarea } from "../ui";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function toLocalInput(ms: number | null): string {
  if (!ms) return "";
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatWhen(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

function rsvpNames(schedule: CampaignSchedule, status: RsvpStatus): string {
  return schedule.rsvps
    .filter((entry) => entry.status === status)
    .map((entry) => entry.displayName)
    .join(", ");
}

export function SessionScheduleCard({
  campaignId,
  schedule,
  isGm,
  userId,
  onScheduleChange,
  compact = false,
}: {
  campaignId: string;
  schedule: CampaignSchedule;
  isGm: boolean;
  userId: string;
  onScheduleChange: (schedule: CampaignSchedule) => void;
  compact?: boolean;
}) {
  const toast = useToasts((state) => state.push);
  const [editing, setEditing] = useState(false);
  const [dateInput, setDateInput] = useState("");
  const [durationInput, setDurationInput] = useState("180");
  const [noteInput, setNoteInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [icsBusy, setIcsBusy] = useState(false);
  const [error, setError] = useState("");
  const myRsvp = schedule.rsvps.find((entry) => entry.userId === userId)?.status ?? null;

  const openEditor = () => {
    setDateInput(toLocalInput(schedule.nextSessionAt));
    setDurationInput(String(schedule.durationMinutes));
    setNoteInput(schedule.note);
    setError("");
    setEditing(true);
  };

  const saveSchedule = async () => {
    let nextSessionAt: number | null = null;
    if (dateInput.trim()) {
      const parsed = new Date(dateInput).getTime();
      if (!Number.isFinite(parsed)) {
        setError("Choose a valid date and time, or leave it blank to clear the schedule.");
        return;
      }
      nextSessionAt = parsed;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api<{ schedule: CampaignSchedule }>(
        `/api/campaigns/${campaignId}/schedule`,
        {
          method: "PUT",
          body: {
            nextSessionAt,
            durationMinutes: Number(durationInput) || 180,
            note: noteInput,
          },
        }
      );
      onScheduleChange(result.schedule);
      setEditing(false);
      toast(nextSessionAt ? "Next session scheduled." : "Next session cleared.", "success");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setRsvp = async (status: RsvpStatus) => {
    if (rsvpBusy) return;
    setRsvpBusy(true);
    try {
      const next = status === myRsvp ? null : status;
      const result = await api<{ schedule: CampaignSchedule }>(
        `/api/campaigns/${campaignId}/schedule/rsvp`,
        { method: "PUT", body: { status: next } }
      );
      onScheduleChange(result.schedule);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setRsvpBusy(false);
    }
  };

  const downloadIcs = async () => {
    if (icsBusy) return;
    setIcsBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/schedule.ics`, {
        credentials: "include",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Could not download the calendar file.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "next-session.ics";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setIcsBusy(false);
    }
  };

  const counts = (["yes", "maybe", "no"] as const)
    .map((status) => {
      const names = rsvpNames(schedule, status);
      return names
        ? `${status === "yes" ? "Yes" : status === "maybe" ? "Maybe" : "No"}: ${names}`
        : null;
    })
    .filter(Boolean);

  return (
    <Card className={`session-schedule-card ${compact ? "is-compact" : ""}`}>
      <div className="session-schedule-head">
        <div>
          <span className="session-schedule-kicker">
            <CalendarClock size={13} /> Next session
          </span>
          {schedule.nextSessionAt ? (
            <>
              <strong className="session-schedule-when">
                {formatWhen(schedule.nextSessionAt)}
              </strong>
              <p className="tiny muted">
                About {schedule.durationMinutes} minutes
                {schedule.note ? ` - ${schedule.note}` : ""}
              </p>
            </>
          ) : (
            <p className="tiny muted">No next session scheduled yet.</p>
          )}
        </div>
        {isGm ? (
          <Button
            size="sm"
            variant="secondary"
            icon={schedule.nextSessionAt ? <Pencil size={13} /> : <CalendarPlus size={13} />}
            onClick={openEditor}
          >
            {schedule.nextSessionAt ? "Edit schedule" : "Schedule next session"}
          </Button>
        ) : null}
      </div>
      {schedule.nextSessionAt ? (
        <>
          <div className="session-schedule-controls">
            <Button
              size="sm"
              variant="ghost"
              icon={<CalendarPlus size={13} />}
              loading={icsBusy}
              onClick={() => void downloadIcs()}
            >
              Add to calendar (.ics)
            </Button>
            <div className="segmented" role="group" aria-label="RSVP for next session">
              {(["yes", "maybe", "no"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  className={myRsvp === status ? "is-active" : ""}
                  aria-pressed={myRsvp === status}
                  disabled={rsvpBusy}
                  onClick={() => void setRsvp(status)}
                >
                  {status === "yes" ? "Yes" : status === "maybe" ? "Maybe" : "No"}
                </button>
              ))}
            </div>
          </div>
          <p className="tiny muted session-rsvp-summary">
            {counts.length ? counts.join(" | ") : "No RSVPs yet."}
          </p>
        </>
      ) : null}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title="Next session"
        subtitle="Schedule the next get-together for your table. Players can RSVP and add it to their calendar."
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void saveSchedule()}>
              Save schedule
            </Button>
          </>
        }
      >
        <div className="stack">
          {error ? <div className="auth-error">{error}</div> : null}
          <Field label="Date and time" hint="Leave blank to clear the scheduled session.">
            <Input
              type="datetime-local"
              value={dateInput}
              onChange={(event) => setDateInput(event.target.value)}
            />
          </Field>
          <Field label="Duration (minutes)">
            <Input
              type="number"
              min={15}
              max={720}
              value={durationInput}
              onChange={(event) => setDurationInput(event.target.value)}
            />
          </Field>
          <Field label="Note for players" hint="Optional. Location, setup, or what to bring.">
            <Textarea
              rows={3}
              value={noteInput}
              maxLength={500}
              onChange={(event) => setNoteInput(event.target.value)}
            />
          </Field>
        </div>
      </Modal>
    </Card>
  );
}

import { useEffect, useState } from "react";
import { HeartHandshake } from "lucide-react";
import { Button, Field, Modal, Textarea } from "../ui";

const STORAGE_PREFIX = "runehall:safety:v1:";

/**
 * Minimal, browser-local safety space. Nothing typed here is sent to the
 * server, broadcast, or included in exports.
 */
export function SafetyPanel({
  campaignId,
  campaignName,
  buttonClassName = "pb-button",
}: {
  campaignId: string;
  campaignName: string;
  buttonClassName?: string;
}) {
  const storageKey = `${STORAGE_PREFIX}${campaignId}`;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [paused, setPaused] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? "null") as {
        note?: unknown;
        paused?: unknown;
      } | null;
      setNote(typeof raw?.note === "string" ? raw.note : "");
      setPaused(raw?.paused === true);
    } catch {
      setNote("");
      setPaused(false);
    }
    setSaved(false);
  }, [open, storageKey]);

  const save = (nextNote: string, nextPaused: boolean) => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ note: nextNote.slice(0, 4000), paused: nextPaused, updatedAt: Date.now() })
      );
    } catch {
      // Local storage may be disabled; the panel still works for this visit.
    }
    setNote(nextNote.slice(0, 4000));
    setPaused(nextPaused);
    setSaved(true);
  };

  const clear = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage restrictions.
    }
    setNote("");
    setPaused(false);
    setSaved(true);
  };

  return (
    <>
      <button type="button" className={buttonClassName} onClick={() => setOpen(true)}>
        <HeartHandshake size={14} /> Safety
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Safety tools (local only)"
        subtitle="Private to this browser. Nothing here is sent to the server or other players."
        footer={
          <>
            <span className="tiny muted">{saved ? "Saved on this device." : ""}</span>
            <Button variant="ghost" onClick={clear}>
              Clear local note
            </Button>
            <Button variant="primary" onClick={() => save(note, paused)}>
              Save locally
            </Button>
          </>
        }
      >
        <div className="safety-panel stack">
          <p className="small muted">
            Use this space for boundaries, a pause reminder, or a private note to yourself for{" "}
            <strong>{campaignName}</strong>. It is stored only in this browser and is never
            uploaded, synced, exported, or shown to the table.
          </p>
          <label className="safety-pause-toggle">
            <input
              type="checkbox"
              checked={paused}
              onChange={(event) => {
                setPaused(event.target.checked);
                setSaved(false);
              }}
            />
            <span>
              <strong>I need to pause or step away</strong>
              <span className="tiny muted">
                This is a local reminder only; the table is not notified. Say so in chat when you
                are ready.
              </span>
            </span>
          </label>
          <Field
            label="Private local note"
            hint="Optional. Stays in this browser's local storage for this campaign."
          >
            <Textarea
              rows={6}
              maxLength={4000}
              value={note}
              placeholder="e.g. Pause if torture comes up; check in with me before NPC betrayal scenes."
              onChange={(event) => {
                setNote(event.target.value);
                setSaved(false);
              }}
            />
          </Field>
        </div>
      </Modal>
    </>
  );
}

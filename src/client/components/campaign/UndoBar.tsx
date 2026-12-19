import { useEffect, useRef, useState } from "react";
import { Undo2, X } from "lucide-react";
import { getSocket } from "../../socket";
import { useToasts } from "../../stores";
import { Button } from "../ui";

/** True for keyboard targets that own their own Ctrl+Z (text editing). */
export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return Boolean(
    (target as Element).closest(
      "input, textarea, select, [contenteditable='true'], [role='dialog']"
    )
  );
}

/** Ctrl+Z / Cmd+Z without Shift (Shift is the platform redo chord). */
export function isUndoChord(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "z"
  );
}

/**
 * One-step undo banner for the GM. The server keeps a single session-local
 * snapshot per campaign and broadcasts its label to the GM room. Ctrl+Z (or
 * Cmd+Z) triggers it while focus is outside text fields and dialogs.
 */
export function UndoBar({
  campaignId,
  label,
  onClear,
}: {
  campaignId: string;
  label: string | null;
  onClear: () => void;
}) {
  const toast = useToasts((state) => state.push);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const run = () => {
    if (!label || busyRef.current) return;
    if (!getSocket().connected) {
      toast("Reconnect before undoing a table action.", "error");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    getSocket().emit("campaign:undo", { campaignId }, (result) => {
      busyRef.current = false;
      setBusy(false);
      if (result?.ok) {
        toast(`Undid ${label}.`, "success");
      } else {
        toast(result?.error ?? "Could not undo that action.", "error");
      }
      onClear();
    });
  };
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!label) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isUndoChord(event)) return;
      if (isTextEditingTarget(event.target)) return;
      if (document.querySelector(".modal-backdrop")) return;
      event.preventDefault();
      runRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [label]);

  if (!label) return null;

  return (
    <div className="undo-bar" role="status" aria-live="polite">
      <span className="undo-bar-label">
        <Undo2 size={15} />
        Last action: <strong>{label}</strong>
      </span>
      <div className="undo-bar-actions">
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={run}
          title="Undo (Ctrl+Z)"
          aria-keyshortcuts="Control+Z Meta+Z"
        >
          Undo
        </Button>
        <button type="button" className="icon-button" aria-label="Dismiss undo" onClick={onClear}>
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

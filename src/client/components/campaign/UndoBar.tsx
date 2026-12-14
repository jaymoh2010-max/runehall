import { useState } from "react";
import { Undo2, X } from "lucide-react";
import { getSocket } from "../../socket";
import { useToasts } from "../../stores";
import { Button } from "../ui";

/**
 * One-step undo banner for the GM. The server keeps a single session-local
 * snapshot per campaign and broadcasts its label to the GM room.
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
  if (!label) return null;

  const run = () => {
    if (!getSocket().connected) {
      toast("Reconnect before undoing a table action.", "error");
      return;
    }
    setBusy(true);
    getSocket().emit("campaign:undo", { campaignId }, (result) => {
      setBusy(false);
      if (result?.ok) {
        toast(`Undid ${label}.`, "success");
      } else {
        toast(result?.error ?? "Could not undo that action.", "error");
      }
      onClear();
    });
  };

  return (
    <div className="undo-bar" role="status" aria-live="polite">
      <span className="undo-bar-label">
        <Undo2 size={15} />
        Last action: <strong>{label}</strong>
      </span>
      <div className="undo-bar-actions">
        <Button size="sm" variant="secondary" loading={busy} onClick={run}>
          Undo
        </Button>
        <button type="button" className="icon-button" aria-label="Dismiss undo" onClick={onClear}>
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

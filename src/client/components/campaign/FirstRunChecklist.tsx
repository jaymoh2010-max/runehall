import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { firstRunSteps, type FirstRunAction, type FirstRunInput } from "../../firstRun";
import { Button, IconButton } from "../ui";

interface FirstRunChecklistProps {
  campaignId: string;
  data: FirstRunInput;
  onInvite: () => void;
  onCreateCharacter: () => void;
  onOpenTable: () => void;
  onOpenJournal: () => void;
}

const ACTIONS: Record<FirstRunAction, keyof Omit<FirstRunChecklistProps, "campaignId" | "data">> = {
  invite: "onInvite",
  character: "onCreateCharacter",
  table: "onOpenTable",
  journal: "onOpenJournal",
};

export function FirstRunChecklist({
  campaignId,
  data,
  onInvite,
  onCreateCharacter,
  onOpenTable,
  onOpenJournal,
}: FirstRunChecklistProps) {
  const steps = useMemo(() => firstRunSteps(data), [data]);
  const done = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);
  const storageKey = `runehall.firstRun.${campaignId}`;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setDismissed(false);
    }
  }, [storageKey]);

  if (dismissed || !next) return null;

  const handlers = { onInvite, onCreateCharacter, onOpenTable, onOpenJournal };
  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // Dismissal is a convenience; private browsing may block storage.
    }
  };

  return (
    <section
      className="dashboard-first-run card campaign-first-run"
      aria-labelledby="first-run-title"
    >
      <div className="row-between wrap">
        <div>
          <span className="field-label">Getting started</span>
          <h3 id="first-run-title">
            {done} of {steps.length} steps ready
          </h3>
          <p className="tiny muted">
            {next.label} · {next.description}
          </p>
        </div>
        <div className="row">
          <Button size="sm" variant="secondary" onClick={handlers[ACTIONS[next.id]]}>
            {next.actionLabel}
          </Button>
          <IconButton label="Dismiss setup checklist" onClick={dismiss}>
            <X size={15} />
          </IconButton>
        </div>
      </div>
    </section>
  );
}

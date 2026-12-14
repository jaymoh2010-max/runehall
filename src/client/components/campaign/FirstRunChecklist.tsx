import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, X } from "lucide-react";
import {
  firstRunComplete,
  firstRunSteps,
  type FirstRunAction,
  type FirstRunInput,
} from "../../firstRun";
import { Button, IconButton, ProgressBar } from "../ui";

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
  const complete = firstRunComplete(steps);
  const storageKey = `runehall.firstRun.${campaignId}`;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setDismissed(false);
    }
  }, [storageKey]);

  if (dismissed || complete) return null;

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
      <div className="row-between">
        <div>
          <span className="field-label">Getting started</span>
          <h3 id="first-run-title">
            {done} of {steps.length} steps ready
          </h3>
          <p className="tiny muted">Set the table up once, then invite everyone in.</p>
        </div>
        <IconButton label="Dismiss setup checklist" onClick={dismiss}>
          <X size={15} />
        </IconButton>
      </div>
      <ProgressBar value={done} max={steps.length} />
      <div className="dashboard-setup-list">
        {steps.map((step) => (
          <div key={step.id} className={`dashboard-setup-step ${step.done ? "is-done" : ""}`}>
            <span className="dashboard-setup-check">
              {step.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
            </span>
            <span className="grow">
              <strong>{step.label}</strong>
              <small>{step.description}</small>
            </span>
            {!step.done ? (
              <Button size="sm" variant="secondary" onClick={handlers[ACTIONS[step.id]]}>
                {step.actionLabel}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

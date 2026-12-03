import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Dices } from "lucide-react";
import type { RollResult } from "../../shared/types";
import { DEGREE_LABELS } from "../../shared/dice";

const ROLL_MS = 760;
const HOLD_MS = 1550;
const FADE_MS = 240;

function degreeTone(result: RollResult): string {
  if (result.degree === "critical-success" || result.degree === "success") return "is-success";
  if (result.degree === "failure" || result.degree === "critical-failure") return "is-failure";
  return "is-neutral";
}

function dieClass(sides: number): string {
  if (sides === 20) return "is-d20";
  if (sides >= 10) return "is-large";
  return "";
}

function randomFace(sides: number, seed: number): number {
  return ((seed * 7 + 3) % sides) + 1;
}

export function DiceRollOverlay({
  roll,
  roller,
  onDone,
}: {
  roll: RollResult;
  roller?: string;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<"rolling" | "result">("rolling");
  const [leaving, setLeaving] = useState(false);
  const [tick, setTick] = useState(0);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rollMs = reduced ? 0 : ROLL_MS;
    const holdMs = reduced ? 1800 : HOLD_MS;
    if (reduced) setPhase("result");
    const resultTimer = window.setTimeout(() => setPhase("result"), rollMs);
    const leaveTimer = window.setTimeout(() => setLeaving(true), rollMs + holdMs);
    const doneTimer = window.setTimeout(() => onDoneRef.current(), rollMs + holdMs + FADE_MS);
    return () => {
      window.clearTimeout(resultTimer);
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  useEffect(() => {
    if (phase !== "rolling") return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 55);
    return () => window.clearInterval(timer);
  }, [phase]);

  const terms = roll.terms;
  const settled = phase === "result";

  return createPortal(
    <div
      className={`dice-roll-overlay${leaving ? " is-leaving" : ""}`}
      onClick={() => onDoneRef.current()}
    >
      <div
        className="dice-roll-window"
        role="dialog"
        aria-label={`${roll.label || "Dice"} roll`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dice-roll-head">
          <div>
            <span className="dice-roll-kicker">{roller ? `${roller} rolls` : "Dice roll"}</span>
            <strong>{roll.label || "Dice"}</strong>
          </div>
          <span className="dice-roll-formula">{roll.formula}</span>
        </div>

        <div className={`dice-roll-stage${settled ? " is-settled" : ""}`}>
          {terms.length ? (
            terms.map((term, termIndex) => (
              <div className="dice-roll-group" key={`${term.sides}-${termIndex}`}>
                <div className="dice-roll-dice">
                  {term.results.slice(0, 16).map((value, dieIndex) => (
                    <span
                      key={dieIndex}
                      className={`dice-face ${dieClass(term.sides)}`}
                      style={{ animationDelay: `${(dieIndex % 5) * 18}ms` }}
                    >
                      {settled
                        ? value
                        : randomFace(term.sides, tick + termIndex * 11 + dieIndex * 5)}
                    </span>
                  ))}
                  {term.results.length > 16 ? (
                    <span className="dice-more">+{term.results.length - 16}</span>
                  ) : null}
                </div>
                <span className="dice-roll-group-label">
                  {term.count}d{term.sides}
                </span>
              </div>
            ))
          ) : (
            <div className="dice-roll-group">
              <div className="dice-roll-dice">
                <span className={`dice-face is-d20${settled ? "" : " is-rolling"}`}>
                  {settled ? <Dices size={26} /> : randomFace(20, tick)}
                </span>
              </div>
            </div>
          )}
        </div>

        <div
          className={`dice-roll-total ${degreeTone(roll)}`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <span>
            {settled ? (roll.dc !== null ? `DC ${roll.dc}` : "Total") : "Rolling the bones…"}
          </span>
          <strong>{settled ? roll.total : "—"}</strong>
          {settled && roll.degree ? (
            <em>
              {DEGREE_LABELS[roll.degree]}
              {roll.degreeUpgraded ? " · upgraded" : ""}
            </em>
          ) : null}
        </div>

        {settled && roll.breakdown ? <p className="dice-roll-breakdown">{roll.breakdown}</p> : null}
      </div>
    </div>,
    document.body
  );
}

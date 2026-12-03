import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Dices, X } from "lucide-react";
import type { RollResult } from "../../shared/types";
import { DEGREE_LABELS } from "../../shared/dice";
import { dieKeptFlags } from "./table/rollHelpers";

const ROLL_MS = 900;
const HOLD_MS = 3550;
const FADE_MS = 300;

function degreeTone(result: RollResult): string {
  if (result.degree === "critical-success" || result.degree === "success") return "is-success";
  if (result.degree === "failure" || result.degree === "critical-failure") return "is-failure";
  return "is-neutral";
}

function randomFace(sides: number, seed: number): number {
  return ((seed * 7 + 3) % sides) + 1;
}

function hash(value: number): number {
  const x = Math.sin(value * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function diePoints(sides: number): string {
  switch (sides) {
    case 4:
      return "50,5 95,92 5,92";
    case 8:
      return "50,2 95,50 50,98 5,50";
    case 10:
      return "50,2 89,35 74,94 26,94 11,35";
    case 12:
      return "50,2 94,36 78,95 22,95 6,36";
    default:
      return "50,2 92,26 92,74 50,98 8,74 8,26";
  }
}

function pipPositions(value: number): [number, number][] {
  switch (value) {
    case 1:
      return [[50, 50]];
    case 2:
      return [
        [31, 31],
        [69, 69],
      ];
    case 3:
      return [
        [31, 31],
        [50, 50],
        [69, 69],
      ];
    case 4:
      return [
        [31, 31],
        [69, 31],
        [31, 69],
        [69, 69],
      ];
    case 5:
      return [
        [31, 31],
        [69, 31],
        [50, 50],
        [31, 69],
        [69, 69],
      ];
    default:
      return [
        [31, 27],
        [69, 27],
        [31, 50],
        [69, 50],
        [31, 73],
        [69, 73],
      ];
  }
}

function DieShape({
  sides,
  value,
  gradientId,
}: {
  sides: number;
  value: number;
  gradientId: string;
}) {
  if (sides === 6) {
    return (
      <svg viewBox="0 0 100 100" className="dice-shape" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#55565a" />
            <stop offset="0.45" stopColor="#2a2b2f" />
            <stop offset="1" stopColor="#111216" />
          </linearGradient>
        </defs>
        <rect
          x="7"
          y="7"
          width="86"
          height="86"
          rx="13"
          fill={`url(#${gradientId})`}
          stroke="rgba(238, 215, 173, 0.55)"
          strokeWidth="2"
        />
        <rect
          x="14"
          y="14"
          width="72"
          height="72"
          rx="8"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
        />
        <g fill="#f5e8ce">
          {pipPositions(value).map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="7" />
          ))}
        </g>
        <ellipse cx="34" cy="23" rx="19" ry="8" fill="rgba(255,255,255,0.09)" />
      </svg>
    );
  }

  const points = diePoints(sides);
  const textY = sides === 4 ? 69 : sides === 20 ? 55 : 57;
  return (
    <svg viewBox="0 0 100 100" className="dice-shape" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#5c5d60" />
          <stop offset="0.38" stopColor="#303136" />
          <stop offset="1" stopColor="#0f1013" />
        </linearGradient>
      </defs>
      <polygon
        points={points}
        fill={`url(#${gradientId})`}
        stroke="rgba(238, 215, 173, 0.6)"
        strokeWidth="2"
      />
      {sides === 20 ? (
        <g stroke="rgba(238, 215, 173, 0.18)" strokeWidth="1">
          <path d="M50 2 L50 50 L92 26 M50 50 L92 74 M50 50 L50 98 M50 50 L8 74 M50 50 L8 26 M50 2 L22 32 L8 26 M50 2 L78 32 L92 26 M92 26 L78 68 L92 74 M8 26 L22 68 L8 74 M50 98 L78 68 L92 74 M50 98 L22 68 L8 74" />
          <polygon points="50,15 78,32 78,68 50,85 22,68 22,32" fill="none" />
        </g>
      ) : sides === 8 || sides === 10 || sides === 12 ? (
        <g stroke="rgba(238, 215, 173, 0.16)" strokeWidth="1">
          <path d="M50 2 L50 50 L95 50 M50 50 L50 98 M50 50 L5 50" />
        </g>
      ) : (
        <polygon points="50,32 72,70 28,70" fill="none" stroke="rgba(238, 215, 173, 0.16)" />
      )}
      <ellipse
        cx="35"
        cy="24"
        rx="19"
        ry="8"
        fill="rgba(255,255,255,0.11)"
        transform="rotate(-24 35 24)"
      />
      <text x="50" y={textY} textAnchor="middle" className="die-number">
        {value}
      </text>
    </svg>
  );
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
  const reduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState<"rolling" | "result">(reduced ? "result" : "rolling");
  const [leaving, setLeaving] = useState(false);
  const [tick, setTick] = useState(0);
  const onDoneRef = useRef(onDone);
  const dialogRef = useRef<HTMLDivElement>(null);
  const gradientRoot = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  // The overlay is a real modal surface: move focus in, keep Tab inside, and
  // give focus back to the table when the roll is dismissed.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDoneRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialogRef.current?.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, []);

  useEffect(() => {
    const rollMs = reduced ? 0 : ROLL_MS;
    const holdMs = reduced ? 3800 : HOLD_MS;
    const resultTimer = window.setTimeout(() => setPhase("result"), rollMs);
    const leaveTimer = window.setTimeout(() => setLeaving(true), rollMs + holdMs);
    const doneTimer = window.setTimeout(() => onDoneRef.current(), rollMs + holdMs + FADE_MS);
    return () => {
      window.clearTimeout(resultTimer);
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [reduced]);

  useEffect(() => {
    if (phase !== "rolling") return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 55);
    return () => window.clearInterval(timer);
  }, [phase]);

  const settled = phase === "result";
  const dice = roll.terms.flatMap((term, termIndex) => {
    const kept = dieKeptFlags(term);
    return term.results.map((value, dieIndex) => ({
      key: `${termIndex}-${dieIndex}`,
      sides: term.sides,
      value,
      seed: termIndex * 17 + dieIndex * 5 + 1,
      dropped: !kept[dieIndex],
    }));
  });
  const visibleDice = dice.slice(0, 16);
  const hiddenDice = dice.length - visibleDice.length;
  const baseSize =
    visibleDice.length === 1
      ? 84
      : visibleDice.length === 2
        ? 66
        : visibleDice.length > 12
          ? 36
          : visibleDice.length > 8
            ? 42
            : visibleDice.length > 6
              ? 50
              : visibleDice.length > 4
                ? 54
                : 60;

  return createPortal(
    <div className={`dice-roll-overlay${leaving ? " is-leaving" : ""}`}>
      <div
        className={`dice-roll-tray${settled ? " is-settled" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${roll.label || "Dice"} roll`}
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="dice-roll-head">
          <span className="dice-roll-kicker">
            {roller ? (
              <>
                <strong>{roller}</strong> rolls
              </>
            ) : (
              "Dice roll"
            )}
          </span>
          <button
            type="button"
            className="dice-roll-close"
            aria-label="Dismiss roll"
            onClick={() => onDoneRef.current()}
          >
            <X size={14} />
          </button>
        </div>

        <div className="dice-roll-stage">
          <div
            className={`dice-roll-total ${settled ? degreeTone(roll) : "is-neutral"}`}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span>{settled ? (roll.dc !== null ? `DC ${roll.dc}` : "Total") : "Rolling"}</span>
            {settled ? <strong>{roll.total}</strong> : null}
          </div>

          <div className="dice-roll-dice">
            {visibleDice.length ? (
              visibleDice.map((die, index) => {
                const size = baseSize + (die.sides === 20 ? 10 : die.sides >= 10 ? 2 : 0);
                const drift = Math.round((hash(die.seed) - 0.5) * 90);
                const spin = Math.round((hash(die.seed + 3) - 0.5) * 540);
                const tilt = Math.round((hash(die.seed + 7) - 0.5) * 8);
                const delay = Math.round(hash(die.seed + 11) * 90);
                const duration = 720 + Math.round(hash(die.seed + 13) * 160);
                const style = {
                  width: size,
                  height: size,
                  "--drift": `${drift}px`,
                  "--spin": `${spin}deg`,
                  "--tilt": `${tilt}deg`,
                  "--delay": `${delay}ms`,
                  "--dur": `${duration}ms`,
                } as CSSProperties;
                return (
                  <span
                    className={`dice-roll-die${die.dropped ? " is-dropped" : ""}`}
                    key={die.key}
                    style={style}
                    title={die.dropped ? `${die.value} (dropped)` : `${die.value}`}
                  >
                    <DieShape
                      sides={die.sides}
                      value={
                        settled ? die.value : randomFace(die.sides, tick + die.seed + index * 3)
                      }
                      gradientId={`dice-grad-${gradientRoot}-${index}`}
                    />
                  </span>
                );
              })
            ) : (
              <span className="dice-roll-die dice-roll-die-empty">
                <Dices size={28} />
              </span>
            )}
            {hiddenDice > 0 ? <span className="dice-roll-more">+{hiddenDice}</span> : null}
          </div>
        </div>

        <div className={`dice-roll-caption ${degreeTone(roll)}`}>
          <div>
            <strong>{roll.label || "Dice"}</strong>
            <span>{roll.formula}</span>
          </div>
          {settled && roll.degree ? (
            <em>
              {DEGREE_LABELS[roll.degree]}
              {roll.degreeUpgraded ? " · upgraded" : ""}
            </em>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

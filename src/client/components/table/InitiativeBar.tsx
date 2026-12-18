import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Dices,
  Plus,
  RefreshCw,
  SkipForward,
  Swords,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { InitiativeEntry } from "../../../shared/types";
import { Button, IconButton } from "../ui";

function InitiativeScore({
  entry,
  onSetValue,
}: {
  entry: InitiativeEntry;
  onSetValue: (entryId: string, value: number) => void;
}) {
  const [value, setValue] = useState(String(entry.initiative));

  useEffect(() => {
    setValue(String(entry.initiative));
  }, [entry.initiative]);

  const commit = () => {
    const parsed = Math.round(Number(value) || 0);
    setValue(String(parsed));
    if (parsed !== entry.initiative) onSetValue(entry.id, parsed);
  };

  return (
    <input
      className="core-initiative-score"
      type="number"
      value={value}
      aria-label={`Initiative for ${entry.name}`}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function InitiativeBar({
  entries,
  round,
  turnIndex,
  isGm,
  myUserId,
  onStartCombat,
  onSubmitInitiative,
  onBeginCombat,
  onEndTurn,
  onUndoTurn,
  canUndoTurn,
  undoTurnLabel,
  undoTurnKind,
  onResolveStart,
  onEndCombat,
  onRoll,
  onEndRound,
  onRemove,
  onReroll,
  onMove,
  onSetValue,
  onAddManual,
  onSetTurn,
  readOnly = false,
}: {
  entries: InitiativeEntry[];
  round: number;
  turnIndex: number;
  isGm: boolean;
  myUserId: string;
  onStartCombat: () => void;
  onSubmitInitiative: (entryId: string) => void;
  onBeginCombat: () => void;
  onEndTurn: () => void;
  onUndoTurn: () => void;
  canUndoTurn: boolean;
  undoTurnLabel: string | null;
  undoTurnKind: "turn" | "round" | null;
  onResolveStart: (entryId: string, choice: "heroic-recovery" | "recovery-check") => void;
  onEndCombat: () => void;
  onRoll: () => void;
  onEndRound: () => void;
  onRemove: (entryId: string) => void;
  onReroll: (entryId: string) => void;
  onMove: (entryId: string, direction: -1 | 1) => void;
  onSetValue: (entryId: string, value: number) => void;
  onAddManual: (name: string, value: number) => void;
  onSetTurn: (index: number) => void;
  readOnly?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualValue, setManualValue] = useState("10");
  const [endingTurn, setEndingTurn] = useState(false);
  const endingTurnRef = useRef(false);
  const [resolvingStart, setResolvingStart] = useState(false);
  const resolvingStartRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const setup = round === 0;
  const idle = !setup && entries.length === 0;
  const active = setup ? null : (entries[turnIndex] ?? null);
  const isMyTurn = !isGm && !readOnly && active?.ownerId === myUserId;
  const activeIndex = active ? entries.findIndex((entry) => entry.id === active.id) : -1;
  const pendingEntries = entries.filter((entry) => entry.pending);
  const myPendingEntries = pendingEntries.filter((entry) => entry.ownerId === myUserId);
  const canEndTurn = Boolean(
    !readOnly && active && !active.pendingStart && (isGm || active.ownerId === myUserId)
  );
  const canResolveStart = Boolean(
    !readOnly && active?.pendingStart && (isGm || active.ownerId === myUserId)
  );

  // Re-enable the controls when the authoritative turn changes. A short
  // timeout also recovers them if the socket update never arrives.
  useEffect(() => {
    endingTurnRef.current = false;
    setEndingTurn(false);
    resolvingStartRef.current = false;
    setResolvingStart(false);
  }, [turnIndex, round, active?.id, active?.pendingStart]);

  useEffect(() => {
    if (!resolvingStart) return;
    const timer = window.setTimeout(() => {
      resolvingStartRef.current = false;
      setResolvingStart(false);
    }, 3_000);
    return () => window.clearTimeout(timer);
  }, [resolvingStart]);

  useEffect(() => {
    if (!endingTurn) return;
    const timer = window.setTimeout(() => {
      endingTurnRef.current = false;
      setEndingTurn(false);
    }, 3_000);
    return () => window.clearTimeout(timer);
  }, [endingTurn]);

  const requestEndTurn = () => {
    if (endingTurnRef.current) return;
    endingTurnRef.current = true;
    setEndingTurn(true);
    onEndTurn();
  };

  const requestStartChoice = (choice: "heroic-recovery" | "recovery-check") => {
    if (!active || resolvingStartRef.current) return;
    resolvingStartRef.current = true;
    setResolvingStart(true);
    onResolveStart(active.id, choice);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const submitManual = () => {
    const name = manualName.trim();
    if (!name) return;
    onAddManual(name, Math.round(Number(manualValue) || 0));
    setManualName("");
    setManualValue("10");
    setAdding(false);
    setMenuOpen(false);
  };

  if (idle && !isGm) return null;

  return (
    <div className={`initiative-bar core-initiative${idle ? " is-idle" : ""}`}>
      <div className="initiative-round-block">
        {!idle ? (
          <div className="initiative-round">
            <Swords size={15} />
            <div>
              <span className="tiny muted">{setup ? "Combat" : "Round"}</span>
              <strong>{setup ? "Setup" : round}</strong>
            </div>
          </div>
        ) : null}
        <div className="initiative-meta">
          {active ? (
            <span className="core-initiative-current tiny muted" title="Current combatant">
              {isMyTurn ? "Your turn:" : "Current:"} <strong>{active.name}</strong>
              {active.ownerId ? null : <span className="initiative-npc-badge">NPC</span>}
            </span>
          ) : null}
          {!isGm && !readOnly ? (
            <span className="sr-only" role="status">
              {isMyTurn && active ? `Round ${round}. Your turn: ${active.name}.` : ""}
            </span>
          ) : null}
          {canEndTurn ? (
            <Button
              size="sm"
              variant="primary"
              icon={<SkipForward size={14} />}
              onClick={requestEndTurn}
              disabled={endingTurn}
              aria-busy={endingTurn}
            >
              End turn
            </Button>
          ) : null}
          {isGm ? (
            <div className="initiative-gm-menu" ref={menuRef}>
              <Button
                size="sm"
                variant="secondary"
                icon={<Dices size={14} />}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((current) => !current)}
              >
                GM
              </Button>
              {menuOpen ? (
                <div
                  className="initiative-gm-menu-popover"
                  role="menu"
                  aria-label="GM initiative controls"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onStartCombat();
                    }}
                  >
                    <Swords size={14} />
                    <span>Start combat</span>
                  </button>
                  {setup ? (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!entries.length}
                      onClick={() => {
                        setMenuOpen(false);
                        onBeginCombat();
                      }}
                    >
                      <SkipForward size={14} />
                      <span>Begin combat</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onRoll();
                      }}
                    >
                      <Dices size={14} />
                      <span>Roll initiative</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setAdding((current) => !current)}
                  >
                    <Plus size={14} />
                    <span>{adding ? "Cancel add" : "Add combatant"}</span>
                  </button>
                  {adding ? (
                    <form
                      className="initiative-gm-add"
                      onSubmit={(event) => {
                        event.preventDefault();
                        submitManual();
                      }}
                    >
                      <input
                        autoFocus
                        value={manualName}
                        placeholder="Combatant name"
                        aria-label="Combatant name"
                        onChange={(event) => setManualName(event.target.value)}
                      />
                      <div className="initiative-gm-add-row">
                        <input
                          type="number"
                          value={manualValue}
                          aria-label="Initiative total"
                          onChange={(event) => setManualValue(event.target.value)}
                        />
                        <Button size="sm" type="submit" variant="primary">
                          Add
                        </Button>
                      </div>
                    </form>
                  ) : null}
                  {!setup ? (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!entries.length || Boolean(active?.pendingStart)}
                      onClick={() => {
                        setMenuOpen(false);
                        onEndRound();
                      }}
                    >
                      <SkipForward size={14} />
                      <span>End round (start round {round + 1})</span>
                    </button>
                  ) : null}
                  {!setup ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="initiative-undo-turn"
                      disabled={!canUndoTurn}
                      title={
                        canUndoTurn
                          ? "Restore HP, conditions, and the turn marker from before the last advance"
                          : "No turn is available to undo"
                      }
                      onClick={() => {
                        setMenuOpen(false);
                        onUndoTurn();
                      }}
                    >
                      <Undo2 size={14} />
                      <span>
                        Undo {undoTurnKind === "round" ? "end round" : "end turn"}
                        {undoTurnLabel ? ` · ${undoTurnLabel}` : ""}
                      </span>
                    </button>
                  ) : null}
                  {active ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={activeIndex <= 0}
                        onClick={() => {
                          onMove(active.id, -1);
                          setMenuOpen(false);
                        }}
                      >
                        <ArrowUp size={14} />
                        <span>Move {active.name} earlier</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={activeIndex < 0 || activeIndex >= entries.length - 1}
                        onClick={() => {
                          onMove(active.id, 1);
                          setMenuOpen(false);
                        }}
                      >
                        <ArrowDown size={14} />
                        <span>Move {active.name} later</span>
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!entries.length && !setup}
                    onClick={() => {
                      setMenuOpen(false);
                      onEndCombat();
                    }}
                  >
                    <Trash2 size={14} />
                    <span>End combat</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {active?.pendingStart && canResolveStart ? (
        <div className="initiative-start-choice" role="alert">
          <div className="initiative-start-copy">
            <strong>{active.name} is dying.</strong>
            <span>
              Heroic Recovery is available, or roll a recovery check (DC{" "}
              {active.pendingStart.recoveryDc}).
            </span>
          </div>
          <div className="initiative-start-actions">
            <Button
              size="sm"
              variant="primary"
              disabled={resolvingStart}
              onClick={() => requestStartChoice("heroic-recovery")}
            >
              Heroic Recovery ({active.pendingStart.heroPoints} Hero Point
              {active.pendingStart.heroPoints === 1 ? "" : "s"})
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<Dices size={14} />}
              disabled={resolvingStart}
              onClick={() => requestStartChoice("recovery-check")}
            >
              Roll recovery check
            </Button>
          </div>
        </div>
      ) : active?.pendingStart ? (
        <div className="initiative-start-wait tiny muted">
          Waiting for {active.name}&apos;s start-of-turn choice.
        </div>
      ) : null}

      {setup ? (
        <div className="combat-setup-bar">
          <div className="combat-setup-copy">
            <strong>Combat setup</strong>
            <span>
              {pendingEntries.length
                ? `Waiting for ${pendingEntries.length} initiative roll${
                    pendingEntries.length === 1 ? "" : "s"
                  }.`
                : "All initiative rolled. Begin when ready."}
            </span>
          </div>
          <div className="combat-setup-actions">
            {myPendingEntries.map((entry) => (
              <Button
                key={entry.id}
                size="sm"
                variant="primary"
                icon={<Dices size={14} />}
                onClick={() => onSubmitInitiative(entry.id)}
                disabled={readOnly}
              >
                Roll {entry.name}
              </Button>
            ))}
            {isGm ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<SkipForward size={14} />}
                disabled={!entries.length}
                onClick={onBeginCombat}
              >
                Begin combat
              </Button>
            ) : null}
            {!isGm && !myPendingEntries.length ? (
              <span className="tiny muted">Waiting for the GM to begin.</span>
            ) : null}
          </div>
        </div>
      ) : null}

      {!idle ? (
        <div className="initiative-track" aria-label="Initiative order">
          {entries.length ? (
            entries.map((entry, index) => (
              <div
                key={entry.id}
                className={`initiative-chip core-initiative-row ${
                  !setup && index === turnIndex ? "is-active" : ""
                }`}
              >
                {isGm ? (
                  <button
                    type="button"
                    className="initiative-order"
                    title={`Set ${entry.name} as the active combatant`}
                    onClick={() => onSetTurn(index)}
                  >
                    {index + 1}
                  </button>
                ) : (
                  <span className="initiative-order">{index + 1}</span>
                )}
                <span className="initiative-color" style={{ background: entry.color }} />
                <span className="initiative-name">{entry.name}</span>
                {entry.pending ? (
                  <span className="initiative-pending">Pending</span>
                ) : isGm ? (
                  <InitiativeScore entry={entry} onSetValue={onSetValue} />
                ) : (
                  <strong>{entry.initiative}</strong>
                )}
                {isGm ? (
                  <span className="core-initiative-actions">
                    <IconButton
                      label={`Reroll initiative for ${entry.name}`}
                      onClick={() => onReroll(entry.id)}
                    >
                      <RefreshCw size={12} />
                    </IconButton>
                    <IconButton
                      label={`Remove ${entry.name} from initiative`}
                      onClick={() => onRemove(entry.id)}
                    >
                      <X size={12} />
                    </IconButton>
                  </span>
                ) : null}
              </div>
            ))
          ) : (
            <span className="initiative-empty tiny muted">
              No combatants yet. Place tokens, then start combat.
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

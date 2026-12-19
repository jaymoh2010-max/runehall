import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Dices,
  Hourglass,
  PauseCircle,
  Plus,
  RefreshCw,
  SkipForward,
  Square,
  Swords,
  Undo2,
  X,
} from "lucide-react";
import type { InitiativeEntry } from "../../../shared/types";
import { Button, IconButton } from "../ui";

/** DOM id of the initiative bar, so the toolbar can jump focus to it. */
export const INITIATIVE_BAR_ID = "vtt-initiative-bar";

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

interface CombatMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  title?: string;
  /** Open the add-combatant popover instead of running an action. */
  opensAddForm?: boolean;
}

interface CombatMenuSection {
  key: string;
  label: string;
  danger?: boolean;
  items: CombatMenuItem[];
}

/**
 * The GM's combat menu: grouped turn, roster, and destructive actions, with
 * menu keyboard navigation. Adding a combatant opens a separate popover so
 * the form never lives inside the `role="menu"` element.
 */
function CombatMenu({
  sections,
  onAddManual,
}: {
  sections: CombatMenuSection[];
  onAddManual: (name: string, value: number) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualValue, setManualValue] = useState("10");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeAll = (restoreFocus: boolean) => {
    setMenuOpen(false);
    setAdding(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!menuOpen && !adding) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
        setAdding(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Mark Escape handled so the table does not also clear tools or fullscreen.
      event.preventDefault();
      setMenuOpen(false);
      setAdding(false);
      triggerRef.current?.focus();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen, adding]);

  const menuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']:not(:disabled)") ?? []
    );

  // Move focus into the menu when it opens, like a native menu button.
  useEffect(() => {
    if (menuOpen) menuItems()[0]?.focus();
  }, [menuOpen]);

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = menuItems();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
    else if (event.key === "ArrowUp")
      next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Tab") {
      setMenuOpen(false);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };

  const submitManual = () => {
    const name = manualName.trim();
    if (!name) return;
    onAddManual(name, Math.round(Number(manualValue) || 0));
    setManualName("");
    setManualValue("10");
    closeAll(true);
  };

  return (
    <div className="initiative-gm-menu" ref={wrapperRef}>
      <Button
        ref={triggerRef}
        size="sm"
        variant="secondary"
        icon={<Swords size={14} />}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          setAdding(false);
          setMenuOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !menuOpen) {
            event.preventDefault();
            setAdding(false);
            setMenuOpen(true);
          }
        }}
      >
        Combat
        <ChevronDown size={12} className="initiative-gm-menu-caret" aria-hidden="true" />
      </Button>
      {menuOpen ? (
        <div
          ref={menuRef}
          className="initiative-gm-menu-popover"
          role="menu"
          aria-label="Combat controls"
          onKeyDown={onMenuKeyDown}
        >
          {sections.map((section) => (
            <div
              key={section.key}
              role="group"
              aria-label={section.label}
              className={`initiative-menu-section${section.danger ? " is-danger" : ""}`}
            >
              <div className="initiative-menu-label" aria-hidden="true">
                {section.label}
              </div>
              {section.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    // Return focus to the trigger first so a confirm dialog
                    // opened by this item restores focus somewhere sensible.
                    triggerRef.current?.focus();
                    setMenuOpen(false);
                    if (item.opensAddForm) setAdding(true);
                    else item.onSelect?.();
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {adding ? (
        <div className="initiative-gm-add-popover" role="dialog" aria-label="Add combatant">
          <form
            className="initiative-gm-add"
            onSubmit={(event) => {
              event.preventDefault();
              submitManual();
            }}
          >
            <strong className="initiative-gm-add-title">Add combatant</strong>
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
              <Button size="sm" type="button" variant="ghost" onClick={() => closeAll(true)}>
                Cancel
              </Button>
              <Button size="sm" type="submit" variant="primary" disabled={!manualName.trim()}>
                Add
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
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
  onDelay,
  onReturnFromDelay,
  onSetReadied,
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
  /** PF2e Delay for the active combatant. */
  onDelay?: (entryId: string) => void;
  /** Return a delayed combatant right after the current creature. */
  onReturnFromDelay?: (entryId: string) => void;
  /** Mark or clear a readied action. */
  onSetReadied?: (entryId: string, readied: boolean) => void;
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
  const [endingTurn, setEndingTurn] = useState(false);
  const endingTurnRef = useRef(false);
  const [resolvingStart, setResolvingStart] = useState(false);
  const resolvingStartRef = useRef(false);
  const setup = round === 0;
  const idle = !setup && entries.length === 0;
  const inCombat = !setup && !idle;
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
  const undoAction = undoTurnKind === "round" ? "end round" : "end turn";
  const undoLabel = canUndoTurn
    ? `Undo ${undoAction}${undoTurnLabel ? ` · ${undoTurnLabel}` : ""}`
    : "Undo (nothing to undo)";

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

  if (idle && !isGm) return null;

  const addItem: CombatMenuItem = {
    key: "add",
    label: "Add combatant…",
    icon: <Plus size={14} />,
    opensAddForm: true,
  };

  const sections: CombatMenuSection[] = [];
  if (idle) {
    sections.push({
      key: "start",
      label: "Start",
      items: [
        {
          key: "start-combat",
          label: "Start combat",
          icon: <Swords size={14} />,
          title: "Call for initiative from the party and the scene's tokens",
          onSelect: onStartCombat,
        },
        {
          key: "roll",
          label: "Roll initiative",
          icon: <Dices size={14} />,
          title: "Roll initiative for every token on the scene and start round 1",
          onSelect: onRoll,
        },
        addItem,
      ],
    });
  } else {
    if (inCombat) {
      sections.push({
        key: "turn",
        label: "Turn",
        items: [
          {
            key: "end-round",
            label: `End round (start round ${round + 1})`,
            icon: <SkipForward size={14} />,
            disabled: Boolean(active?.pendingStart),
            onSelect: onEndRound,
          },
          ...(active
            ? [
                {
                  key: "earlier",
                  label: `Move ${active.name} earlier`,
                  icon: <ArrowUp size={14} />,
                  disabled: activeIndex <= 0,
                  onSelect: () => onMove(active.id, -1),
                },
                {
                  key: "later",
                  label: `Move ${active.name} later`,
                  icon: <ArrowDown size={14} />,
                  disabled: activeIndex < 0 || activeIndex >= entries.length - 1,
                  onSelect: () => onMove(active.id, 1),
                },
              ]
            : []),
        ],
      });
    }
    sections.push({ key: "roster", label: "Roster", items: [addItem] });
    sections.push({
      key: "danger",
      label: "Danger zone",
      danger: true,
      items: [
        ...(inCombat
          ? [
              {
                key: "reroll-all",
                label: "Re-roll all initiative",
                icon: <Dices size={14} />,
                onSelect: onRoll,
              },
            ]
          : []),
        {
          key: "restart",
          label: "Restart combat",
          icon: <RefreshCw size={14} />,
          title: "Replace the current order and call for initiative again",
          onSelect: onStartCombat,
        },
        {
          key: "end-combat",
          label: "End combat",
          icon: <Square size={14} />,
          onSelect: onEndCombat,
        },
      ],
    });
  }

  return (
    <div
      id={INITIATIVE_BAR_ID}
      tabIndex={-1}
      role="region"
      aria-label="Initiative"
      className={`initiative-bar core-initiative${idle ? " is-idle" : ""}`}
    >
      <div className="initiative-turn-controls" role="group" aria-label="Turn controls">
        {!idle ? (
          <div className="initiative-round">
            <Swords size={15} aria-hidden="true" />
            <div>
              <span className="tiny muted">{setup ? "Combat" : "Round"}</span>
              <strong>{setup ? "Setup" : round}</strong>
            </div>
          </div>
        ) : null}
        {!isGm && !readOnly ? (
          <span className="sr-only" role="status">
            {isMyTurn && active ? `Round ${round}. Your turn: ${active.name}.` : ""}
          </span>
        ) : null}
        {isGm && inCombat ? (
          <Button
            size="sm"
            variant="ghost"
            className="initiative-undo-turn"
            icon={<Undo2 size={14} />}
            disabled={!canUndoTurn}
            aria-label={undoLabel}
            title={
              canUndoTurn
                ? `${undoLabel}. Restores HP, conditions, and the turn marker.`
                : "No turn is available to undo"
            }
            onClick={onUndoTurn}
          >
            Undo
          </Button>
        ) : null}
        {isMyTurn ? <span className="initiative-your-turn">Your turn</span> : null}
        {canEndTurn && active ? (
          <Button
            size="sm"
            variant="primary"
            className="initiative-next-turn"
            icon={<SkipForward size={14} />}
            onClick={requestEndTurn}
            disabled={endingTurn}
            aria-busy={endingTurn}
            title={isGm ? `End ${active.name}'s turn` : "End your turn"}
          >
            {isGm ? "Next turn" : "End turn"}
          </Button>
        ) : null}
        {canEndTurn && active && onSetReadied ? (
          <Button
            size="sm"
            variant={active.readied ? "secondary" : "ghost"}
            className="initiative-ready"
            icon={<Hourglass size={14} />}
            aria-pressed={Boolean(active.readied)}
            onClick={() => onSetReadied(active.id, !active.readied)}
            title="Mark a readied action (2 actions). It stays until this creature's next turn starts; the GM decides when the trigger happens."
          >
            {active.readied ? "Readied" : "Ready"}
          </Button>
        ) : null}
        {canEndTurn && active && onDelay && entries.length > 1 ? (
          <Button
            size="sm"
            variant="ghost"
            className="initiative-delay"
            icon={<PauseCircle size={14} />}
            disabled={endingTurn}
            onClick={() => {
              if (endingTurnRef.current) return;
              endingTurnRef.current = true;
              setEndingTurn(true);
              onDelay(active.id);
            }}
            title={`Delay: ${isGm ? active.name : "you"} leave the order and can return after any later creature's turn`}
          >
            Delay
          </Button>
        ) : null}
        {isGm ? <CombatMenu sections={sections} onAddManual={onAddManual} /> : null}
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
                variant={pendingEntries.length ? "secondary" : "primary"}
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
                aria-current={!setup && index === turnIndex ? "true" : undefined}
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
                {entry.delayed ? (
                  <span className="initiative-flag is-delayed" title="Delaying">
                    Delayed
                  </span>
                ) : null}
                {entry.readied ? (
                  <span className="initiative-flag is-readied" title="Has a readied action">
                    Readied
                  </span>
                ) : null}
                {entry.delayed &&
                !readOnly &&
                onReturnFromDelay &&
                (isGm || entry.ownerId === myUserId) &&
                index !== turnIndex ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="initiative-return"
                    onClick={() => onReturnFromDelay(entry.id)}
                    title={`Return ${entry.name} to act right after ${active?.name ?? "the current creature"}`}
                  >
                    Return
                  </Button>
                ) : null}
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

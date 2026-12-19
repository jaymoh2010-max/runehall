import type { InitiativeEntry, RollResult } from "./types";
import { rollFormula, signed } from "./dice";
import { conditionBaseName, conditionNumericValue } from "./tokens";

export const ACTIONS_PER_TURN = 3;
export const REACTIONS_PER_ROUND = 1;

/** The condition fields needed to derive a creature's action allowance. */
export interface ActionEconomyCondition {
  name: string;
  value?: number | null;
  duration?: number | null;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, number));
}

/**
 * PF2e actions at the start of a turn:
 * - 3 base actions.
 * - Quickened grants 1 extra action (once per turn).
 * - Slowed X removes X actions.
 * - Stunned X removes X actions; stunned overrides slowed, so the larger of
 *   the two values applies rather than stacking.
 * A stunned condition with a duration but no value removes all actions.
 */
export function actionsPerTurnFor(conditions: readonly ActionEconomyCondition[] = []): number {
  let quickened = false;
  let slowed = 0;
  let stunned = 0;
  let stunnedWithoutValue = false;
  for (const condition of conditions) {
    const name = conditionBaseName(condition.name);
    if (name === "quickened") {
      quickened = true;
    } else if (name === "slowed") {
      slowed = Math.max(slowed, Math.max(1, conditionNumericValue(condition) ?? 1));
    } else if (name === "stunned") {
      const value = conditionNumericValue(condition);
      if (value === null) stunnedWithoutValue = true;
      else stunned = Math.max(stunned, value);
    }
  }
  if (stunnedWithoutValue) return 0;
  return Math.max(0, ACTIONS_PER_TURN + (quickened ? 1 : 0) - Math.max(slowed, stunned));
}

/** Keep a persisted initiative entry's per-turn action economy inside the rules. */
export function normalizeInitiativeResources(
  entry: InitiativeEntry,
  conditions: readonly ActionEconomyCondition[] = []
): InitiativeEntry {
  const actionAllowance = actionsPerTurnFor(conditions);
  return {
    ...entry,
    actionsUsed: clampInt(entry.actionsUsed, 0, 0, actionAllowance),
    reactionsUsed: clampInt(entry.reactionsUsed, 0, 0, REACTIONS_PER_ROUND),
  };
}

export function setInitiativeActions(
  entries: InitiativeEntry[],
  entryId: string,
  actionsUsed: number,
  conditions: readonly ActionEconomyCondition[] = []
): InitiativeEntry[] {
  const actionAllowance = actionsPerTurnFor(conditions);
  return entries.map((entry) =>
    entry.id === entryId
      ? {
          ...entry,
          actionsUsed: clampInt(actionsUsed, 0, 0, actionAllowance),
        }
      : entry
  );
}

export function setInitiativeReaction(
  entries: InitiativeEntry[],
  entryId: string,
  reactionsUsed: number
): InitiativeEntry[] {
  return entries.map((entry) =>
    entry.id === entryId
      ? {
          ...entry,
          reactionsUsed: clampInt(reactionsUsed, 0, 0, REACTIONS_PER_ROUND),
        }
      : entry
  );
}

/** A creature's actions and reaction refresh when its own turn begins. */
export function refreshInitiativeTurn(entry: InitiativeEntry): InitiativeEntry {
  return { ...entry, actionsUsed: 0, reactionsUsed: 0 };
}

/**
 * PF2e: when a creature's initiative ties a foe's, the adversary acts first.
 * Unowned entries (GM-run creatures) are treated as the party's adversaries;
 * entries owned by a player (heroes, companions) sort after them on a tie.
 */
function tieSide(entry: InitiativeEntry): number {
  return entry.ownerId ? 1 : 0;
}

export function compareInitiative(a: InitiativeEntry, b: InitiativeEntry): number {
  return (
    b.initiative - a.initiative ||
    (a.tieBreak ?? 0) - (b.tieBreak ?? 0) ||
    tieSide(a) - tieSide(b) ||
    (b.perception ?? 0) - (a.perception ?? 0) ||
    a.name.localeCompare(b.name)
  );
}

export function sortInitiativeEntries(entries: InitiativeEntry[]): InitiativeEntry[] {
  return [...entries].sort(compareInitiative);
}

/**
 * Roll a pending initiative entry as a full `1d20+bonus` check so the result
 * carries the same breakdown as any other roll and can be posted as a roll
 * card. Returns the resolved entry without mutating the input.
 */
export function rollInitiativeForEntry(
  entry: InitiativeEntry,
  bonus: number,
  rng?: () => number
): { entry: InitiativeEntry; roll: RollResult } {
  const safeBonus = Number.isFinite(bonus) ? Math.round(bonus) : 0;
  const roll = rollFormula(`1d20${signed(safeBonus)}`, {
    label: `Initiative (${entry.name})`.slice(0, 120),
    ...(rng ? { rng } : {}),
  });
  return {
    entry: {
      ...entry,
      perception: safeBonus,
      initiative: roll.total,
      pending: false,
    },
    roll,
  };
}

/**
 * Keep initiative chips in step with token and group renames. Group entries
 * keep their "×N" suffix; renaming one member must not relabel the whole group.
 */
export function renameInitiativeEntries(
  entries: InitiativeEntry[],
  change: {
    tokenId: string;
    name?: string | null;
    groupId?: string | null;
    groupName?: string | null;
  }
): InitiativeEntry[] {
  const groupName = change.groupName?.trim() ?? "";
  const tokenName = change.name?.trim() ?? "";
  return entries.map((entry) => {
    if (change.groupId && entry.groupId === change.groupId) {
      const suffix = entry.name.match(/ ×\d+$/)?.[0] ?? "";
      if (suffix) {
        if (!groupName) return entry;
        const nextName = `${groupName}${suffix}`.slice(0, 80);
        return nextName === entry.name ? entry : { ...entry, name: nextName };
      }
      const nextName = (groupName || tokenName).slice(0, 80);
      return nextName && nextName !== entry.name ? { ...entry, name: nextName } : entry;
    }
    if (change.tokenId && entry.tokenId === change.tokenId && tokenName) {
      const nextName = tokenName.slice(0, 80);
      return nextName !== entry.name ? { ...entry, name: nextName } : entry;
    }
    return entry;
  });
}

/**
 * Remove hidden combatants from the player-facing initiative order without
 * leaking their names. If the hidden combatant is active, the player view has
 * no active index (-1) so a different visible combatant is not mistaken for
 * the current turn.
 */
export function filterInitiativeForPlayers(
  entries: InitiativeEntry[],
  hiddenTokenIds: ReadonlySet<string>,
  turnIndex: number,
  hiddenSceneIds: ReadonlySet<string> = new Set()
): { entries: InitiativeEntry[]; turnIndex: number } {
  const visible = entries.filter(
    (entry) =>
      (!entry.tokenId || !hiddenTokenIds.has(entry.tokenId)) &&
      (!entry.sceneId || !hiddenSceneIds.has(entry.sceneId))
  );
  const activeEntryId = entries[turnIndex]?.id;
  if (!activeEntryId) return { entries: visible, turnIndex: 0 };
  return {
    entries: visible,
    turnIndex: visible.findIndex((entry) => entry.id === activeEntryId),
  };
}

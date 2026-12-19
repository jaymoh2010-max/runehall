import { describe, expect, it } from "vitest";
import type { InitiativeEntry } from "../src/shared/types";
import {
  actionsPerTurnFor,
  filterInitiativeForPlayers,
  normalizeInitiativeResources,
  refreshInitiativeTurn,
  renameInitiativeEntries,
  rollInitiativeForEntry,
  setInitiativeActions,
  setInitiativeReaction,
  sortInitiativeEntries,
} from "../src/shared/initiative";

function entry(
  name: string,
  initiative: number,
  tieBreak?: number,
  perception?: number
): InitiativeEntry {
  return {
    id: name,
    tokenId: null,
    name,
    initiative,
    color: "#fff",
    ownerId: null,
    sceneId: null,
    tieBreak,
    perception,
  };
}

describe("initiative ordering", () => {
  it("sorts by initiative, then explicit tie break, then name", () => {
    const sorted = sortInitiativeEntries([
      entry("B", 15),
      entry("A", 15),
      entry("C", 20),
      entry("D", 15, -1),
    ]);
    expect(sorted.map((item) => item.name)).toEqual(["C", "D", "A", "B"]);
  });

  it("uses Perception as the default tie break", () => {
    const sorted = sortInitiativeEntries([entry("Lower", 15, 0, 2), entry("Higher", 15, 0, 7)]);
    expect(sorted.map((item) => item.name)).toEqual(["Higher", "Lower"]);
  });

  it("puts foes ahead of player-owned combatants on a tie, before Perception", () => {
    const hero = { ...entry("Hero", 15, 0, 12), ownerId: "user_1" };
    const goblin = entry("Goblin", 15, 0, 2);
    const fast = { ...entry("Fast hero", 18, 0, 1), ownerId: "user_2" };
    const sorted = sortInitiativeEntries([hero, goblin, fast]);
    expect(sorted.map((item) => item.name)).toEqual(["Fast hero", "Goblin", "Hero"]);
  });

  it("still honors a manual tie break over the foes-first default", () => {
    const hero = { ...entry("Hero", 15, -1), ownerId: "user_1" };
    const goblin = entry("Goblin", 15, 0);
    expect(sortInitiativeEntries([goblin, hero]).map((item) => item.name)).toEqual([
      "Hero",
      "Goblin",
    ]);
  });
});

describe("prompted initiative rolls", () => {
  it("rolls a full d20 check so the result can be shown as a roll card", () => {
    const pending: InitiativeEntry = { ...entry("Valeros", 0, undefined, 0), pending: true };
    const { entry: rolled, roll } = rollInitiativeForEntry(pending, 7, () => 0.5);

    expect(roll.formula).toBe("1d20+7");
    expect(roll.label).toBe("Initiative (Valeros)");
    expect(roll.d20).toBeGreaterThanOrEqual(1);
    expect(roll.d20).toBeLessThanOrEqual(20);
    expect(roll.total).toBe((roll.d20 ?? 0) + 7);
    expect(roll.breakdown).toContain("7");
    expect(roll.terms.length).toBeGreaterThan(0);

    expect(rolled.initiative).toBe(roll.total);
    expect(rolled.perception).toBe(7);
    expect(rolled.pending).toBe(false);
    expect(pending.pending).toBe(true);
  });

  it("formats negative initiative bonuses", () => {
    const { roll } = rollInitiativeForEntry(entry("Goblin", 0), -2, () => 0);
    expect(roll.formula).toBe("1d20-2");
    expect(roll.total).toBe((roll.d20 ?? 0) - 2);
  });
});

describe("initiative chip renames", () => {
  it("renames a token entry without touching the rest of the order", () => {
    const target = { ...entry("Old name", 20), tokenId: "tok_1" };
    const other = { ...entry("Other", 15), tokenId: "tok_2" };
    const renamed = renameInitiativeEntries([target, other], {
      tokenId: "tok_1",
      name: "New name",
    });
    expect(renamed.map((item) => item.name)).toEqual(["New name", "Other"]);
  });

  it("keeps a group's ×N suffix when its shared label changes", () => {
    const target = {
      ...entry("Guard ×3", 20),
      tokenId: "tok_1",
      groupId: "grp_1",
      groupName: "Guard",
    };
    const renamed = renameInitiativeEntries([target], {
      tokenId: "tok_1",
      name: "Guard 1",
      groupId: "grp_1",
      groupName: "Iron Guard",
    });
    expect(renamed[0]?.name).toBe("Iron Guard ×3");
  });

  it("does not relabel a group when only one member is renamed", () => {
    const target = {
      ...entry("Guard ×3", 20),
      tokenId: "tok_1",
      groupId: "grp_1",
      groupName: "Guard",
    };
    const renamed = renameInitiativeEntries([target], {
      tokenId: "tok_1",
      name: "Guard 1",
      groupId: "grp_1",
    });
    expect(renamed[0]?.name).toBe("Guard ×3");
  });
});

describe("action economy", () => {
  it("derives the action allowance from quickened, slowed, and stunned", () => {
    expect(actionsPerTurnFor()).toBe(3);
    expect(actionsPerTurnFor([{ name: "Quickened" }])).toBe(4);
    expect(actionsPerTurnFor([{ name: "Slowed", value: 1 }])).toBe(2);
    expect(actionsPerTurnFor([{ name: "Slowed", value: 2 }])).toBe(1);
    expect(actionsPerTurnFor([{ name: "Stunned", value: 2 }])).toBe(1);
    // Stunned overrides slowed: use the higher penalty once, not both.
    expect(
      actionsPerTurnFor([
        { name: "Stunned", value: 1 },
        { name: "Slowed", value: 2 },
      ])
    ).toBe(1);
    expect(actionsPerTurnFor([{ name: "Quickened" }, { name: "Slowed", value: 2 }])).toBe(2);
    // A stunned condition tracked only by duration removes all actions.
    expect(actionsPerTurnFor([{ name: "Stunned", value: null }])).toBe(0);
    // Legacy trailing-number names still parse.
    expect(actionsPerTurnFor([{ name: "Slowed 2" }])).toBe(1);
  });

  it("clamps persisted actions and reactions to the PF2e limits", () => {
    const normalized = normalizeInitiativeResources({
      ...entry("Hero", 20),
      actionsUsed: 99,
      reactionsUsed: -4,
    });
    expect(normalized.actionsUsed).toBe(3);
    expect(normalized.reactionsUsed).toBe(0);
  });

  it("applies the condition-derived allowance when normalizing and setting actions", () => {
    const quickened = normalizeInitiativeResources({ ...entry("Hero", 20), actionsUsed: 4 }, [
      { name: "Quickened" },
    ]);
    expect(quickened.actionsUsed).toBe(4);
    const slowed = normalizeInitiativeResources({ ...entry("Hero", 20), actionsUsed: 3 }, [
      { name: "Slowed", value: 2 },
    ]);
    expect(slowed.actionsUsed).toBe(1);

    const hero = { ...entry("Hero", 20), actionsUsed: 0 };
    const next = setInitiativeActions([hero], hero.id, 4, [{ name: "Quickened" }]);
    expect(next[0].actionsUsed).toBe(4);
  });

  it("sets one entry's actions without touching its neighbours", () => {
    const hero = { ...entry("Hero", 20), actionsUsed: 0 };
    const other = { ...entry("Other", 15), actionsUsed: 2 };
    const next = setInitiativeActions([hero, other], hero.id, 2);
    expect(next[0].actionsUsed).toBe(2);
    expect(next[1].actionsUsed).toBe(2);
  });

  it("sets a reaction and refreshes both resources at turn start", () => {
    const spent = setInitiativeReaction(
      [{ ...entry("Hero", 20), actionsUsed: 2, reactionsUsed: 0 }],
      "Hero",
      1
    )[0];
    expect(spent.reactionsUsed).toBe(1);
    const refreshed = refreshInitiativeTurn(spent);
    expect(refreshed.actionsUsed).toBe(0);
    expect(refreshed.reactionsUsed).toBe(0);
  });
});

describe("player-facing initiative", () => {
  it("removes hidden entries and clears the active index when the active combatant is hidden", () => {
    const visible = { ...entry("Visible", 20), tokenId: "tok_visible" };
    const hidden = { ...entry("Lurker", 15), tokenId: "tok_hidden" };
    const result = filterInitiativeForPlayers([visible, hidden], new Set(["tok_hidden"]), 1);
    expect(result.entries.map((item) => item.name)).toEqual(["Visible"]);
    expect(result.turnIndex).toBe(-1);
  });

  it("keeps the active index when the active combatant is visible", () => {
    const active = { ...entry("Active", 20), tokenId: "tok_active" };
    const hidden = { ...entry("Lurker", 15), tokenId: "tok_hidden" };
    const result = filterInitiativeForPlayers([active, hidden], new Set(["tok_hidden"]), 0);
    expect(result.entries.map((item) => item.name)).toEqual(["Active"]);
    expect(result.turnIndex).toBe(0);
  });

  it("keeps the active index when the active entry is visible", () => {
    const first = { ...entry("First", 20), tokenId: "tok_first" };
    const second = { ...entry("Second", 15), tokenId: "tok_second" };
    const result = filterInitiativeForPlayers([first, second], new Set(), 1);
    expect(result.entries.map((item) => item.name)).toEqual(["First", "Second"]);
    expect(result.turnIndex).toBe(1);
  });
});

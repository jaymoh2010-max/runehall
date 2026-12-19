import { describe, expect, it } from "vitest";
import { normalizeCharacterDraft } from "../src/shared/rules";
import type { CharacterContext, DerivedCharacter, Spell } from "../src/shared/types";
import {
  addConditionEntry,
  conditionTakesValue,
  contextSignature,
  pipTarget,
  spellSlotRows,
  stepConditionValue,
} from "../src/client/components/play/phoneSheet";
import {
  castChoiceFromValue,
  castOptionValue,
  sheetSpellEntries,
} from "../src/client/components/sheet/sheetSpells";

function spell(id: string, name: string, rank: number): Spell {
  return {
    id,
    name,
    type: "spell",
    rank,
    traditions: ["arcane"],
    rarity: "common",
    traits: rank === 0 ? ["cantrip"] : [],
    actionType: "action",
    actions: "2",
    range: "",
    area: "",
    targets: "",
    duration: "",
    cost: "",
    requirements: "",
    defense: null,
    damage: null,
    damageText: "",
    heightening: null,
    description: "",
  } as unknown as Spell;
}

describe("phone sheet conditions", () => {
  it("knows which conditions take a value", () => {
    expect(conditionTakesValue("Frightened")).toBe(true);
    expect(conditionTakesValue(" drained ")).toBe(true);
    expect(conditionTakesValue("Prone")).toBe(false);
  });

  it("steps a valued condition and removes it at 0", () => {
    const start = [
      { name: "Frightened", value: 1, duration: null },
      { name: "Prone", value: null, duration: null },
    ];
    const raised = stepConditionValue(start, 0, 1);
    expect(raised[0]).toMatchObject({ name: "Frightened", value: 2 });
    const cleared = stepConditionValue(start, 0, -1);
    expect(cleared).toEqual([{ name: "Prone", value: null, duration: null }]);
    expect(stepConditionValue(start, 5, 1)).toBe(start);
  });

  it("adds conditions with a value only when PF2e gives them one, replacing duplicates", () => {
    const withSick = addConditionEntry([], "Sickened", 2);
    expect(withSick).toEqual([{ name: "Sickened", value: 2, duration: null }]);
    const replaced = addConditionEntry(withSick, "sickened", 1);
    expect(replaced).toEqual([{ name: "sickened", value: 1, duration: null }]);
    expect(addConditionEntry([], "Prone", 3)).toEqual([
      { name: "Prone", value: null, duration: null },
    ]);
    expect(addConditionEntry(withSick, "   ", 1)).toBe(withSick);
  });
});

describe("phone sheet spell slots", () => {
  it("lists ordinary slots per rank, excluding the divine font pool", () => {
    const draft = normalizeCharacterDraft({
      name: "Cleric",
      spells: { slotsUsed: { "1": 2, "2": 9 } },
    });
    const rows = spellSlotRows(
      { spellSlots: [3, 3, 0], divineFontRank: 2, divineFontSlots: 2 } as Pick<
        DerivedCharacter,
        "spellSlots" | "divineFontRank" | "divineFontSlots"
      >,
      draft
    );
    expect(rows).toEqual([
      { rank: 1, total: 3, used: 2 },
      { rank: 2, total: 1, used: 1 },
    ]);
  });

  it("toggles pips like the full sheet", () => {
    expect(pipTarget(0, 0)).toBe(1);
    expect(pipTarget(1, 0)).toBe(0);
    expect(pipTarget(3, 1)).toBe(2);
  });
});

describe("phone sheet context signature", () => {
  it("ignores play-state edits but tracks build changes", () => {
    const draft = normalizeCharacterDraft({ name: "Hero" });
    const hurt = { ...draft, play: { ...draft.play, hp: 1, tempHp: 4 } };
    expect(contextSignature(hurt)).toBe(contextSignature(draft));
    const leveled = { ...draft, level: draft.level + 1 };
    expect(contextSignature(leveled)).not.toBe(contextSignature(draft));
  });
});

describe("shared sheet spell helpers", () => {
  it("round-trips cast option values, including downcasts", () => {
    const plain = castOptionValue({ rank: 2, resource: "slot" });
    expect(plain).toBe("2:slot");
    expect(castChoiceFromValue(plain)).toEqual({ rank: 2, resource: "slot" });
    const downcast = castOptionValue({ rank: 3, resource: "slot", castRank: 1 });
    expect(downcast).toBe("3:slot:1");
    expect(castChoiceFromValue(downcast)).toEqual({ rank: 3, resource: "slot", castRank: 1 });
    expect(castChoiceFromValue("")).toBeNull();
  });

  it("lists each spell once but keeps innate copies alongside", () => {
    const draft = normalizeCharacterDraft({
      name: "Caster",
      spells: {
        prepared: ["spell-a", "spell-b"],
        focus: ["spell-a"],
        innate: ["spell-b"],
      },
    });
    const context = {
      classData: null,
      spells: {
        "spell-a": spell("spell-a", "Alpha", 1),
        "spell-b": spell("spell-b", "Beta", 1),
      },
    } as unknown as CharacterContext;
    const entries = sheetSpellEntries(draft, context, null).map((entry) => [entry.group, entry.id]);
    expect(entries).toContainEqual(["Prepared", "spell-a"]);
    expect(entries).toContainEqual(["Prepared", "spell-b"]);
    expect(entries).toContainEqual(["Innate", "spell-b"]);
    expect(entries).not.toContainEqual(["Focus", "spell-a"]);
  });
});

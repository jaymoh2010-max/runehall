import { describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";
import { rememberItems } from "../src/shared/remember";
import type {
  CharacterContext,
  DerivedCharacter,
  Equipment,
  Feat,
  Spell,
} from "../src/shared/types";

function feat(overrides: Partial<Feat>): Feat {
  return {
    id: "feat:test",
    name: "Test Feat",
    type: "feat",
    category: "general",
    level: 1,
    rarity: "common",
    traits: [],
    actionType: null,
    actions: null,
    prerequisites: [],
    description: "",
    source: "Test",
    ...overrides,
  } as Feat;
}

function item(overrides: Partial<Equipment>): Equipment {
  return {
    id: "item:test",
    name: "Test Item",
    type: "equipment",
    level: 1,
    price: { gp: 1, sp: 0, cp: 0, cpTotal: 100 },
    bulk: 1,
    rarity: "common",
    traits: ["magical"],
    usage: "held",
    description: "",
    source: "Test",
    ...overrides,
  } as Equipment;
}

function spell(overrides: Partial<Spell>): Spell {
  return {
    id: "spell:test",
    name: "Test Spell",
    type: "spell",
    rank: 1,
    traditions: ["arcane"],
    rarity: "common",
    traits: [],
    actionType: "action",
    actions: "2",
    range: "30 feet",
    area: "",
    targets: "1 creature",
    duration: "1 minute",
    cost: "",
    requirements: "",
    defense: null,
    damage: null,
    damageText: "",
    heightening: null,
    description: "",
    source: "Test",
    ...overrides,
  } as Spell;
}

describe("manual-effects Remember rail", () => {
  it("collects manual feats, equipped items, focus spells, and notes", () => {
    const manualFeat = feat({
      id: "feat:manual",
      name: "Manual Feat",
      description: "You gain a +1 circumstance bonus to saves.",
    });
    const flavorFeat = feat({
      id: "feat:flavor",
      name: "Flavor Feat",
      description: "You have a knack for local gossip.",
    });
    const manualItem = item({ id: "item:manual", name: "Manual Item" });
    const focusSpell = spell({ id: "spell:focus", name: "Focus Spell" });
    const draft = emptyCharacterDraft("Remember Test");
    draft.equipment = [
      { itemId: manualItem.id, quantity: 1, equipped: true },
      { itemId: "item:stowed", quantity: 1, equipped: false },
    ];
    draft.spells.focus = [focusSpell.id];

    const derived = {
      selectedFeats: [manualFeat, flavorFeat],
      notes: ["A curated manual reminder."],
    } as unknown as DerivedCharacter;
    const context = {
      feats: {},
      spells: { [focusSpell.id]: focusSpell },
      equipment: { [manualItem.id]: manualItem },
    } as unknown as CharacterContext;

    const reminders = rememberItems(draft, derived, context);
    expect(reminders.map((entry) => entry.source)).toEqual(["Feat", "Item", "Spell", "Note"]);
    expect(reminders.map((entry) => entry.name)).toEqual([
      "Manual Feat",
      "Manual Item",
      "Focus Spell",
      "Table reminder",
    ]);
    expect(reminders[0]?.level).toBe("manual");
    expect(reminders[1]?.href).toContain("/library/equipment/");
  });

  it("returns nothing when every selected option is fully automated", () => {
    const draft = emptyCharacterDraft("Clean Sheet");
    const derived = {
      selectedFeats: [],
      notes: [],
    } as unknown as DerivedCharacter;
    const context = { feats: {}, spells: {}, equipment: {} } as unknown as CharacterContext;
    expect(rememberItems(draft, derived, context)).toEqual([]);
  });
});

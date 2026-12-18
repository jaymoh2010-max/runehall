import { describe, expect, it } from "vitest";
import { emptyCharacterDraft, normalizeCharacterDraft } from "../src/shared/rules";
import {
  addCurrency,
  addItemToDraft,
  currencyToCp,
  customItemToEquipment,
  formatCurrency,
  itemGrantNotice,
  mergeEquipmentEntries,
  purseChangeNotice,
  remainingKitContents,
  remainingStackSpace,
  removeItemQuantity,
  sellItemQuantity,
  setItemQuantity,
  spendCurrency,
  splitCurrencyEvenly,
  takeKitContent,
} from "../src/shared/inventory";
import type { CharacterEquipment, Equipment } from "../src/shared/types";

function draftWith(equipment: CharacterEquipment[], currency = { gp: 0, sp: 0, cp: 0 }) {
  return { ...emptyCharacterDraft("Ledger Test"), equipment, currency };
}

describe("character inventory", () => {
  it("splits a stack without moving its runes", () => {
    const source = draftWith([
      { itemId: "longsword", quantity: 3, equipped: true, runes: ["rune_striking"] },
    ]);
    const result = removeItemQuantity(source, "longsword", 1);
    expect(result.moved).toEqual({
      itemId: "longsword",
      quantity: 1,
      equipped: false,
      invested: false,
      runes: [],
    });
    expect(result.draft.equipment).toEqual([
      { itemId: "longsword", quantity: 2, equipped: true, runes: ["rune_striking"] },
    ]);
  });

  it("moves runes when the whole stack leaves", () => {
    const source = draftWith([
      { itemId: "longsword", quantity: 1, equipped: true, runes: ["rune_striking"] },
    ]);
    const result = removeItemQuantity(source, "longsword", 1);
    expect(result.moved?.runes).toEqual(["rune_striking"]);
    expect(result.draft.equipment).toEqual([]);
  });

  it("merges transferred items into an existing stack without equipping them", () => {
    const target = draftWith([{ itemId: "potion", quantity: 1, equipped: false }]);
    const next = addItemToDraft(target, {
      itemId: "potion",
      quantity: 2,
      equipped: true,
      runes: ["rune_a"],
    });
    expect(next.equipment).toEqual([
      { itemId: "potion", quantity: 3, equipped: false, runes: ["rune_a"] },
    ]);
  });

  it("reports how much room an existing stack has left", () => {
    const draft = draftWith([{ itemId: "potion", quantity: 9_998, equipped: false }]);
    expect(remainingStackSpace(draft, "potion")).toBe(1);
    expect(remainingStackSpace(draft, "rope")).toBe(9_999);
  });

  it("adds new stacks unequipped", () => {
    const target = draftWith([]);
    const next = addItemToDraft(target, {
      itemId: "shield",
      quantity: 2,
      equipped: true,
      runes: ["rune_a"],
    });
    expect(next.equipment).toEqual([
      { itemId: "shield", quantity: 2, equipped: false, invested: false, runes: ["rune_a"] },
    ]);
  });

  it("sets stack quantities and drops empty stacks", () => {
    const source = draftWith([
      { itemId: "potion", quantity: 2, equipped: false },
      { itemId: "rope", quantity: 1, equipped: false },
    ]);
    expect(setItemQuantity(source, "potion", 5).equipment).toEqual([
      { itemId: "potion", quantity: 5, equipped: false },
      { itemId: "rope", quantity: 1, equipped: false },
    ]);
    expect(setItemQuantity(source, "potion", 0).equipment).toEqual([
      { itemId: "rope", quantity: 1, equipped: false },
    ]);
  });

  it("sells stacks at half price and adds the coins", () => {
    const source = draftWith([{ itemId: "longsword", quantity: 2, equipped: false }], {
      gp: 1,
      sp: 0,
      cp: 0,
    });
    const result = sellItemQuantity(source, "longsword", 2, 201);
    expect(result.earnedCp).toBe(201);
    expect(result.sold?.quantity).toBe(2);
    expect(result.draft.equipment).toEqual([]);
    expect(result.draft.currency).toEqual({ gp: 3, sp: 0, cp: 1 });
  });

  it("does not sell items that are not on the sheet", () => {
    const source = draftWith([], { gp: 0, sp: 0, cp: 0 });
    const result = sellItemQuantity(source, "longsword", 1, 100);
    expect(result.sold).toBeNull();
    expect(result.earnedCp).toBe(0);
    expect(result.draft.currency).toEqual({ gp: 0, sp: 0, cp: 0 });
  });
});

describe("kit unpacking", () => {
  const pack: Equipment = {
    id: "item:pack",
    name: "Adventurer's Pack",
    type: "kit",
    level: 0,
    price: { gp: 0, sp: 15, cp: 0, cpTotal: 150 },
    bulk: 1,
    rarity: "common",
    traits: [],
    usage: "",
    description: "",
    source: "Test",
    license: "",
    remaster: true,
    playtest: false,
    contents: [
      {
        name: "Backpack",
        quantity: 1,
        itemId: "item:backpack",
        contents: [
          { name: "Chalk", quantity: 10, itemId: "item:chalk" },
          { name: "Torch", quantity: 5, itemId: "item:torch" },
        ],
      },
    ],
  };
  const equipmentMap = { [pack.id]: pack };

  it("takes one unit from a stacked kit entry", () => {
    const draft = draftWith([{ itemId: pack.id, quantity: 1, equipped: false }]);
    const result = takeKitContent(draft, pack.id, [0, 0], equipmentMap);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.taken).toEqual([{ name: "Chalk", quantity: 1 }]);
    const entry = result.draft.equipment.find((candidate) => candidate.itemId === pack.id)!;
    expect(remainingKitContents(entry, pack)?.[0].contents?.[0]).toMatchObject({
      name: "Chalk",
      quantity: 9,
    });
    expect(
      result.draft.equipment.find((candidate) => candidate.itemId === "item:chalk")?.quantity
    ).toBe(1);
  });

  it("takes a container and everything still inside it", () => {
    const draft = draftWith([{ itemId: pack.id, quantity: 1, equipped: false }]);
    const result = takeKitContent(draft, pack.id, [0], equipmentMap);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    const entry = result.draft.equipment.find((candidate) => candidate.itemId === pack.id)!;
    expect(entry.kitContents).toEqual([]);
    expect(
      result.draft.equipment.find((candidate) => candidate.itemId === "item:backpack")?.quantity
    ).toBe(1);
    expect(
      result.draft.equipment.find((candidate) => candidate.itemId === "item:chalk")?.quantity
    ).toBe(10);
    expect(
      result.draft.equipment.find((candidate) => candidate.itemId === "item:torch")?.quantity
    ).toBe(5);
  });

  it("refuses to unpack a stacked kit until the stack is split", () => {
    const draft = draftWith([{ itemId: pack.id, quantity: 2, equipped: false }]);
    const result = takeKitContent(draft, pack.id, [0, 0], equipmentMap);
    expect("error" in result && result.error).toMatch(/Split/);
  });

  it("preserves per-kit contents through draft normalization", () => {
    const draft = normalizeCharacterDraft(
      {
        equipment: [
          {
            itemId: pack.id,
            quantity: 1,
            kitContents: [
              {
                name: "Backpack",
                quantity: 1,
                itemId: "item:backpack",
                contents: [{ name: "Chalk", quantity: 3, itemId: "item:chalk" }],
              },
            ],
          },
        ],
      },
      "Kit Test"
    );
    expect(draft.equipment[0].kitContents).toEqual([
      {
        name: "Backpack",
        quantity: 1,
        itemId: "item:backpack",
        contents: [{ name: "Chalk", quantity: 3, itemId: "item:chalk" }],
      },
    ]);
  });

  it("does not duplicate contents when an untracked kit merges with a tracked one", () => {
    const merged = mergeEquipmentEntries(
      { itemId: pack.id, quantity: 1, equipped: false },
      {
        itemId: pack.id,
        quantity: 1,
        equipped: false,
        kitContents: [{ name: "Chalk", quantity: 3, itemId: "item:chalk" }],
      }
    );
    expect(merged.kitContents).toEqual([{ name: "Chalk", quantity: 3, itemId: "item:chalk" }]);
  });
});

describe("character currency", () => {
  it("converts between coin denominations", () => {
    expect(currencyToCp({ gp: 2, sp: 3, cp: 4 })).toBe(234);
    expect(spendCurrency({ gp: 2, sp: 3, cp: 4 }, 100)).toEqual({ gp: 1, sp: 3, cp: 4 });
    expect(addCurrency({ gp: 0, sp: 9, cp: 9 }, 1)).toEqual({ gp: 1, sp: 0, cp: 0 });
  });

  it("refuses to spend more than the purse holds", () => {
    expect(spendCurrency({ gp: 0, sp: 1, cp: 0 }, 11)).toBeNull();
    expect(spendCurrency({ gp: 0, sp: 1, cp: 0 }, 10)).toEqual({ gp: 0, sp: 0, cp: 0 });
  });

  it("splits party awards without losing or creating copper", () => {
    expect(splitCurrencyEvenly(1000, 4)).toEqual([250, 250, 250, 250]);
    expect(splitCurrencyEvenly(1001, 4)).toEqual([251, 250, 250, 250]);
    expect(splitCurrencyEvenly(2, 4)).toEqual([1, 1, 0, 0]);
    expect(splitCurrencyEvenly(1000, 4).reduce((sum, part) => sum + part, 0)).toBe(1000);
  });

  it("formats held coins and purse-change notices for the GM", () => {
    expect(formatCurrency({ gp: 1, sp: 2, cp: 3 })).toBe("1 gp 2 sp 3 cp");
    expect(formatCurrency({ gp: 0, sp: 0, cp: 0 })).toBe("0 cp");
    expect(purseChangeNotice("Arin", { gp: 1, sp: 2, cp: 0 }, { gp: 3, sp: 2, cp: 0 })).toBe(
      "Arin's purse: 1 gp 2 sp → 3 gp 2 sp (+2 gp)."
    );
    expect(purseChangeNotice("Arin", { gp: 1, sp: 0, cp: 0 }, { gp: 0, sp: 10, cp: 0 })).toBe(
      "Arin's purse: 1 gp → 10 sp."
    );
    expect(purseChangeNotice("Arin", { gp: 2, sp: 0, cp: 0 }, { gp: 1, sp: 5, cp: 0 })).toBe(
      "Arin's purse: 2 gp → 1 gp 5 sp (-5 sp)."
    );
    expect(itemGrantNotice("Arin", "Backpack")).toBe(
      "Arin granted themselves 1× Backpack without paying."
    );
    expect(itemGrantNotice("Arin", "Healing Potion (Lesser)", 3)).toBe(
      "Arin granted themselves 3× Healing Potion (Lesser) without paying."
    );
  });

  it("represents custom inventory items as harmless equipment entries", () => {
    const item = customItemToEquipment({
      id: "custom:keepsake",
      name: "Family keepsake",
      description: "A brass compass with a scratched lid.",
    });
    expect(item).toMatchObject({
      id: "custom:keepsake",
      name: "Family keepsake",
      type: "custom",
      level: 0,
      price: { cpTotal: 0 },
      bulk: 0,
      description: "A brass compass with a scratched lid.",
    });
  });

  it("keeps only valid, unique custom item definitions", () => {
    const draft = normalizeCharacterDraft(
      {
        customItems: [
          { id: "custom:compass", name: "Compass", description: "Brass and glass." },
          { id: "feat:not-custom", name: "Impostor", description: "" },
          { id: "custom:compass", name: "Duplicate", description: "" },
          { id: "custom:blank", name: "   ", description: "No name" },
        ],
      },
      "Custom Items"
    );
    expect(draft.customItems).toEqual([
      { id: "custom:compass", name: "Compass", description: "Brass and glass." },
    ]);
  });
});

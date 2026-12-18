import { describe, expect, it } from "vitest";
import {
  actions,
  ancestries,
  backgrounds,
  classFeatures,
  classes,
  conditions,
  deities,
  domains,
  equipment,
  feats,
  globalSearch,
  heritages,
  lookupItem,
  monsters,
  searchActions,
  searchAncestries,
  searchBackgrounds,
  searchClasses,
  searchClassFeatures,
  searchConditions,
  searchDeities,
  searchEquipment,
  searchFeats,
  searchHeritages,
  searchMonsters,
  searchSpells,
  searchTraits,
  spells,
} from "../src/server/compendium";
import { compendiumKindFromId } from "../src/shared/compendium";

describe("compendium search", () => {
  it("ranks an exact name match first", () => {
    expect(searchFeats({ q: "Toughness", limit: 5, includeLegacy: true }).items[0]?.name).toBe(
      "Toughness"
    );
    expect(searchMonsters({ q: "Goblin Warrior", limit: 5 }).items[0]?.name).toBe("Goblin Warrior");
  });

  it("searches every category exposed by the library", () => {
    expect(searchAncestries({ q: "Elf", limit: 5, includeLegacy: true }).items[0]?.name).toBe(
      "Elf"
    );
    expect(
      searchHeritages({ q: "Ancient Elf", limit: 5, includeLegacy: true }).items[0]?.name
    ).toBe("Ancient Elf");
    expect(searchBackgrounds({ q: "Acolyte", limit: 5, includeLegacy: true }).items[0]?.name).toBe(
      "Acolyte"
    );
    expect(searchClasses({ q: "Wizard", limit: 5, includeLegacy: true }).items[0]?.name).toBe(
      "Wizard"
    );
    expect(
      searchClassFeatures({ q: "Sneak Attack", limit: 5, includeLegacy: true }).items[0]?.name
    ).toBe("Sneak Attack");
    expect(
      searchConditions({ q: "Frightened", limit: 5, includeLegacy: true }).items[0]?.name
    ).toBe("Frightened");
    expect(searchActions({ q: "Stride", limit: 5, includeLegacy: true }).items[0]?.name).toBe(
      "Stride"
    );
  });

  it("returns every entry when a category is not paginated", () => {
    expect(searchClasses({ includeLegacy: true }).items).toHaveLength(classes.length);
    const page = searchClassFeatures({ includeLegacy: true, limit: 10 });
    expect(page.items).toHaveLength(10);
    expect(page.total).toBe(classFeatures.length);
    expect(page.next).toBe(10);
  });

  it("filters recommended feats to common, non-playtest options", () => {
    const all = searchFeats({ limit: 200, includeLegacy: true });
    const recommended = searchFeats({ limit: 200, includeLegacy: true, recommended: true });
    expect(recommended.total).toBeLessThan(all.total);
    expect(recommended.items.every((feat) => feat.rarity === "common" && !feat.playtest)).toBe(
      true
    );
  });

  it("filters spells by one or more traditions", () => {
    const arcane = searchSpells({ tradition: "arcane", limit: 200, includeLegacy: true });
    const arcaneAndDivine = searchSpells({
      tradition: "arcane,divine",
      limit: 200,
      includeLegacy: true,
    });
    expect(arcane.total).toBeGreaterThan(0);
    expect(arcaneAndDivine.total).toBeGreaterThan(arcane.total);
    expect(
      arcaneAndDivine.items.every(
        (spell) =>
          spell.traits.includes("focus") ||
          spell.traditions.some((tradition) => tradition === "arcane" || tradition === "divine")
      )
    ).toBe(true);
  });

  it("filters recommended spells and equipment to common options", () => {
    const spells = searchSpells({ limit: 200, includeLegacy: true, recommended: true });
    const items = searchEquipment({ limit: 200, includeLegacy: true, recommended: true });
    expect(spells.items.every((spell) => spell.rarity === "common" && !spell.playtest)).toBe(true);
    expect(items.items.every((item) => item.rarity === "common" && !item.playtest)).toBe(true);
  });

  it("filters equipment by category and subcategory", () => {
    const martial = searchEquipment({
      type: ["weapon"],
      subcategory: ["martial"],
      limit: 200,
      includeLegacy: true,
    });
    expect(martial.total).toBeGreaterThan(0);
    expect(
      martial.items.every((item) => item.type === "weapon" && item.weapon?.category === "martial")
    ).toBe(true);

    const potions = searchEquipment({
      type: ["consumable"],
      subcategory: ["potion"],
      limit: 200,
      includeLegacy: true,
    });
    expect(potions.total).toBeGreaterThan(0);
    expect(
      potions.items.every(
        (item) => item.type === "consumable" && item.consumable?.category === "potion"
      )
    ).toBe(true);

    const lightOrMedium = searchEquipment({
      type: ["armor"],
      subcategory: ["light", "medium"],
      limit: 200,
      includeLegacy: true,
    });
    expect(lightOrMedium.total).toBeGreaterThan(0);
    expect(
      lightOrMedium.items.every(
        (item) =>
          item.type === "armor" &&
          (item.armor?.category === "light" || item.armor?.category === "medium")
      )
    ).toBe(true);

    const runes = searchEquipment({
      runeOnly: true,
      limit: 200,
      includeLegacy: true,
    });
    expect(runes.total).toBeGreaterThan(100);
    expect(runes.items.every((item) => item.usage.startsWith("etched-onto"))).toBe(true);
  });

  it("searches every compendium category from one query", () => {
    const cases: [string, string][] = [
      ["Dwarf", "ancestry"],
      ["Aiuvarin", "heritage"],
      ["Acolyte", "background"],
      ["Wizard", "class"],
      ["Arcane Spellcasting", "classFeature"],
      ["Toughness", "feat"],
      ["Fireball", "spell"],
      ["Longsword", "equipment"],
      ["Abadar", "deity"],
      ["Air", "domain"],
      ["Frightened", "condition"],
      ["A Challenge for Heroes", "action"],
      ["Goblin Warrior", "monster"],
      ["Armageddon Orb", "hazard"],
      ["Airship", "vehicle"],
      ["Absorb Familiar", "familiarAbility"],
      ["Abadar - Major Boon", "boonCurse"],
      ["Aberration", "trait"],
      ["Bog Rot", "affliction"],
      ["Arsenic", "affliction"],
    ];
    for (const [query, kind] of cases) {
      const result = globalSearch(query, 60);
      expect(
        result.counts[kind as keyof typeof result.counts],
        `${query} should reach ${kind}`
      ).toBeGreaterThan(0);
      expect(
        result.items.some((item) => item.kind === kind),
        `${query} should return a ${kind}`
      ).toBe(true);
    }
  });

  it("ranks exact global matches first and resolves every result id", () => {
    const result = globalSearch("Fireball", 30);
    expect(result.items[0]).toMatchObject({ name: "Fireball", kind: "spell" });
    expect(result.items.every((item) => compendiumKindFromId(item.id) === item.kind)).toBe(true);
    for (const item of result.items) {
      expect(lookupItem(item.id), `${item.name} should resolve`).toBeTruthy();
    }
  });

  it("filters global search by kind and returns plain-text summaries", () => {
    const result = globalSearch("fire", 40, ["spell", "equipment"]);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.kind === "spell" || item.kind === "equipment")).toBe(
      true
    );
    expect(
      result.items.every((item) => !item.summary.includes("<") && !item.summary.includes("&nbsp;"))
    ).toBe(true);
    expect(globalSearch("", 10)).toEqual({ items: [], total: 0, counts: {} });
  });

  it("does not let one huge category crowd out the rest of a broad query", () => {
    const result = globalSearch("fire", 60);
    expect(result.items.length).toBeLessThanOrEqual(60);
    const kinds = new Set(result.items.map((item) => item.kind));
    expect(kinds.size).toBeGreaterThan(3);
  });

  it("keeps focus spells out of ordinary, multiclass, and innate searches", () => {
    const ordinary = searchSpells({ includeLegacy: true, limit: 500 });
    expect(ordinary.items.every((spell) => !spell.traits.includes("focus"))).toBe(true);
    const multiclass = searchSpells({
      tradition: "arcane",
      rankMax: 1,
      includeLegacy: true,
      limit: 500,
    });
    expect(multiclass.items.every((spell) => !spell.traits.includes("focus"))).toBe(true);
    const focus = searchSpells({
      traits: ["focus", "cleric"],
      includeLegacy: true,
      limit: 100,
    });
    expect(focus.total).toBeGreaterThan(0);
    expect(focus.items.every((spell) => spell.traits.includes("focus"))).toBe(true);
  });

  it("includes focus spells when browsing and finds Runesmith runes in global search", () => {
    expect(searchSpells({ q: "Lay on Hands", limit: 10 }).total).toBe(0);
    const focused = searchSpells({ q: "Lay on Hands", limit: 10, includeFocus: true });
    expect(focused.total).toBe(1);
    expect(focused.items[0]?.traits).toContain("focus");
    expect(searchSpells({ q: "Lay on Hands", limit: 10 }).total).toBe(0);

    const runes = globalSearch("Atryl", 30, ["rune"]);
    expect(runes.items.some((item) => item.id === "rune:atryl-rune-of-fire")).toBe(true);
    expect(runes.items.every((item) => compendiumKindFromId(item.id) === item.kind)).toBe(true);
  });

  it("applies audited feat level/action and equipment metadata corrections", () => {
    const byName = (name: string) => feats.find((feat) => feat.name === name);
    expect(byName("Devoted Focus")).toMatchObject({ level: 12 });
    expect(byName("Uplifting Winds")).toMatchObject({ level: 16 });
    expect(byName("Ritual Reversion")).toMatchObject({ actionType: "action", actions: 2 });
    expect(byName("Unobstructed Shot")).toMatchObject({ actionType: "action", actions: 2 });
    expect(equipment.find((item) => item.name === "Adamantine Chunk")?.level).toBe(8);
    expect(equipment.find((item) => item.name === "Orichalcum Ingot")?.level).toBe(17);
    expect(
      equipment.find((item) => item.name === "Oneiric Crystals of the Slumberer")?.remaster
    ).toBe(true);
  });

  it("returns skill feats with the general trait in the general feat picker", () => {
    const general = searchFeats({
      category: ["general"],
      q: "Pickpocket",
      limit: 20,
      includeLegacy: true,
    });
    expect(general.items.some((feat) => feat.name === "Pickpocket")).toBe(true);
  });

  it("applies legacy filters to monsters and paginates deities", () => {
    const allMonsters = searchMonsters({ includeLegacy: true, limit: 1 });
    const remasterMonsters = searchMonsters({ includeLegacy: false, limit: 1 });
    expect(remasterMonsters.total).toBeLessThan(allMonsters.total);
    expect(
      searchMonsters({ includeLegacy: false, limit: 5000 }).items.every(
        (monster) => monster.remaster !== false
      )
    ).toBe(true);

    const page = searchDeities({ includeLegacy: true, limit: 100 });
    expect(page.items).toHaveLength(100);
    expect(page.total).toBeGreaterThan(400);
    expect(page.next).toBe(100);
    const remasterOnly = searchDeities({ includeLegacy: false, limit: 500 });
    expect(remasterOnly.items.every((deity) => deity.remaster !== false)).toBe(true);
  });

  it("applies campaign source scope and source packs to every list search", () => {
    const coreClasses = searchClasses({ includeLegacy: false, coreOnly: true });
    expect(coreClasses.items.some((entry) => entry.name === "Necromancer")).toBe(false);
    const magicClasses = searchClasses({
      includeLegacy: false,
      coreOnly: true,
      sourcePacks: ["impossible-magic"],
    });
    expect(magicClasses.items.some((entry) => entry.name === "Necromancer")).toBe(true);

    const coreAncestries = searchAncestries({ includeLegacy: false, coreOnly: true });
    expect(coreAncestries.items.some((entry) => entry.name === "Strix")).toBe(false);
    const cheliaxAncestries = searchAncestries({
      includeLegacy: false,
      coreOnly: true,
      sourcePacks: ["cheliax"],
    });
    expect(cheliaxAncestries.items.some((entry) => entry.name === "Strix")).toBe(true);

    const coreBackgrounds = searchBackgrounds({
      q: "Local Scion",
      includeLegacy: false,
      coreOnly: true,
    });
    expect(coreBackgrounds.items).toHaveLength(0);
    const ageOfAshesBackgrounds = searchBackgrounds({
      q: "Local Scion",
      includeLegacy: false,
      coreOnly: true,
      sourcePacks: ["age-of-ashes"],
    });
    expect(ageOfAshesBackgrounds.items.some((entry) => entry.name === "Local Scion")).toBe(true);

    // Variant source labels in traits/afflictions stay attached to their pack.
    const coreTrait = searchTraits({
      q: "Necromancer",
      includeLegacy: false,
      coreOnly: true,
    });
    expect(coreTrait.items).toHaveLength(0);
    const magicTrait = searchTraits({
      q: "Necromancer",
      includeLegacy: false,
      coreOnly: true,
      sourcePacks: ["impossible-magic"],
    });
    expect(magicTrait.items.some((entry) => entry.name === "Necromancer")).toBe(true);
  });

  it("resolves every compendium id through the shared lookup", () => {
    const groups = [
      ancestries,
      heritages,
      backgrounds,
      classes,
      classFeatures,
      feats,
      spells,
      equipment,
      deities,
      domains,
      conditions,
      actions,
      monsters,
    ];
    for (const group of groups) {
      for (const item of group) {
        expect(lookupItem(item.id), `${item.name} (${item.id}) should resolve`).toBe(item);
      }
    }
  });
});

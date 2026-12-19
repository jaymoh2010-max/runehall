import { describe, expect, it } from "vitest";
import {
  levelBasedDc,
  rarityAdjustment,
  recallKnowledgeFor,
  recallKnowledgeSkills,
} from "../src/shared/recallKnowledge";

describe("Recall Knowledge DCs", () => {
  it("follows the level-based DC table and clamps its ends", () => {
    expect(levelBasedDc(-1)).toBe(13);
    expect(levelBasedDc(0)).toBe(14);
    expect(levelBasedDc(3)).toBe(18);
    expect(levelBasedDc(10)).toBe(27);
    expect(levelBasedDc(20)).toBe(40);
    expect(levelBasedDc(25)).toBe(50);
    expect(levelBasedDc(-4)).toBe(13);
    expect(levelBasedDc(30)).toBe(50);
  });

  it("adds the rarity adjustment", () => {
    expect(rarityAdjustment("common")).toBe(0);
    expect(rarityAdjustment("Uncommon")).toBe(2);
    expect(rarityAdjustment("rare")).toBe(5);
    expect(rarityAdjustment("unique")).toBe(10);
    expect(rarityAdjustment(undefined)).toBe(0);
  });

  it("maps creature traits to identifying skills without duplicates", () => {
    expect(recallKnowledgeSkills(["Undead", "Mindless"])).toEqual(["Religion"]);
    expect(recallKnowledgeSkills(["construct", "elemental"])).toEqual([
      "Arcana",
      "Crafting",
      "Nature",
    ]);
    expect(recallKnowledgeSkills(["small", "goblin"])).toEqual([]);
  });

  it("builds a GM reference with Lore DCs", () => {
    const info = recallKnowledgeFor({ level: 5, rarity: "rare", traits: ["dragon"] });
    expect(info).toEqual({
      dc: 25,
      rarity: "rare",
      skills: ["Arcana"],
      loreDc: { broad: 23, specific: 20 },
    });
    expect(recallKnowledgeFor({ level: 1, rarity: "common", traits: [] }).rarity).toBeNull();
  });
});

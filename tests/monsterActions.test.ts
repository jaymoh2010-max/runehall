import { describe, expect, it } from "vitest";
import {
  monsterAttackFormula,
  monsterAttackPenaltyFormula,
  monsterPerceptionFormula,
  monsterSaveFormula,
  monsterSpellDamage,
  parseDamageFromText,
  parseMonsterDamage,
  parseSaveDc,
  spellAttackFormula,
  spellSaveLabel,
  spellcastingEntryFor,
} from "../src/shared/monsterActions";
import type {
  Monster,
  MonsterAbility,
  MonsterAttack,
  MonsterSpellcastingEntry,
} from "../src/shared/types";

describe("monster attack rolls", () => {
  it("formats attack bonuses and multiple attack penalties", () => {
    expect(monsterAttackFormula(9)).toBe("1d20+9");
    expect(monsterAttackFormula(-1)).toBe("1d20-1");
    expect(
      monsterAttackPenaltyFormula({ bonus: 9, traits: [] } as unknown as MonsterAttack, 5)
    ).toBe("1d20+4");
    expect(
      monsterAttackPenaltyFormula({ bonus: 9, traits: ["agile"] } as unknown as MonsterAttack, 8)
    ).toBe("1d20+1");
  });

  it("parses primary and extra damage parts", () => {
    expect(parseMonsterDamage("1d6+1 piercing")).toEqual([{ formula: "1d6+1", type: "piercing" }]);
    expect(parseMonsterDamage("1d6+1 piercing plus 1d6 fire")).toEqual([
      { formula: "1d6+1", type: "piercing" },
      { formula: "1d6", type: "fire" },
    ]);
    expect(parseMonsterDamage("1 acid plus 1d6 acid plus 1 acid")).toEqual([
      { formula: "1", type: "acid" },
      { formula: "1d6", type: "acid" },
      { formula: "1", type: "acid" },
    ]);
    expect(parseMonsterDamage("")).toEqual([]);
  });

  it("extracts only typed damage from ability prose", () => {
    expect(
      parseDamageFromText(
        "<p>The scamp deals 2d6 slashing damage and 1d6 persistent fire damage.</p>"
      )
    ).toEqual([
      { formula: "2d6", type: "slashing" },
      { formula: "1d6", type: "persistent fire" },
    ]);
    expect(parseDamageFromText("<p>It regains 5d6 Hit Points.</p>")).toEqual([]);
    expect(parseDamageFromText("<p>It deals 1 fire damage.</p>")).toEqual([
      { formula: "1", type: "fire" },
    ]);
    expect(parseDamageFromText("<p>1d6 fire damage and 1d6 fire damage.</p>")).toEqual([
      { formula: "1d6", type: "fire" },
    ]);
  });
});

describe("monster saves", () => {
  const monster = {
    fortitude: 2,
    reflex: 9,
    will: 7,
    perception: 3,
  } as unknown as Monster;

  it("reads save DCs from prose", () => {
    expect(parseSaveDc("<p>DC 17 basic Reflex save</p>")).toEqual({
      dc: 17,
      save: "reflex",
      basic: true,
    });
    expect(parseSaveDc("<p>DC 29 Will</p>")).toEqual({
      dc: 29,
      save: "will",
      basic: false,
    });
    expect(parseSaveDc("<p>DC 15 flat check</p>")).toBeNull();
  });

  it("builds save and perception formulas with condition penalties", () => {
    expect(monsterSaveFormula(monster, "reflex")).toBe("1d20+9");
    expect(monsterPerceptionFormula(monster)).toBe("1d20+3");
    expect(monsterSaveFormula(monster, "reflex", 2)).toBe("1d20+7");
    expect(monsterPerceptionFormula(monster, 2)).toBe("1d20+1");
  });
});

describe("monster spellcasting", () => {
  const entry: MonsterSpellcastingEntry = {
    id: "entry",
    name: "Arcane Prepared Spells",
    tradition: "arcane",
    type: "prepared",
    attack: 26,
    dc: 36,
  };
  const spell = {
    name: "Chain Lightning",
    type: "spell",
    actions: "2",
    actionType: null,
    traits: ["electricity"],
    description: "",
    rank: 6,
    spellcastingId: "entry",
    damage: [{ formula: "8d12", type: "electricity" }],
    save: "reflex",
    basicSave: true,
  } as MonsterAbility;

  it("matches a spell to its spellcasting entry", () => {
    expect(spellcastingEntryFor({ spellcasting: [entry] } as unknown as Monster, spell)).toBe(
      entry
    );
    expect(
      spellcastingEntryFor({ spellcasting: [entry] } as unknown as Monster, {
        ...spell,
        spellcastingId: "missing",
      })
    ).toBeNull();
  });

  it("formats spell attacks and save labels", () => {
    expect(spellAttackFormula(entry, spell)).toBe("1d20+26");
    expect(spellSaveLabel(entry, spell)).toBe("DC 36 basic Reflex");
    expect(spellAttackFormula(null, spell)).toBeNull();
  });

  it("derives a missing spell attack from the DC instead of exposing +0", () => {
    const dcOnly: MonsterSpellcastingEntry = { ...entry, attack: 0, dc: 17 };
    expect(spellAttackFormula(dcOnly, spell)).toBe("1d20+9");
    const noAttack: MonsterSpellcastingEntry = { ...entry, attack: 0, dc: null };
    expect(spellAttackFormula(noAttack, spell)).toBeNull();
  });

  it("uses structured spell damage and falls back to prose", () => {
    expect(monsterSpellDamage(spell)).toEqual([{ formula: "8d12", type: "electricity" }]);
    expect(
      monsterSpellDamage({ ...spell, damage: undefined, description: "Deals 3d6 fire damage." })
    ).toEqual([{ formula: "3d6", type: "fire" }]);
  });
});

import { describe, expect, it } from "vitest";
import {
  adjustMonsterDamage,
  applyMonsterTemplate,
  monsterDamageFormula,
  monsterTemplateFromName,
  monsterTemplateName,
  parseMonsterTemplate,
  stripMonsterTemplateTag,
} from "../src/shared/monsterTemplates";
import type { Monster } from "../src/shared/types";

function goblin(overrides: Partial<Monster> = {}): Monster {
  return {
    id: "mon:goblin",
    name: "Goblin Warrior",
    type: "monster",
    level: 1,
    rarity: "common",
    traits: ["goblin", "humanoid"],
    size: "sm",
    sizeCells: 1,
    hp: 20,
    ac: 16,
    fortitude: 5,
    reflex: 7,
    will: 3,
    perception: 4,
    speeds: { base: 25, other: [] },
    skills: {
      acrobatics: { base: 5 },
      athletics: 3,
      stealth: { mod: 8 },
    },
    immunities: [],
    weaknesses: [],
    resistances: [],
    attacks: [
      {
        name: "Dogslicer",
        type: "melee",
        bonus: 7,
        damage: "1d6+2 slashing",
        traits: ["agile"],
        range: null,
        effects: [],
      },
    ],
    abilities: [],
    blurb: "",
    description: "",
    source: "Test",
    license: "ORC",
    remaster: true,
    playtest: false,
    ...overrides,
  } as Monster;
}

function spellcaster(overrides: Partial<Monster> = {}): Monster {
  return goblin({
    name: "Cultist",
    level: 4,
    spellcasting: [
      {
        id: "sc_1",
        name: "Divine Prepared Spells",
        tradition: "divine",
        type: "prepared",
        attack: 12,
        dc: 22,
      },
      {
        id: "sc_ritual",
        name: "Rituals",
        tradition: "divine",
        type: "ritual",
        attack: null,
        dc: null,
      },
    ],
    abilities: [
      {
        name: "Harm",
        type: "spell",
        actions: "2",
        actionType: null,
        traits: ["concentrate", "manipulate", "void"],
        description: "",
        rank: 1,
        spellcastingId: "sc_1",
        damage: [{ formula: "2d10", type: "void" }],
        save: "fortitude",
        basicSave: true,
      },
      {
        name: "Ritual Lore",
        type: "action",
        actions: null,
        actionType: "passive",
        traits: [],
        description: "A non-damaging ability.",
      },
    ],
    ...overrides,
  });
}

describe("monster templates", () => {
  it("raises an elite creature's stats, attacks, damage, and HP", () => {
    const elite = applyMonsterTemplate(goblin(), "elite");
    expect(elite.name).toContain("Elite");
    expect(elite.level).toBe(2);
    // Starting level 1 is in the "1 or lower" HP band: +10.
    expect(elite.hp).toBe(30);
    expect(elite.ac).toBe(18);
    expect(elite.perception).toBe(6);
    expect(elite.attacks[0].bonus).toBe(9);
    expect(elite.attacks[0].damage).toBe("1d6+4 slashing");
    expect(elite.traits).toContain("elite");
  });

  it("lowers a weak creature's stats and never drops HP below one", () => {
    const weak = applyMonsterTemplate(goblin({ hp: 5 }), "weak");
    expect(weak.level).toBe(-1);
    expect(weak.hp).toBe(1);
    expect(weak.ac).toBe(14);
    expect(weak.attacks[0].bonus).toBe(5);
    expect(weak.attacks[0].damage).toBe("1d6 slashing");
  });

  it("uses the starting-level HP bands and low-level level exceptions", () => {
    const lowElite = applyMonsterTemplate(goblin({ level: 0, hp: 10 }), "elite");
    expect(lowElite.level).toBe(2);
    expect(lowElite.hp).toBe(20);

    const midElite = applyMonsterTemplate(goblin({ level: 5, hp: 60 }), "elite");
    expect(midElite.level).toBe(6);
    expect(midElite.hp).toBe(80);

    const highElite = applyMonsterTemplate(goblin({ level: 20, hp: 300 }), "elite");
    expect(highElite.hp).toBe(330);

    const midWeak = applyMonsterTemplate(goblin({ level: 4, hp: 40 }), "weak");
    expect(midWeak.level).toBe(3);
    expect(midWeak.hp).toBe(25);
  });

  it("adjusts spellcasting DCs, spell attacks, and limited-use damage", () => {
    const caster = goblin({
      abilities: [
        {
          name: "Ignition",
          type: "spell",
          actions: "2",
          actionType: null,
          traits: ["attack", "fire"],
          description: "DC 17 fire damage.",
          rank: 0,
          damage: [{ formula: "1d4", type: "fire" }],
        },
        {
          name: "Fireball",
          type: "spell",
          actions: "2",
          actionType: null,
          traits: ["fire"],
          description: "DC 17 basic Reflex.",
          rank: 3,
          damage: [{ formula: "6d6", type: "fire" }],
        },
        {
          name: "Poison Breath",
          type: "ability",
          actions: "2",
          actionType: null,
          traits: ["poison"],
          description: "DC 17 basic Fortitude.",
          damage: [{ formula: "4d6", type: "poison" }],
        },
      ],
      spellcasting: [
        { id: "cast", name: "Arcane", tradition: "arcane", type: "prepared", attack: 7, dc: 17 },
      ],
    });
    const elite = applyMonsterTemplate(caster, "elite");
    expect(elite.spellcasting?.[0]).toMatchObject({ attack: 9, dc: 19 });
    expect(elite.abilities[0].damage?.[0].formula).toBe("1d4+2");
    expect(elite.abilities[1].damage?.[0].formula).toBe("6d6+4");
    expect(elite.abilities[2].damage?.[0].formula).toBe("4d6+2");
    expect(elite.abilities[1].description).toContain("DC 19");
  });

  it("does not clone standard creatures", () => {
    const standard = goblin();
    expect(applyMonsterTemplate(standard, "standard")).toBe(standard);
  });

  it("adjusts spellcasting DCs and attack modifiers on elite and weak creatures", () => {
    const elite = applyMonsterTemplate(spellcaster(), "elite");
    expect(elite.spellcasting?.[0]).toMatchObject({ attack: 14, dc: 24 });
    // Missing values stay missing rather than becoming 0.
    expect(elite.spellcasting?.[1]).toMatchObject({ attack: null, dc: null });

    const weak = applyMonsterTemplate(spellcaster(), "weak");
    expect(weak.spellcasting?.[0]).toMatchObject({ attack: 10, dc: 20 });
  });

  it("adjusts spell and ability damage once without double-scaling Strikes", () => {
    const elite = applyMonsterTemplate(spellcaster(), "elite");
    expect(elite.abilities[0].damage).toEqual([{ formula: "2d10+4", type: "void" }]);
    expect(elite.abilities[1].damage).toBeUndefined();
    expect(elite.attacks[0].damage).toBe("1d6+4 slashing");

    const weak = applyMonsterTemplate(spellcaster(), "weak");
    expect(weak.abilities[0].damage).toEqual([{ formula: "2d10-4", type: "void" }]);
    expect(weak.attacks[0].damage).toBe("1d6 slashing");
  });

  it("adjusts flat damage and skill objects", () => {
    expect(adjustMonsterDamage("5 slashing", 2)).toBe("7 slashing");
    expect(adjustMonsterDamage("1d4", -2)).toBe("1d4-2");
    const elite = applyMonsterTemplate(goblin(), "elite");
    expect(elite.skills.acrobatics).toEqual({ base: 7 });
    expect(elite.skills.athletics).toBe(5);
    expect(elite.skills.stealth).toEqual({ mod: 10 });
  });

  it("recovers the template from the generated token name", () => {
    expect(monsterTemplateFromName("Goblin Warrior (Elite)")).toBe("elite");
    expect(monsterTemplateFromName("Goblin Warrior (Elite) 2")).toBe("elite");
    expect(monsterTemplateFromName("Goblin Warrior (Weak)")).toBe("weak");
    expect(monsterTemplateFromName("Goblin Warrior")).toBe("standard");
  });

  it("extracts the rollable damage formula", () => {
    expect(monsterDamageFormula("1d6+2 slashing")).toBe("1d6+2");
    expect(monsterDamageFormula("2d8 fire")).toBe("2d8");
    expect(monsterDamageFormula("5")).toBe("5");
  });
});

describe("template name tags", () => {
  it("swaps the tag instead of stacking it", () => {
    expect(monsterTemplateName("Goblin Warrior", "elite")).toBe("Goblin Warrior (Elite)");
    expect(monsterTemplateName("Goblin Warrior (Elite)", "weak")).toBe("Goblin Warrior (Weak)");
    expect(monsterTemplateName("Goblin Warrior (Weak)", "standard")).toBe("Goblin Warrior");
    expect(stripMonsterTemplateTag("Ogre (elite) ")).toBe("Ogre");
    expect(monsterTemplateFromName(monsterTemplateName("Ogre", "weak"))).toBe("weak");
  });

  it("treats unknown input as standard", () => {
    expect(parseMonsterTemplate("elite")).toBe("elite");
    expect(parseMonsterTemplate("weak")).toBe("weak");
    expect(parseMonsterTemplate("mythic")).toBe("standard");
    expect(parseMonsterTemplate(undefined)).toBe("standard");
  });
});

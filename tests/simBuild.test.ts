import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { contextForDraft } from "../src/server/compendium";
import { computeCharacter, grantedTrainedSkills, startingWealthCp } from "../src/shared/rules";
import { featGrantChoiceKey } from "../src/shared/effects";
import { heritageFeatTraits } from "../src/shared/heritage";
import { ancestryFeatTraitAllowed, focusSpellPool } from "../scripts/lib/simFilters";
import { verifyFeatEffect } from "../scripts/lib/simEffects";
import { buildSimulatedHero } from "../scripts/lib/simHeroes";
import {
  advanceSimulatedCharacter,
  buildSimulatedCharacter,
  type SimulatedCharacterBuild,
} from "../scripts/simulate-characters";
import type { CharacterDraft, Feat, Spell } from "../src/shared/types";

const readCompendium = <T>(file: string): T[] =>
  JSON.parse(fs.readFileSync(path.resolve("data", "compendium", file), "utf8")) as T[];

const CASES = [
  { className: "Sorcerer", level: 5, seed: 10_116 },
  { className: "Psychic", level: 10, seed: 10_095 },
  { className: "Animist", level: 5, seed: 10_005 },
  { className: "Commander", level: 20, seed: 680 },
  { className: "Rogue", level: 1, seed: 759 },
  { className: "Bard", level: 20, seed: 978 },
] as const;

describe("deterministic character simulation build", () => {
  it.each(CASES)("builds a valid $className at level $level", ({ className, level, seed }) => {
    const build = buildSimulatedCharacter({ seed, className, level });
    const derived = computeCharacter(build.draft, contextForDraft(build.draft));
    const errors = derived.validation.filter((issue) => issue.severity === "error");
    expect(errors, errors.map((issue) => issue.message).join("\n")).toHaveLength(0);
    expect(build.draft.level).toBe(level);
    expect(derived.maxHp).toBeGreaterThan(0);
    expect(derived.ac).toBeGreaterThanOrEqual(10);
    expect(derived.attacks.length).toBeGreaterThan(0);
  });

  it("gives level 20 simulated characters fundamental runes", () => {
    const build = buildSimulatedCharacter({ seed: 4242, className: "Fighter", level: 20 });
    const weapon = build.draft.equipment.find(
      (entry) => build.context.equipment[entry.itemId]?.weapon
    );
    const armor = build.draft.equipment.find(
      (entry) => build.context.equipment[entry.itemId]?.armor
    );
    expect(weapon?.runes?.length ?? 0).toBeGreaterThan(0);
    expect(armor?.runes?.length ?? 0).toBeGreaterThan(0);
    const derived = computeCharacter(build.draft, contextForDraft(build.draft));
    const weaponAttack = derived.attacks.find((attack) => attack.sourceItemId);
    expect(weaponAttack?.damageFormula).toMatch(/[2-9]d/);
  });

  it("resolves General Training into a granted general feat", () => {
    const build = buildSimulatedCharacter({
      seed: 5151,
      className: "Fighter",
      level: 1,
      ancestryName: "Human",
    });
    const baseline = computeCharacter(build.draft, contextForDraft(build.draft));
    build.draft.feats.ancestry["1"] = "feat:D3SuA5MaKucO1flE";
    build.draft.featChoices["feat:D3SuA5MaKucO1flE"] = ["feat:Ux73dmoF8KnavyUD"];
    const applied = computeCharacter(build.draft, contextForDraft(build.draft));
    expect(applied.speed).toBe(baseline.speed + 5);
    expect(applied.validation.filter((issue) => issue.severity === "error")).toHaveLength(0);
  });

  it("applies a separate granted feat for each repeatable selection", () => {
    const build = buildSimulatedCharacter({
      seed: 5152,
      className: "Fighter",
      level: 5,
      ancestryName: "Human",
    });
    const buildDraft = build.draft;
    buildDraft.feats.ancestry["1"] = "feat:D3SuA5MaKucO1flE";
    buildDraft.feats.ancestry["5"] = "feat:D3SuA5MaKucO1flE";
    buildDraft.featChoices[featGrantChoiceKey("feat:D3SuA5MaKucO1flE", "ancestry:1")] = [
      "feat:Ux73dmoF8KnavyUD",
    ];
    buildDraft.featChoices[featGrantChoiceKey("feat:D3SuA5MaKucO1flE", "ancestry:5")] = [
      "feat:AmP0qu7c5dlBSath",
    ];
    const baselineDraft = { ...buildDraft, featChoices: {} };
    const baseline = computeCharacter(baselineDraft, contextForDraft(baselineDraft));
    const applied = computeCharacter(buildDraft, contextForDraft(buildDraft));
    expect(applied.speed).toBe(baseline.speed + 5);
    expect(applied.maxHp).toBe(baseline.maxHp + 5);
    expect(applied.validation.filter((issue) => issue.severity === "error")).toHaveLength(0);
    expect(applied.validation.some((issue) => issue.message.includes("selections found"))).toBe(
      false
    );
  });
});

const ALL_CLASSES = [
  "Alchemist",
  "Animist",
  "Barbarian",
  "Bard",
  "Champion",
  "Cleric",
  "Commander",
  "Druid",
  "Exemplar",
  "Fighter",
  "Guardian",
  "Gunslinger",
  "Inventor",
  "Investigator",
  "Kineticist",
  "Magus",
  "Monk",
  "Necromancer",
  "Oracle",
  "Psychic",
  "Ranger",
  "Rogue",
  "Runesmith",
  "Sorcerer",
  "Summoner",
  "Swashbuckler",
  "Thaumaturge",
  "Witch",
  "Wizard",
] as const;

describe("strict simulation build legality", () => {
  it("creates a valid level-1 hero for all 29 remaster classes", () => {
    for (const className of ALL_CLASSES) {
      const draft = buildSimulatedHero({ name: className, className });
      const derived = computeCharacter(draft, contextForDraft(draft));
      const errors = derived.validation.filter((issue) => issue.severity === "error");
      expect(
        errors,
        `${className}: ${errors.map((issue) => issue.message).join("; ")}`
      ).toHaveLength(0);
      expect(derived.validation.filter((issue) => issue.severity === "warning")).toHaveLength(0);
      expect(derived.wealth.remaining ?? 0).toBeGreaterThanOrEqual(0);
    }
  });

  it("rejects cross-ancestry feats and foreign focus spells", () => {
    const feats = readCompendium<Feat>("feats.json");
    const spells = readCompendium<Spell>("spells.json").filter((spell) => spell.remaster);
    const human = buildSimulatedHero({
      name: "Filter Probe",
      className: "Fighter",
      ancestryName: "Human",
    });
    const humanContext = contextForDraft(human);
    const dwarfFeat = feats.find((feat) => feat.name === "Adaptive Vision");
    const humanFeat = feats.find((feat) => feat.name === "Natural Skill");
    expect(dwarfFeat).toBeTruthy();
    expect(humanFeat).toBeTruthy();
    expect(ancestryFeatTraitAllowed(dwarfFeat!, humanContext.ancestry, humanContext.heritage)).toBe(
      false
    );
    expect(ancestryFeatTraitAllowed(humanFeat!, humanContext.ancestry, humanContext.heritage)).toBe(
      true
    );

    const cleric = buildSimulatedHero({
      name: "Focus Probe",
      className: "Cleric",
      ancestryName: "Human",
    });
    const clericContext = contextForDraft(cleric);
    const pool = focusSpellPool(spells, cleric, clericContext.classData!, clericContext);
    expect(pool.length).toBeGreaterThan(0);
    const wizardOnly = spells.find(
      (spell) =>
        spell.traits.includes("focus") &&
        spell.traits.includes("wizard") &&
        !spell.traits.includes("cleric")
    );
    expect(wizardOnly).toBeTruthy();
    expect(pool.some((spell) => spell.id === wizardOnly!.id)).toBe(false);

    const fighter = buildSimulatedHero({
      name: "No Focus",
      className: "Fighter",
      ancestryName: "Human",
    });
    const fighterContext = contextForDraft(fighter);
    expect(focusSpellPool(spells, fighter, fighterContext.classData!, fighterContext)).toHaveLength(
      0
    );
  });

  it("never selects cross-ancestry feats or foreign focus spells", () => {
    const feats = readCompendium<Feat>("feats.json");
    const spells = readCompendium<Spell>("spells.json").filter((spell) => spell.remaster);
    for (let index = 0; index < 18; index++) {
      const build = buildSimulatedCharacter({
        seed: 7000 + index,
        className: ALL_CLASSES[index % ALL_CLASSES.length],
        level: [1, 5, 10, 15, 20][index % 5],
      });
      const context = contextForDraft(build.draft);
      const allowedTraits = new Set(
        heritageFeatTraits(context.heritage, context.ancestry).map((trait) => trait.toLowerCase())
      );
      for (const featId of Object.values(build.draft.feats.ancestry)) {
        const feat = context.feats[featId] ?? feats.find((entry) => entry.id === featId);
        expect(feat, featId).toBeTruthy();
        expect(
          feat!.traits.some((trait) => allowedTraits.has(trait.toLowerCase())),
          `seed ${7000 + index}: ${feat!.name} does not match ${context.ancestry?.name}`
        ).toBe(true);
      }
      if (!context.classData) continue;
      const focusSpells = Object.values(context.spells).filter((spell) =>
        spell.traits.includes("focus")
      );
      const legalFocus = new Set(
        focusSpellPool(focusSpells, build.draft, context.classData, context).map(
          (spell) => spell.id
        )
      );
      for (const spellId of build.draft.spells.focus) {
        expect(legalFocus.has(spellId), `seed ${7000 + index}: foreign focus ${spellId}`).toBe(
          true
        );
      }
    }
  });

  it("keeps equipment and runes inside the level's starting wealth", () => {
    const cases = [
      { className: "Fighter", level: 1 },
      { className: "Wizard", level: 5 },
      { className: "Rogue", level: 10 },
      { className: "Cleric", level: 20 },
      { className: "Sorcerer", level: 20 },
    ] as const;
    for (const entry of cases) {
      const build = buildSimulatedCharacter({
        seed: 4242,
        className: entry.className,
        level: entry.level,
      });
      const context = contextForDraft(build.draft);
      const derived = computeCharacter(build.draft, context);
      expect(build.draft.wealthBudgetCp).toBe(startingWealthCp(entry.level));
      expect(derived.wealth.remaining, `${entry.className} L${entry.level}`).not.toBeNull();
      expect(derived.wealth.remaining!).toBeGreaterThanOrEqual(0);
      for (const gear of build.draft.equipment) {
        expect(context.equipment[gear.itemId]?.level ?? 0).toBeLessThanOrEqual(entry.level);
        for (const runeId of gear.runes ?? []) {
          expect(context.equipment[runeId]?.level ?? 0).toBeLessThanOrEqual(entry.level);
        }
      }
    }
  });

  it("uses the real contextForDraft for fresh builds", () => {
    const build = buildSimulatedCharacter({ seed: 4242, className: "Cleric", level: 20 });
    const real = contextForDraft(build.draft);
    expect(Object.keys(build.context.feats).sort()).toEqual(Object.keys(real.feats).sort());
    expect(Object.keys(build.context.spells).sort()).toEqual(Object.keys(real.spells).sort());
    expect(Object.keys(build.context.equipment).sort()).toEqual(Object.keys(real.equipment).sort());
    expect(build.context.background?.name).toBe(real.background?.name);
    expect(build.context.classData?.name).toBe(real.classData?.name);
  });

  it("threads the legacy content flag into fresh builds", () => {
    const build = buildSimulatedCharacter({
      seed: 4242,
      className: "Fighter",
      level: 5,
      legacy: true,
    });
    expect(build.draft.includeLegacy).toBe(true);
  });

  it("never stores more than one archetype dedication", () => {
    const classes = [
      "Fighter",
      "Wizard",
      "Cleric",
      "Rogue",
      "Bard",
      "Ranger",
      "Witch",
      "Monk",
    ] as const;
    for (let index = 0; index < 24; index++) {
      const build = buildSimulatedCharacter({
        seed: 6000 + index,
        className: classes[index % classes.length],
        level: [1, 5, 10, 15, 20][index % 5],
      });
      const context = contextForDraft(build.draft);
      const dedications = Object.values(context.feats).filter(
        (feat) =>
          feat.category === "class" &&
          feat.traits.includes("archetype") &&
          /\bdedication\b/i.test(feat.name)
      );
      expect(dedications.length, `seed ${6000 + index}`).toBeLessThanOrEqual(1);
    }
  });
});

describe("feat effect golden assertions", () => {
  const feats = readCompendium<Feat>("feats.json");

  function withFeat(featId: string, choice?: string, level = 1) {
    const build = buildSimulatedCharacter({
      seed: 4242,
      className: "Fighter",
      level,
      ancestryName: "Human",
      heritageName: "Skilled Human",
    });
    const baseline = computeCharacter(build.draft, contextForDraft(build.draft));
    const draft = structuredClone(build.draft);
    draft.feats.extras.push(featId);
    if (choice) draft.featChoices[featId] = [choice];
    const derived = computeCharacter(draft, contextForDraft(draft));
    return { build, draft, baseline, derived };
  }

  function expectApplied(featName: string, choice?: string, level = 1) {
    const feat = feats.find((entry) => entry.name === featName);
    expect(feat, featName).toBeTruthy();
    const { draft, baseline, derived } = withFeat(feat!.id, choice, level);
    const result = verifyFeatEffect(feat!, draft.level, baseline, derived, choice);
    expect(result.failed, `${featName}: ${result.failed.join("; ")}`).toHaveLength(0);
    expect(result.passed.length, `${featName}: no observable effect`).toBeGreaterThan(0);
    return { baseline, derived };
  }

  it("applies Toughness HP at the character's level", () => {
    const { baseline, derived } = expectApplied("Toughness", undefined, 5);
    expect(derived.maxHp - baseline.maxHp).toBe(5);
  });

  it("applies Fleet and Nimble Elf speed", () => {
    expect(expectApplied("Fleet").derived.speed).toBe(expectApplied("Fleet").baseline.speed + 5);
    const nimble = expectApplied("Nimble Elf");
    expect(nimble.derived.speed).toBe(nimble.baseline.speed + 5);
  });

  it("applies Incredible Initiative", () => {
    const { baseline, derived } = expectApplied("Incredible Initiative");
    expect(derived.initiative).toBe(baseline.initiative + 2);
  });

  it("applies Canny Acumen's chosen save", () => {
    const { baseline, derived } = expectApplied("Canny Acumen", "will");
    expect(derived.saves.will).toBe(baseline.saves.will + 2);
  });

  it("applies Skill Training and Additional Lore choices", () => {
    const probe = withFeat("feat:P6icK2DbRoZ3H6kc");
    const untrained = probe.derived.skills.find((skill) => skill.rank === 0)!.id;
    const { baseline, derived } = expectApplied("Skill Training", untrained);
    const before = baseline.skills.find((skill) => skill.id === untrained)!.rank;
    const after = derived.skills.find((skill) => skill.id === untrained)!.rank;
    expect(before).toBe(0);
    expect(after).toBe(1);

    const lore = expectApplied("Additional Lore", "Undead Lore");
    expect(lore.derived.lore.some((entry) => entry.name === "Undead Lore")).toBe(true);
  });

  it("applies a senses effect and detects a fully automated no-op", () => {
    const senses = expectApplied("Alabaster Eyes");
    expect(senses.derived.senses).toContain("darkvision");

    const tough = feats.find((entry) => entry.name === "Toughness")!;
    const build = buildSimulatedCharacter({ seed: 4242, className: "Fighter", level: 5 });
    const baseline = computeCharacter(build.draft, contextForDraft(build.draft));
    const noOp = verifyFeatEffect(tough, 5, baseline, baseline, null);
    expect(noOp.required).toBe(true);
    expect(noOp.failed.length).toBeGreaterThan(0);
  });
});

const ADVANCEMENT_CASES = [
  { className: "Fighter", seed: 4242 },
  { className: "Wizard", seed: 10_101 },
  { className: "Cleric", seed: 10_102 },
  { className: "Sorcerer", seed: 10_103 },
  { className: "Animist", seed: 10_104 },
  { className: "Monk", seed: 10_105 },
] as const;

function errorsFor(build: SimulatedCharacterBuild): string[] {
  return computeCharacter(build.draft, contextForDraft(build.draft))
    .validation.filter((issue) => issue.severity === "error")
    .map((issue) => issue.message);
}

function expectChoicesPreserved(previous: CharacterDraft, next: CharacterDraft): void {
  for (const key of [
    "ancestryId",
    "heritageId",
    "backgroundId",
    "classId",
    "deityId",
    "keyAbility",
  ] as const) {
    expect(next[key], key).toBe(previous[key]);
  }
  for (const key of ["ancestry", "background", "free"] as const) {
    expect(next.boosts[key], `${key} boosts`).toEqual(previous.boosts[key]);
  }
  for (const category of ["ancestry", "class", "skill", "general"] as const) {
    for (const [slot, featId] of Object.entries(previous.feats[category])) {
      expect(next.feats[category][slot], `${category} feat at level ${slot}`).toBe(featId);
    }
  }
  for (const [group, ids] of Object.entries(previous.classChoices)) {
    expect(next.classChoices[group], `class choice ${group}`).toEqual(ids);
  }
  for (const [group, ids] of Object.entries(previous.grantChoices)) {
    for (const id of ids) {
      expect(next.grantChoices[group] ?? [], `grant choice ${group}`).toContain(id);
    }
  }
  const fixedSkills = grantedTrainedSkills(next, contextForDraft(next));
  for (const [slot, skill] of Object.entries(previous.skills.increases)) {
    const nextSkill = next.skills.increases[slot];
    if (nextSkill === skill) continue;
    expect(
      fixedSkills.has(skill),
      `level ${slot} increase moved from ${skill} without new training`
    ).toBe(true);
  }
  for (const id of previous.spells.cantrips) {
    expect(next.spells.cantrips, `cantrip ${id}`).toContain(id);
  }
  for (const id of previous.spells.known) {
    expect(next.spells.known, `known spell ${id}`).toContain(id);
  }
  for (const id of previous.spells.focus) {
    expect(next.spells.focus, `focus spell ${id}`).toContain(id);
  }
  for (const entry of previous.equipment) {
    expect(
      next.equipment.some((candidate) => candidate.itemId === entry.itemId),
      `equipment ${entry.itemId}`
    ).toBe(true);
  }
}

describe("continuous simulated character advancement", () => {
  it.each(ADVANCEMENT_CASES)(
    "advances $className from level 1 to 20 without rerolling choices",
    ({ className, seed }) => {
      let build = buildSimulatedCharacter({ seed, className, level: 1 });
      for (let level = 2; level <= 20; level++) {
        const previous = build;
        build = advanceSimulatedCharacter({ previous, level, seed });
        expect(build.source, build.fallbackReason).toBe("advanced");
        expect(build.draft.level).toBe(level);
        expect(errorsFor(build), `${className} L${level}`).toHaveLength(0);
        expectChoicesPreserved(previous.draft, build.draft);
      }
      expect(build.draft.boosts.levels["5"]).toHaveLength(4);
      expect(build.draft.boosts.levels["10"]).toHaveLength(4);
      expect(build.draft.boosts.levels["15"]).toHaveLength(4);
      expect(build.draft.boosts.levels["20"]).toHaveLength(4);
      const derived = computeCharacter(build.draft, contextForDraft(build.draft));
      expect(derived.maxHp).toBeGreaterThan(0);
      expect(derived.ac).toBeGreaterThanOrEqual(10);
    }
  );

  it("can advance several levels at once", () => {
    const levelOne = buildSimulatedCharacter({ seed: 5150, className: "Cleric", level: 1 });
    const levelTwenty = advanceSimulatedCharacter({
      previous: levelOne,
      level: 20,
      seed: 5150,
    });
    expect(levelTwenty.source, levelTwenty.fallbackReason).toBe("advanced");
    expect(levelTwenty.draft.level).toBe(20);
    expect(errorsFor(levelTwenty)).toHaveLength(0);
    expect(levelTwenty.draft.spells.preparedByRank["10"]?.length ?? 0).toBeGreaterThan(0);
    expect(levelTwenty.draft.boosts.levels["20"]).toHaveLength(4);
  });

  it("keeps a dual-font cleric's font choice across level-ups", () => {
    let build = buildSimulatedCharacter({
      seed: 81_001,
      className: "Cleric",
      level: 1,
      deityName: "Abadar",
    });
    const fontChoice = build.draft.spells.fontChoice;
    expect(fontChoice).toBeTruthy();
    for (let level = 2; level <= 20; level++) {
      build = advanceSimulatedCharacter({ previous: build, level, seed: 81_001 });
      expect(build.source, build.fallbackReason).toBe("advanced");
      expect(build.draft.spells.fontChoice).toBe(fontChoice);
      expect(errorsFor(build), `Cleric L${level}`).toHaveLength(0);
    }
  });

  it("upgrades advancing characters with level-appropriate fundamental runes", () => {
    let build = buildSimulatedCharacter({ seed: 4242, className: "Fighter", level: 1 });
    for (let level = 2; level <= 20; level++) {
      build = advanceSimulatedCharacter({ previous: build, level, seed: 4242 });
    }
    const weapon = build.draft.equipment.find(
      (entry) => build.context.equipment[entry.itemId]?.weapon
    );
    const armor = build.draft.equipment.find(
      (entry) => build.context.equipment[entry.itemId]?.armor
    );
    expect(weapon?.runes?.length ?? 0).toBeGreaterThan(0);
    expect(armor?.runes?.length ?? 0).toBeGreaterThan(0);
    const derived = computeCharacter(build.draft, contextForDraft(build.draft));
    const weaponAttack = derived.attacks.find((attack) => attack.sourceItemId);
    expect(weaponAttack?.damageFormula).toMatch(/[2-9]d/);
  });

  it("is deterministic for the same previous build and seed", () => {
    const previous = buildSimulatedCharacter({ seed: 777, className: "Wizard", level: 1 });
    const first = advanceSimulatedCharacter({ previous, level: 5, seed: 777 });
    const second = advanceSimulatedCharacter({ previous, level: 5, seed: 777 });
    expect(JSON.stringify(second.draft)).toBe(JSON.stringify(first.draft));
  });
});

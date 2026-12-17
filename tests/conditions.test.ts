import { describe, expect, it } from "vitest";
import { applyConditionChanges, conditionModifiers } from "../src/shared/conditions";
import type { CharacterCondition } from "../src/shared/types";
import { emptyCharacterDraft } from "../src/shared/rules";

const condition = (name: string, value: number | null = null): CharacterCondition => ({
  name,
  value,
  duration: null,
});

describe("condition modifiers", () => {
  it("returns zeroes when no conditions are active", () => {
    const result = conditionModifiers([], { level: 5 });
    expect(result.ac).toBe(0);
    expect(result.perception).toBe(0);
    expect(result.allChecks).toBe(0);
    expect(result.maxHp).toBe(0);
    expect(result.speed).toBe(0);
    expect(result.incapacitated).toBe(false);
  });

  it("applies frightened to checks, DCs including AC, saves, and Perception", () => {
    const result = conditionModifiers([condition("Frightened", 2)], { level: 5 });
    expect(result.allChecks).toBe(-2);
    expect(result.checks.str).toBe(-2);
    expect(result.checks.wis).toBe(-2);
    expect(result.saves.fortitude).toBe(-2);
    expect(result.perception).toBe(-2);
    expect(result.ac).toBe(-2);
  });

  it("does not stack frightened and sickened status penalties", () => {
    const result = conditionModifiers([condition("Frightened", 1), condition("Sickened", 3)], {
      level: 5,
    });
    expect(result.allChecks).toBe(-3);
    expect(result.saves.reflex).toBe(-3);
  });

  it("applies clumsy to AC, Reflex, and Dexterity checks", () => {
    const result = conditionModifiers([condition("Clumsy", 2)], { level: 5 });
    expect(result.ac).toBe(-2);
    expect(result.saves.reflex).toBe(-2);
    expect(result.checks.dex).toBe(-2);
    expect(result.checks.str).toBe(0);
  });

  it("stacks a status AC penalty with the off-guard circumstance penalty", () => {
    const result = conditionModifiers([condition("Clumsy", 1), condition("Off-Guard")], {
      level: 5,
    });
    expect(result.ac).toBe(-3);
  });

  it("applies fatigued to AC and all saves", () => {
    const result = conditionModifiers([condition("Fatigued")], { level: 5 });
    expect(result.ac).toBe(-1);
    expect(result.saves.fortitude).toBe(-1);
    expect(result.saves.reflex).toBe(-1);
    expect(result.saves.will).toBe(-1);
  });

  it("reduces max HP and Fortitude for drained", () => {
    const result = conditionModifiers([condition("Drained", 2)], { level: 5 });
    expect(result.maxHp).toBe(-10);
    expect(result.saves.fortitude).toBe(-2);
    expect(result.checks.con).toBe(-2);
  });

  it("applies prone to AC and attack rolls", () => {
    const result = conditionModifiers([condition("Prone")], { level: 5 });
    expect(result.ac).toBe(-2);
    expect(result.attackCircumstance).toBe(-2);
  });

  it("applies blinded as a Perception penalty without off-guard AC", () => {
    const result = conditionModifiers([condition("Blinded")], { level: 5 });
    expect(result.perception).toBe(-4);
    expect(result.ac).toBe(0);
    expect(result.saves.will).toBe(0);
    expect(result.notes.some((note) => note.startsWith("Blinded:"))).toBe(true);
  });

  it("treats unconscious as AC/Reflex/Perception penalties plus incapacitation", () => {
    const result = conditionModifiers([condition("Unconscious")], { level: 5 });
    expect(result.ac).toBe(-6);
    expect(result.saves.reflex).toBe(-4);
    expect(result.saves.fortitude).toBe(0);
    expect(result.saves.will).toBe(0);
    expect(result.perception).toBe(-4);
    expect(result.incapacitated).toBe(true);
  });

  it("applies enfeebled to Strength damage and stupefied to Perception", () => {
    const enfeebled = conditionModifiers([condition("Enfeebled", 2)], { level: 5 });
    expect(enfeebled.checks.str).toBe(-2);
    expect(enfeebled.damage).toBe(-2);

    const stupefied = conditionModifiers([condition("Stupefied", 2)], { level: 5 });
    expect(stupefied.saves.will).toBe(-2);
    expect(stupefied.perception).toBe(-2);
  });

  it("makes confused characters off-guard", () => {
    const result = conditionModifiers([condition("Confused")], { level: 5 });
    expect(result.ac).toBe(-2);
    expect(result.incapacitated).toBe(false);
  });

  it("treats encumbered as clumsy 1 with a Speed penalty", () => {
    const result = conditionModifiers([condition("Encumbered")], { level: 5 });
    expect(result.ac).toBe(-1);
    expect(result.checks.dex).toBe(-1);
    expect(result.speed).toBe(-10);
  });

  it("parses a trailing value from imported condition names", () => {
    const result = conditionModifiers([condition("Frightened 2")], { level: 5 });
    expect(result.allChecks).toBe(-2);
  });

  it("exposes dying, wounded, doomed, and notes", () => {
    const result = conditionModifiers(
      [condition("Dying", 2), condition("Wounded", 1), condition("Doomed", 1)],
      { level: 5 }
    );
    expect(result.dying).toBe(2);
    expect(result.wounded).toBe(1);
    expect(result.doomed).toBe(1);
    expect(result.incapacitated).toBe(true);
    expect(result.notes.some((note) => note.startsWith("Dying 2:"))).toBe(true);
    expect(result.notes.some((note) => note.startsWith("Wounded 1:"))).toBe(true);
  });
});

describe("condition changes with Drained HP loss", () => {
  function hero(maxHp = 60) {
    const draft = emptyCharacterDraft("Drained Test");
    draft.level = 5;
    draft.play.hp = null;
    return { draft, maxHp };
  }

  it("loses level x value current HP when gaining Drained", () => {
    const { draft, maxHp } = hero(60);
    const next = applyConditionChanges(draft, [condition("Drained", 1)], { maxHp });
    expect(next.play.hp).toBe(55);
    expect(conditionModifiers(next.play.conditions, { level: 5 }).maxHp).toBe(-5);
  });

  it("loses additional current HP when Drained increases", () => {
    const { draft, maxHp } = hero(60);
    const drainedOne = applyConditionChanges(draft, [condition("Drained", 1)], { maxHp });
    const drainedTwo = applyConditionChanges(
      { ...drainedOne, play: { ...drainedOne.play, hp: 30 } },
      [condition("Drained", 2)],
      { maxHp: maxHp - 5 }
    );
    expect(drainedTwo.play.hp).toBe(25);
  });

  it("does not heal current HP when Drained decreases or ends", () => {
    const { draft, maxHp } = hero(60);
    const drainedTwo = applyConditionChanges(draft, [condition("Drained", 2)], { maxHp });
    expect(drainedTwo.play.hp).toBe(50);
    const drainedOne = applyConditionChanges(drainedTwo, [condition("Drained", 1)], {
      maxHp: 50,
    });
    expect(drainedOne.play.hp).toBe(50);
    expect(conditionModifiers(drainedOne.play.conditions, { level: 5 }).maxHp).toBe(-5);
    const cleared = applyConditionChanges(drainedOne, [], { maxHp: 55 });
    expect(cleared.play.hp).toBe(50);
  });

  it("leaves full and wounded HP unchanged for non-Drained condition edits", () => {
    const { draft, maxHp } = hero(60);
    const frightened = applyConditionChanges(draft, [condition("Frightened", 1)], { maxHp });
    expect(frightened.play.hp).toBeNull();
    const wounded = applyConditionChanges(
      { ...frightened, play: { ...frightened.play, hp: 32 } },
      [condition("Frightened", 1), condition("Prone")],
      { maxHp }
    );
    expect(wounded.play.hp).toBe(32);
  });
});

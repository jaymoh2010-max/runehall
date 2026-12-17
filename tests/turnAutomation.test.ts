import { describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";
import {
  dyingValue,
  resolveEndOfTurn,
  resolveStartOfTurn,
  resolveTokenEndOfTurn,
  type TurnAutomationRng,
} from "../src/shared/turnAutomation";
import { emptyTokenTurnEffects } from "../src/shared/tokenTurnEffects";
import type { CharacterCondition, CharacterDraft, CharacterPlay } from "../src/shared/types";

function sequence(values: number[]): TurnAutomationRng {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0;
}

function hero(
  conditions: CharacterCondition[] = [],
  hp = 20,
  heroPoints = 0,
  play: Partial<CharacterPlay> = {}
): CharacterDraft {
  const draft = emptyCharacterDraft("Automation Hero");
  return {
    ...draft,
    play: { ...draft.play, hp, conditions, heroPoints, ...play },
  };
}

function conditionValue(draft: CharacterDraft, name: string): number {
  const normalized = name.toLowerCase();
  for (const condition of draft.play.conditions) {
    const raw = String(condition.name ?? "").trim();
    const match = raw.match(/^(.*?)\s+(\d+)$/);
    if ((match?.[1] ?? raw).trim().toLowerCase() !== normalized) continue;
    return Number(match?.[2] ?? condition.value ?? 1);
  }
  return 0;
}

describe("start-of-turn automation", () => {
  it("does nothing for a character who is not dying", () => {
    const draft = hero();
    const result = resolveStartOfTurn(draft, 20, { rng: () => 0.99 });
    expect(result.recovery).toBeNull();
    expect(result.changed).toBe(false);
    expect(result.draft).toBe(draft);
  });

  it("critically succeeds a recovery check and gains wounded", () => {
    const draft = hero([{ name: "Dying", value: 2 }], 0);
    const result = resolveStartOfTurn(draft, 20, {
      rng: () => 0.99,
      labelPrefix: "Automation Hero",
    });
    expect(result.recovery?.d20).toBe(20);
    expect(result.recovery?.degree).toBe("critical-success");
    expect(result.recovery?.label).toBe("Automation Hero · Dying recovery check");
    expect(result.dyingBefore).toBe(2);
    expect(dyingValue(result.draft)).toBe(0);
    expect(conditionValue(result.draft, "wounded")).toBe(1);
    expect(result.ended).toBe(true);
    expect(result.dead).toBe(false);
  });

  it("still rolls the recovery check when Heroic Recovery is available and deferral is off", () => {
    const draft = hero([{ name: "Dying", value: 1 }], 0, 1);
    const result = resolveStartOfTurn(draft, 20, { rng: () => 0.99 });
    expect(result.recovery?.d20).toBe(20);
    expect(result.heroicRecoveryAvailable).toBe(true);
    expect(result.pendingRecovery).toBeNull();
    expect(result.changed).toBe(true);
    expect(result.dyingBefore).toBe(1);
    expect(result.notes).toContain("Heroic Recovery is available.");
  });

  it("defers the recovery check when Heroic Recovery is available", () => {
    const draft = hero([{ name: "Dying", value: 2 }], 0, 2);
    const result = resolveStartOfTurn(draft, 20, {
      deferRecoveryChoice: true,
      rng: () => 0,
    });
    expect(result.recovery).toBeNull();
    expect(result.pendingRecovery).toEqual({ recoveryDc: 12, heroPoints: 2 });
    expect(result.heroicRecoveryAvailable).toBe(true);
    expect(result.notes).toContain("Choose Heroic Recovery or roll a recovery check.");
    expect(result.dyingBefore).toBe(2);
    expect(dyingValue(result.draft)).toBe(2);
  });

  it("auto-rolls when there are no Hero Points to spend", () => {
    const draft = hero([{ name: "Dying", value: 1 }], 0, 0);
    const result = resolveStartOfTurn(draft, 20, {
      deferRecoveryChoice: true,
      rng: () => 0.99,
    });
    expect(result.recovery?.d20).toBe(20);
    expect(result.pendingRecovery).toBeNull();
  });

  it("does not defer when healing has already ended the dying condition", () => {
    const draft = hero([{ name: "Dying", value: 1 }], 0, 1, { fastHealing: 5 });
    const result = resolveStartOfTurn(draft, 20, { deferRecoveryChoice: true });
    expect(result.pendingRecovery).toBeNull();
    expect(result.healing).toBe(5);
    expect(dyingValue(result.draft)).toBe(0);
  });

  it("critically fails a recovery check and dies at the threshold", () => {
    const draft = hero([{ name: "Dying", value: 2 }], 0);
    const result = resolveStartOfTurn(draft, 20, { rng: () => 0 });
    expect(result.recovery?.d20).toBe(1);
    expect(result.recovery?.degree).toBe("critical-failure");
    expect(result.dead).toBe(true);
    expect(conditionValue(result.draft, "dead")).toBe(1);
  });

  it("regains fast healing and regeneration at the start of turn", () => {
    const draft = hero([], 10, 0, { fastHealing: 5, regeneration: 3 });
    const result = resolveStartOfTurn(draft, 30, { rng: () => 0.5 });
    expect(result.healing).toBe(8);
    expect(result.draft.play.hp).toBe(18);
    expect(result.changed).toBe(true);
    expect(result.recovery).toBeNull();
    expect(result.notes.some((note) => note.includes("Healed 8 HP"))).toBe(true);
  });

  it("does not heal above the maximum or resurrect the dead", () => {
    const full = hero([], 30, 0, { fastHealing: 5, regeneration: 3 });
    expect(resolveStartOfTurn(full, 30).changed).toBe(false);
    const dead = hero([{ name: "Dead" }], 0, 0, { fastHealing: 5, regeneration: 3 });
    const result = resolveStartOfTurn(dead, 30);
    expect(result.healing).toBe(0);
    expect(result.draft.play.hp).toBe(0);
    expect(result.dead).toBe(true);
  });

  it("heals a dying character above 0 before rolling a recovery check", () => {
    const draft = hero([{ name: "Dying", value: 1 }], 0, 0, { fastHealing: 5 });
    const result = resolveStartOfTurn(draft, 30, { rng: () => 0 });
    expect(result.healing).toBe(5);
    expect(result.draft.play.hp).toBe(5);
    expect(result.recovery).toBeNull();
    expect(result.dyingBefore).toBe(0);
    expect(result.ended).toBe(true);
    expect(result.dead).toBe(false);
    expect(conditionValue(result.draft, "dying")).toBe(0);
    expect(conditionValue(result.draft, "wounded")).toBe(1);
  });

  it("skips regeneration while suppressed, heals fast healing, and keeps suppression through the turn", () => {
    const draft = hero(
      [
        { name: "Dying", value: 1 },
        { name: "Regeneration Suppressed", value: null, duration: null },
      ],
      0,
      0,
      { fastHealing: 5, regeneration: 10, regenerationDeactivatedBy: ["fire"] }
    );
    const result = resolveStartOfTurn(draft, 30, { rng: () => 0.5 });
    expect(result.healing).toBe(5);
    expect(result.draft.play.hp).toBe(5);
    expect(result.changed).toBe(true);
    expect(result.notes.some((note) => note.includes("Regeneration suppressed"))).toBe(false);
    expect(conditionValue(result.draft, "regeneration suppressed")).toBe(1);
  });

  it("does not use suppressed regeneration to survive a failed recovery check", () => {
    const suppressed = hero(
      [
        { name: "Dying", value: 3 },
        { name: "Unconscious" },
        { name: "Regeneration Suppressed", value: null, duration: null },
      ],
      0,
      0,
      { regeneration: 10, regenerationDeactivatedBy: ["fire"] }
    );
    const fatal = resolveStartOfTurn(suppressed, 30, { rng: () => 0 });
    expect(fatal.dead).toBe(true);
    expect(conditionValue(fatal.draft, "dead")).toBe(1);

    const active = structuredClone(suppressed);
    active.play.conditions = active.play.conditions.filter(
      (condition) => condition.name !== "Regeneration Suppressed"
    );
    const saved = resolveStartOfTurn(active, 30, { rng: () => 0 });
    expect(saved.dead).toBe(false);
    expect(saved.draft.play.hp).toBe(10);
    expect(conditionValue(saved.draft, "dying")).toBe(0);
  });
});

describe("end-of-turn persistent damage", () => {
  it("applies damage once and removes the type on a successful flat check", () => {
    const draft = hero([], 20);
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, {
      rng: sequence([0.5, 0.99]),
      labelPrefix: "Automation Hero",
    });
    expect(result.totalDamage).toBe(4);
    expect(result.draft.play.hp).toBe(16);
    expect(result.rolls[0].damage.label).toBe("Automation Hero · Persistent fire damage");
    expect(result.rolls[0].flatCheck?.degree).toBe("critical-success");
    expect(result.rolls[0].ended).toBe(true);
    expect(result.draft.play.persistentDamage).toHaveLength(0);
  });

  it("keeps the type on a failed flat check", () => {
    const draft = hero([], 20);
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, { rng: sequence([0.5, 0]) });
    expect(result.totalDamage).toBe(4);
    expect(result.draft.play.persistentDamage).toHaveLength(1);
    expect(result.rolls[0].flatCheck?.degree).toBe("critical-failure");
    expect(result.rolls[0].ended).toBe(false);
  });

  it("sums multiple types, applies one damage event, and checks each type", () => {
    const draft = hero([], 30);
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
      { id: "pd-acid", formula: "1d6", type: "acid", dc: 15, notes: "" },
    ];
    // Damage 4 + 4, then a success and a failure.
    const result = resolveEndOfTurn(draft, 30, {
      rng: sequence([0.5, 0.5, 0.99, 0]),
    });
    expect(result.totalDamage).toBe(8);
    expect(result.draft.play.hp).toBe(22);
    expect(result.draft.play.persistentDamage.map((entry) => entry.type)).toEqual(["acid"]);
  });

  it("rolls one flat check per damage type even with duplicate instances", () => {
    const draft = hero([], 30);
    draft.play.persistentDamage = [
      { id: "pd-fire-a", formula: "1d6", type: "fire", dc: 15, notes: "" },
      { id: "pd-fire-b", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    // Two damage rolls (4 + 4), then one successful flat check. A second
    // check would consume the 0 and leave fire persistent.
    const result = resolveEndOfTurn(draft, 30, {
      rng: sequence([0.5, 0.5, 0.99, 0]),
    });
    expect(result.totalDamage).toBe(8);
    expect(result.rolls).toHaveLength(2);
    expect(result.rolls[0].flatCheck).toBe(result.rolls[1].flatCheck);
    expect(result.rolls[0].ended).toBe(true);
    expect(result.rolls[1].ended).toBe(true);
    expect(result.draft.play.persistentDamage).toHaveLength(0);
  });

  it("consumes temporary HP before real HP", () => {
    const draft = hero([], 20);
    draft.play.tempHp = 5;
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, { rng: sequence([0.5, 0.99]) });
    expect(result.draft.play.tempHp).toBe(1);
    expect(result.draft.play.hp).toBe(20);
  });

  it("stops before the flat check when persistent damage kills", () => {
    const draft = hero([{ name: "Dying", value: 3 }], 0);
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, { rng: () => 0.99 });
    expect(result.dead).toBe(true);
    expect(result.rolls[0].flatCheck).toBeNull();
    expect(conditionValue(result.draft, "dead")).toBe(1);
  });

  it("automatically fails DC 21+ and succeeds DC 1 or lower flat checks", () => {
    const impossible = hero([], 20);
    impossible.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 21, notes: "" },
    ];
    const failed = resolveEndOfTurn(impossible, 30, { rng: sequence([0.5, 0.99]) });
    expect(failed.rolls[0].flatCheck?.degree).toBe("failure");
    expect(failed.rolls[0].ended).toBe(false);
    expect(failed.draft.play.persistentDamage).toHaveLength(1);

    const trivial = hero([], 20);
    trivial.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 1, notes: "" },
    ];
    const succeeded = resolveEndOfTurn(trivial, 30, { rng: sequence([0.5, 0]) });
    expect(succeeded.rolls[0].flatCheck?.degree).toBe("success");
    expect(succeeded.rolls[0].ended).toBe(true);
    expect(succeeded.draft.play.persistentDamage).toHaveLength(0);
  });

  it("ignores invalid persistent formulas", () => {
    const draft = hero([], 20);
    draft.play.persistentDamage = [
      { id: "pd-bad", formula: "not-a-formula", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, { rng: () => 0.5 });
    expect(result.changed).toBe(false);
    expect(result.rolls).toHaveLength(0);
  });

  it("suppresses regeneration when matching persistent damage lands", () => {
    const draft = hero([], 20, 0, {
      regeneration: 5,
      regenerationDeactivatedBy: ["fire"],
    });
    draft.play.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const end = resolveEndOfTurn(draft, 30, { rng: sequence([0.5, 0]) });
    expect(end.draft.play.hp).toBe(16);
    expect(conditionValue(end.draft, "regeneration suppressed")).toBe(1);

    const start = resolveStartOfTurn(end.draft, 30, { rng: () => 0.5 });
    expect(start.healing).toBe(0);
    expect(start.draft.play.hp).toBe(16);
    expect(start.changed).toBe(false);
    expect(conditionValue(start.draft, "regeneration suppressed")).toBe(1);

    const renewed = resolveEndOfTurn(start.draft, 30, { rng: () => 0.5 });
    expect(conditionValue(renewed.draft, "regeneration suppressed")).toBe(1);

    const next = structuredClone(renewed.draft);
    next.play.persistentDamage = [];
    const nextEnd = resolveEndOfTurn(next, 30, { rng: () => 0.5 });
    expect(nextEnd.changed).toBe(true);
    expect(nextEnd.notes).toContain("Regeneration suppression ends.");
    expect(conditionValue(nextEnd.draft, "regeneration suppressed")).toBe(0);
  });

  it("keeps a regenerating character below the death threshold", () => {
    const draft = hero([{ name: "Dying", value: 3 }], 0, 0, {
      regeneration: 5,
      regenerationDeactivatedBy: ["fire"],
    });
    draft.play.persistentDamage = [
      { id: "pd-cold", formula: "1d6", type: "cold", dc: 15, notes: "" },
    ];
    const result = resolveEndOfTurn(draft, 30, { rng: sequence([0.99, 0.5]) });
    expect(result.dead).toBe(false);
    expect(result.draft.play.hp).toBe(0);
    expect(conditionValue(result.draft, "dying")).toBe(3);
    expect(conditionValue(result.draft, "dead")).toBe(0);
  });
});

describe("unlinked token persistent damage", () => {
  it("applies damage adjustments per type and keeps the raw roll", () => {
    const effects = emptyTokenTurnEffects();
    effects.persistentDamage = [
      { id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" },
      { id: "pd-acid", formula: "1d6", type: "acid", dc: 15, notes: "" },
    ];
    const result = resolveTokenEndOfTurn(effects, {
      // 4 fire + 4 acid damage, then two successful flat checks.
      rng: sequence([0.5, 0.5, 0.99, 0.99]),
      adjustDamage: (amount, type) =>
        type === "fire"
          ? { amount: Math.max(0, amount - 5), notes: ["Resistance 5 to fire."] }
          : { amount, notes: [] },
    });
    expect(result.totalDamage).toBe(4);
    expect(result.notes).toContain("Resistance 5 to fire.");
    expect(result.rolls[0].damage.total).toBe(4);
    expect(result.rolls[0].appliedDamage).toBe(0);
    expect(result.rolls[1].appliedDamage).toBe(4);
    expect(result.remaining).toHaveLength(0);
    expect(result.changed).toBe(true);
  });

  it("rolls one flat check per type for duplicate unlinked token instances", () => {
    const effects = emptyTokenTurnEffects();
    effects.persistentDamage = [
      { id: "pd-fire-a", formula: "1d6", type: "fire", dc: 15, notes: "" },
      { id: "pd-fire-b", formula: "1d6", type: "fire", dc: 15, notes: "" },
    ];
    const result = resolveTokenEndOfTurn(effects, {
      rng: sequence([0.5, 0.5, 0.99, 0]),
    });
    expect(result.totalDamage).toBe(8);
    expect(result.rolls[0].flatCheck).toBe(result.rolls[1].flatCheck);
    expect(result.rolls.every((roll) => roll.ended)).toBe(true);
    expect(result.remaining).toHaveLength(0);
  });

  it("treats immunity as zero damage but still attempts the flat check", () => {
    const effects = emptyTokenTurnEffects();
    effects.persistentDamage = [{ id: "pd-fire", formula: "1d6", type: "fire", dc: 15, notes: "" }];
    const result = resolveTokenEndOfTurn(effects, {
      rng: sequence([0.99, 0]),
      adjustDamage: () => ({ amount: 0, notes: ["Immune to fire."] }),
    });
    expect(result.totalDamage).toBe(0);
    expect(result.changed).toBe(false);
    expect(result.notes).toContain("Immune to fire.");
    expect(result.remaining).toHaveLength(1);
    expect(result.rolls[0].appliedDamage).toBe(0);
  });
});

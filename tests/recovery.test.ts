import { describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";
import {
  BATTLE_MEDICINE_IMMUNITY_MS,
  ROBUST_HEALTH_BATTLE_MEDICINE_IMMUNITY_MS,
  applyRecoveryToDraft,
  clearRecoveryImmunities,
  hasRecoveryFeat,
  isImmuneToBattleMedicine,
  medicineRank,
  recoveryDcsForRank,
  recoveryHealingFormula,
  stabilizeDc,
} from "../src/shared/recovery";
import type { DerivedCharacter } from "../src/shared/types";

function hero(hp = 20, maxHp = 50) {
  const draft = emptyCharacterDraft("Recovery Test");
  draft.level = 5;
  draft.play.hp = hp;
  return draft;
}

function dyingHero(dying = 2) {
  const draft = hero(0);
  draft.play.conditions = [
    { name: "Dying", value: dying, duration: null },
    { name: "Unconscious", value: null, duration: null },
    { name: "Wounded", value: 1, duration: null },
  ];
  return draft;
}

function apply(
  draft: ReturnType<typeof hero>,
  overrides: Partial<Parameters<typeof applyRecoveryToDraft>[0]> = {}
) {
  return applyRecoveryToDraft({
    draft,
    maxHp: 50,
    level: 5,
    activity: "treat-wounds",
    degree: "success",
    healing: 10,
    healerId: "healer-1",
    ...overrides,
  });
}

describe("recovery DCs and healing", () => {
  it("only offers the DCs unlocked by the healer's Medicine rank", () => {
    expect(recoveryDcsForRank(0)).toEqual([]);
    expect(recoveryDcsForRank(1)).toEqual([15]);
    expect(recoveryDcsForRank(2)).toEqual([15, 20]);
    expect(recoveryDcsForRank(3)).toEqual([15, 20, 30]);
    expect(recoveryDcsForRank(4)).toEqual([15, 20, 30, 40]);
    expect(recoveryDcsForRank(4, "stabilize")).toEqual([]);
    expect(stabilizeDc(2)).toBe(17);
  });

  it("uses the Treat Wounds healing table", () => {
    expect(recoveryHealingFormula(15)).toBe("2d8");
    expect(recoveryHealingFormula(20)).toBe("2d8+10");
    expect(recoveryHealingFormula(30)).toBe("2d8+30");
    expect(recoveryHealingFormula(40)).toBe("2d8+50");
    expect(recoveryHealingFormula(15, true)).toBe("4d8");
    expect(recoveryHealingFormula(20, true)).toBe("4d8+10");
    expect(recoveryHealingFormula(30, true)).toBe("4d8+30");
    expect(recoveryHealingFormula(40, true)).toBe("4d8+50");
    expect(recoveryHealingFormula(14)).toBeNull();
  });

  it("reads the Medicine rank from derived skills", () => {
    expect(
      medicineRank({
        skills: [
          { id: "medicine", name: "Medicine", ability: "wis", rank: 3, mod: 12, trained: true },
        ],
      } as Pick<DerivedCharacter, "skills">)
    ).toBe(3);
  });

  it("detects Robust Health and Continual Recovery from selected or granted feats", () => {
    const derived = {
      selectedFeats: [{ name: "Robust Health" }],
      grantedFeats: [{ name: "Continual Recovery", id: null }],
    };
    expect(hasRecoveryFeat(derived as never, "Robust Health")).toBe(true);
    expect(hasRecoveryFeat(derived as never, "Continual Recovery")).toBe(true);
    expect(hasRecoveryFeat(derived as never, "Battle Medicine")).toBe(false);
  });
});

describe("Treat Wounds", () => {
  it("heals on success and marks the target immune", () => {
    const result = apply(hero(20), { degree: "success", healing: 10 });
    expect(result.healed).toBe(10);
    expect(result.draft.play.hp).toBe(30);
    expect(result.draft.play.treatWoundsImmune).toBe(true);
    expect(result.notes.join(" ")).toContain("immune");
  });

  it("uses the rolled critical healing row and adds Robust Health once", () => {
    const result = apply(hero(10), {
      degree: "critical-success",
      healing: 10,
      robustHealth: true,
    });
    expect(result.healed).toBe(15);
    expect(result.draft.play.hp).toBe(25);
  });

  it("removes wounded on a successful Treat Wounds", () => {
    const draft = hero(20);
    draft.play.conditions = [{ name: "Wounded", value: 2, duration: null }];
    const result = apply(draft, { degree: "success", healing: 10 });
    expect(result.draft.play.conditions.some((entry) => entry.name === "Wounded")).toBe(false);
  });

  it("deals 1d8 damage on a critical failure", () => {
    const result = apply(hero(20), {
      degree: "critical-failure",
      healing: 10,
      damage: 6,
    });
    expect(result.healed).toBe(0);
    expect(result.damage).toBe(6);
    expect(result.draft.play.hp).toBe(14);
  });

  it("does not heal on failure but still applies the immunity", () => {
    const result = apply(hero(20), { degree: "failure", healing: 10 });
    expect(result.healed).toBe(0);
    expect(result.draft.play.hp).toBe(20);
    expect(result.draft.play.treatWoundsImmune).toBe(true);
  });
});

describe("Battle Medicine", () => {
  it("shares the healing table and records a timed healer-specific immunity", () => {
    const result = apply(hero(20), {
      activity: "battle-medicine",
      degree: "success",
      healing: 12,
      now: 1_000_000,
    });
    expect(result.healed).toBe(12);
    expect(result.draft.play.battleMedicineImmunities).toEqual([
      { healerId: "healer-1", expiresAt: 1_000_000 + BATTLE_MEDICINE_IMMUNITY_MS },
    ]);
    expect(isImmuneToBattleMedicine(result.draft, "healer-1", 1_000_000)).toBe(true);
    expect(
      isImmuneToBattleMedicine(result.draft, "healer-1", 1_000_000 + BATTLE_MEDICINE_IMMUNITY_MS)
    ).toBe(false);
    expect(result.draft.play.treatWoundsImmune).toBe(false);
  });

  it("uses a one-hour immunity with Robust Health", () => {
    const result = apply(hero(20), {
      activity: "battle-medicine",
      degree: "success",
      healing: 12,
      now: 2_000_000,
      robustHealth: true,
    });
    expect(result.draft.play.battleMedicineImmunities).toEqual([
      { healerId: "healer-1", expiresAt: 2_000_000 + ROBUST_HEALTH_BATTLE_MEDICINE_IMMUNITY_MS },
    ]);
  });

  it("does not damage the target on a critical failure", () => {
    const result = apply(hero(20), {
      activity: "battle-medicine",
      degree: "critical-failure",
      damage: 8,
      now: 1_000_000,
    });
    expect(result.damage).toBe(0);
    expect(result.draft.play.hp).toBe(20);
    expect(result.draft.play.battleMedicineImmunities).toEqual([
      { healerId: "healer-1", expiresAt: 1_000_000 + BATTLE_MEDICINE_IMMUNITY_MS },
    ]);
  });
});

describe("Stabilize", () => {
  it("ends dying and increases wounded while leaving the target unconscious at 0 HP", () => {
    const result = apply(dyingHero(2), {
      activity: "stabilize",
      degree: "success",
    });
    expect(result.draft.play.hp).toBe(0);
    expect(result.draft.play.conditions.some((entry) => entry.name === "Dying")).toBe(false);
    expect(result.draft.play.conditions.some((entry) => entry.name === "Unconscious")).toBe(true);
    expect(result.draft.play.conditions.find((entry) => entry.name === "Wounded")?.value).toBe(2);
  });

  it("treats a critical success like a success (no 1 HP heal)", () => {
    const result = apply(dyingHero(1), {
      activity: "stabilize",
      degree: "critical-success",
    });
    expect(result.draft.play.hp).toBe(0);
    expect(result.draft.play.conditions.some((entry) => entry.name === "Dying")).toBe(false);
    expect(result.draft.play.conditions.some((entry) => entry.name === "Unconscious")).toBe(true);
    expect(result.draft.play.conditions.find((entry) => entry.name === "Wounded")?.value).toBe(2);
  });

  it("increases dying on a critical failure and can kill at the threshold", () => {
    const increased = apply(dyingHero(1), {
      activity: "stabilize",
      degree: "critical-failure",
    });
    expect(increased.draft.play.conditions.find((entry) => entry.name === "Dying")?.value).toBe(2);
    expect(increased.draft.play.conditions.some((entry) => entry.name === "Dead")).toBe(false);

    const dead = apply(dyingHero(3), {
      activity: "stabilize",
      degree: "critical-failure",
    });
    const deadConditions = dead.draft.play.conditions.map((entry) => entry.name);
    expect(deadConditions).toContain("Dead");
    expect(deadConditions).not.toContain("Dying");
    expect(deadConditions).not.toContain("Unconscious");
    expect(deadConditions).not.toContain("Doomed");
  });

  it("does nothing to a target that is not dying", () => {
    const result = apply(hero(20), { activity: "stabilize", degree: "success" });
    expect(result.draft.play.hp).toBe(20);
    expect(result.notes.join(" ")).toContain("not dying");
  });
});

describe("recovery immunity reset", () => {
  it("clears both immunity types together", () => {
    const draft = hero(20);
    draft.play.treatWoundsImmune = true;
    draft.play.battleMedicineImmunities = [{ healerId: "healer-1", expiresAt: 5_000_000 }];
    const cleared = clearRecoveryImmunities(draft);
    expect(cleared.play.treatWoundsImmune).toBe(false);
    expect(cleared.play.battleMedicineImmunities).toEqual([]);
  });
});

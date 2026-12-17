import { describe, expect, it } from "vitest";
import {
  describeRollApplyEffect,
  planTokenRollEffect,
  sanitizeRollApplyEffect,
} from "../src/server/rollApply";
import type { TokenRow } from "../src/server/db";

function token(overrides: Partial<TokenRow> = {}): TokenRow {
  return {
    id: "tok_1",
    scene_id: "scene_1",
    name: "Training Dummy",
    image_url: null,
    character_id: null,
    encounter_id: null,
    monster_id: null,
    owner_id: null,
    x: 0,
    y: 0,
    size: 1,
    vision_radius: 60,
    light_radius: 0,
    light_color: "#ffffff",
    vision_mode: "normal",
    color: "#ffffff",
    hp_current: 20,
    hp_max: 20,
    ac: 15,
    initiative_bonus: null,
    group_id: null,
    group_name: null,
    mounted_on_id: null,
    conditions: "[]",
    turn_effects: "{}",
    hidden: 0,
    locked: 0,
    sort_order: 0,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

describe("roll-card effect sanitization", () => {
  it("normalizes damage metadata and rejects zero amounts", () => {
    const sanitized = sanitizeRollApplyEffect({
      kind: "damage",
      amount: 7.6,
      damageType: " FIRE ",
      critical: true,
      magical: false,
      material: " Cold-Iron ",
    });
    expect(sanitized).toEqual({
      ok: true,
      effect: {
        kind: "damage",
        amount: 8,
        damageType: "fire",
        critical: true,
        nonlethal: false,
        area: false,
        material: "cold-iron",
        magical: false,
        precision: false,
        splash: false,
      },
    });
    expect(sanitizeRollApplyEffect({ kind: "damage", amount: 0 })).toEqual({
      ok: false,
      error: "Enter a damage amount greater than zero.",
    });
  });

  it("keeps healing amounts positive and parses condition values", () => {
    expect(sanitizeRollApplyEffect({ kind: "heal", amount: 4 })).toEqual({
      ok: true,
      effect: { kind: "heal", amount: 4 },
    });
    expect(sanitizeRollApplyEffect({ kind: "heal", amount: 0 }).ok).toBe(false);
    expect(
      sanitizeRollApplyEffect({
        kind: "condition",
        name: "Frightened 2",
        value: null,
        duration: 3,
      })
    ).toEqual({
      ok: true,
      effect: { kind: "condition", name: "Frightened", value: 2, duration: 3 },
    });
    expect(
      sanitizeRollApplyEffect({ kind: "condition", name: "  ", value: null, duration: null }).ok
    ).toBe(false);
  });

  it("describes effects for audit and undo labels", () => {
    expect(
      describeRollApplyEffect({ kind: "damage", amount: 9, damageType: "fire", critical: true })
    ).toBe("9 fire damage (critical)");
    expect(describeRollApplyEffect({ kind: "damage", amount: 3 })).toBe("3 untyped damage");
    expect(describeRollApplyEffect({ kind: "heal", amount: 5 })).toBe("5 healing");
    expect(
      describeRollApplyEffect({ kind: "condition", name: "Frightened", value: 2, duration: 3 })
    ).toBe("Frightened condition 2");
  });
});

describe("unlinked token roll-card planning", () => {
  it("plans damage, healing, and conditions without mutating the row", () => {
    const target = token();
    const damaged = planTokenRollEffect(target, {
      kind: "damage",
      amount: 4,
      damageType: "fire",
    });
    expect(damaged.ok).toBe(true);
    if (damaged.ok) {
      expect(damaged.plan.nextHp).toBe(16);
      expect(damaged.plan.preview.hpAfter).toBe(16);
      expect(damaged.plan.preview.amount).toBe(4);
      expect(damaged.plan.changed).toBe(true);
    }
    expect(target.hp_current).toBe(20);

    const healed = planTokenRollEffect(token({ hp_current: 5 }), { kind: "heal", amount: 4 });
    expect(healed.ok).toBe(true);
    if (healed.ok) {
      expect(healed.plan.nextHp).toBe(9);
      expect(healed.plan.preview.amount).toBe(4);
    }

    const conditioned = planTokenRollEffect(token(), {
      kind: "condition",
      name: "Frightened",
      value: 2,
      duration: 3,
    });
    expect(conditioned.ok).toBe(true);
    if (conditioned.ok) {
      expect(conditioned.plan.preview.conditionsAfter).toEqual(["Frightened 2 (3r)"]);
      expect(conditioned.plan.changed).toBe(true);
    }
  });

  it("replaces an existing condition and reports no-op heals or missing HP", () => {
    const replaced = planTokenRollEffect(
      token({ conditions: JSON.stringify([{ name: "Frightened", value: 1 }]) }),
      { kind: "condition", name: "Frightened", value: 3, duration: null }
    );
    expect(replaced.ok).toBe(true);
    if (replaced.ok) {
      expect(replaced.plan.preview.conditionsAfter).toEqual(["Frightened 3"]);
    }
    const fullHeal = planTokenRollEffect(token(), { kind: "heal", amount: 5 });
    expect(fullHeal.ok).toBe(true);
    if (fullHeal.ok) {
      expect(fullHeal.plan.changed).toBe(false);
      expect(fullHeal.plan.preview.hpAfter).toBe(20);
    }
    const noHp = planTokenRollEffect(token({ hp_max: null }), { kind: "damage", amount: 2 });
    expect(noHp.ok).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { applyDamageDefenses, applyDamageDefensesToParts } from "../src/shared/damageDefenses";

describe("monster damage defenses", () => {
  it("applies resistance, weakness, and immunity by type", () => {
    expect(
      applyDamageDefenses({
        amount: 12,
        damageType: "fire",
        resistances: [{ type: "fire", value: 5 }],
      })
    ).toEqual({ amount: 7, notes: ["Resistance 5 to fire"] });

    expect(
      applyDamageDefenses({
        amount: 12,
        damageType: "cold",
        weaknesses: [{ type: "cold", value: 10 }],
      })
    ).toEqual({ amount: 22, notes: ["Weakness 10 to cold"] });

    expect(
      applyDamageDefenses({
        amount: 12,
        damageType: "poison",
        immunities: ["poison"],
      })
    ).toEqual({ amount: 0, notes: ["Immune to poison"] });
  });

  it("uses the highest matching resistance and weakness", () => {
    expect(
      applyDamageDefenses({
        amount: 20,
        damageType: "slashing",
        resistances: [
          { type: "slashing", value: 5 },
          { type: "all", value: 3 },
        ],
        weaknesses: [{ type: "slashing", value: 2 }],
      }).amount
    ).toBe(17);
  });

  it("applies all-damage resistance to untyped damage", () => {
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "untyped",
        resistances: [{ type: "all", value: 5 }],
      })
    ).toEqual({ amount: 5, notes: ["Resistance 5 to all"] });
  });

  it("applies physical resistance to physical damage types", () => {
    expect(
      applyDamageDefenses({
        amount: 12,
        damageType: "slashing",
        resistances: [{ type: "physical", value: 5 }],
      })
    ).toEqual({ amount: 7, notes: ["Resistance 5 to physical"] });
  });

  it("applies weakness before resistance", () => {
    expect(
      applyDamageDefenses({
        amount: 3,
        damageType: "fire",
        resistances: [{ type: "all", value: 10 }],
        weaknesses: [{ type: "fire", value: 5 }],
      }).amount
    ).toBe(0);
  });

  it("treats nonlethal immunity as a damage immunity", () => {
    expect(
      applyDamageDefenses({
        amount: 8,
        damageType: "bludgeoning",
        nonlethal: true,
        immunities: ["nonlethal-attacks"],
      })
    ).toEqual({ amount: 0, notes: ["Immune to nonlethal-attacks"] });
  });

  it("applies trait-derived construct, mindless, and swarm defenses", () => {
    expect(
      applyDamageDefenses({ amount: 10, damageType: "poison", traits: ["construct", "mindless"] })
        .amount
    ).toBe(0);
    expect(
      applyDamageDefenses({ amount: 10, damageType: "mental", traits: ["mindless"] }).amount
    ).toBe(0);
    expect(
      applyDamageDefenses({ amount: 10, damageType: "slashing", traits: ["construct"] }).amount
    ).toBe(10);
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "piercing",
        precision: true,
        traits: ["swarm"],
      }).amount
    ).toBe(0);
  });

  it("applies category weaknesses, critical immunity, material exceptions, and doubleVs", () => {
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "fire",
        area: true,
        weaknesses: [{ type: "area-damage", value: 5 }],
      }).amount
    ).toBe(15);
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "fire",
        weaknesses: [{ type: "area-damage", value: 5 }],
      }).amount
    ).toBe(10);
    expect(
      applyDamageDefenses({
        amount: 20,
        damageType: "slashing",
        critical: true,
        immunities: ["critical-hits"],
      })
    ).toEqual({
      amount: 10,
      notes: ["Critical hit immunity ignores critical doubling"],
    });
    expect(
      applyDamageDefenses({
        amount: 20,
        damageType: "slashing",
        critical: true,
        immunities: ["critical-hits", "slashing"],
      }).amount
    ).toBe(0);
    expect(
      applyDamageDefenses({
        amount: 20,
        damageType: "slashing",
        material: "adamantine",
        resistances: [{ type: "physical", value: 5, exceptions: ["adamantine"] }],
      }).amount
    ).toBe(20);
    const nonMagical = applyDamageDefenses({
      amount: 30,
      damageType: "slashing",
      magical: false,
      resistances: [{ type: "all-damage", value: 10, doubleVs: ["non-magical"] }],
    });
    expect(nonMagical.amount).toBe(10);
    expect(nonMagical.notes).toContain("Resistance 20 to all-damage");
    expect(
      applyDamageDefenses({
        amount: 30,
        damageType: "slashing",
        magical: true,
        resistances: [{ type: "all-damage", value: 10, doubleVs: ["non-magical"] }],
      }).amount
    ).toBe(20);
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "fire",
        splash: true,
        weaknesses: [{ type: "splash-damage", value: 5 }],
      }).amount
    ).toBe(15);
    expect(
      applyDamageDefenses({
        amount: 10,
        damageType: "fire",
        weaknesses: [{ type: "splash-damage", value: 5 }],
      }).amount
    ).toBe(10);
  });

  it("applies broad resistance once to a multi-component effect", () => {
    const result = applyDamageDefensesToParts(
      {
        amount: 0,
        resistances: [{ type: "all-damage", value: 5 }],
      },
      [
        { amount: 10, damageType: "fire" },
        { amount: 10, damageType: "bludgeoning", magical: true },
      ]
    );
    expect(result.amount).toBe(15);
    expect(result.notes).toEqual(["Resistance 5 to all-damage"]);

    expect(
      applyDamageDefensesToParts(
        {
          amount: 0,
          resistances: [{ type: "physical", value: 5 }],
        },
        [
          { amount: 12, damageType: "slashing" },
          { amount: 10, damageType: "fire" },
        ]
      ).amount
    ).toBe(17);
  });

  it("applies weakness once before a multi-component resistance cap", () => {
    expect(
      applyDamageDefensesToParts(
        {
          amount: 0,
          weaknesses: [{ type: "fire", value: 5 }],
          resistances: [{ type: "fire", value: 20 }],
        },
        [
          { amount: 5, damageType: "fire" },
          { amount: 5, damageType: "fire" },
        ]
      ).amount
    ).toBe(0);

    expect(
      applyDamageDefensesToParts(
        {
          amount: 0,
          weaknesses: [{ type: "physical", value: 5 }],
          resistances: [{ type: "all-damage", value: 20 }],
        },
        [
          { amount: 10, damageType: "slashing" },
          { amount: 10, damageType: "piercing" },
        ]
      ).amount
    ).toBe(5);
  });

  it("halves damage for critical immunity before applying resistance", () => {
    const result = applyDamageDefensesToParts(
      {
        amount: 0,
        critical: true,
        immunities: ["critical-hits"],
        resistances: [{ type: "fire", value: 5 }],
      },
      [
        { amount: 20, damageType: "slashing" },
        { amount: 10, damageType: "fire" },
      ]
    );
    expect(result.amount).toBe(10);
  });
});

import { describe, expect, it } from "vitest";
import {
  applyAttackPenalty,
  applyRollMode,
  describeRoll,
  getDegreeOfSuccess,
  rollFormula,
  secureRandom,
  validateFormula,
} from "../src/shared/dice";

function sequence(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length];
}

describe("attack penalties", () => {
  it("shifts a d20 attack bonus by the multiple attack penalty", () => {
    expect(applyAttackPenalty("1d20+7", 5)).toBe("1d20+2");
    expect(applyAttackPenalty("1d20+3", 5)).toBe("1d20-2");
    expect(applyAttackPenalty("1d20+7", 10)).toBe("1d20-3");
    expect(applyAttackPenalty("1d20+7", 4)).toBe("1d20+3");
  });
});

describe("roll modes", () => {
  it("turns the first d20 into advantage or disadvantage", () => {
    expect(applyRollMode("1d20+5", "advantage")).toBe("2d20kh1+5");
    expect(applyRollMode("1d20+5", "disadvantage")).toBe("2d20kl1+5");
    expect(applyRollMode("d20", "advantage")).toBe("2d20kh1");
    expect(applyRollMode("1D20 + 5", "disadvantage")).toBe("2d20kl1 + 5");
  });

  it("leaves non-d20, multiple-d20, and already-kept formulas alone", () => {
    expect(applyRollMode("1d8+3", "advantage")).toBe("1d8+3");
    expect(applyRollMode("2d20+5", "advantage")).toBe("2d20+5");
    expect(applyRollMode("1d200", "advantage")).toBe("1d200");
    expect(applyRollMode("2d20kh1+5", "advantage")).toBe("2d20kh1+5");
  });

  it("returns the formula unchanged in normal mode", () => {
    expect(applyRollMode("1d20+5", "normal")).toBe("1d20+5");
  });
});

describe("dice engine", () => {
  it("rolls dice and adds constants", () => {
    const result = rollFormula("2d6+3", { rng: sequence([0, 0.5]) });
    expect(result.total).toBe(1 + 4 + 3);
    expect(result.terms[0].results).toEqual([1, 4]);
    expect(result.breakdown).toContain("2d6");
  });

  it("supports parentheses and multiplication", () => {
    const result = rollFormula("2*(1d8+2)", { rng: () => 0.5 });
    expect(result.total).toBe(2 * (5 + 2));
    expect(result.breakdown).toContain("(1d8 (5) + 2)");
    expect(result.breakdown).toContain("*");
  });

  it("keeps the signs and operators in the breakdown", () => {
    expect(rollFormula("1d20-5", { rng: () => 0.5 }).breakdown).toBe("1d20 (11) - 5");
    expect(rollFormula("1d20-1d4", { rng: sequence([0.5, 0.5]) }).breakdown).toBe(
      "1d20 (11) - 1d4 (3)"
    );
  });

  it("describes negative modifiers with a minus sign", () => {
    const result = rollFormula("1d20-5", { rng: () => 0.5 });
    expect(describeRoll(result)).toBe("1d20 (11) - 5");
    expect(describeRoll(rollFormula("1d20-5+3", { rng: () => 0.5 }))).toBe("1d20 (11) - 5 + 3");
  });

  it("keeps the highest die and uses it for natural 20 checks", () => {
    const result = rollFormula("2d20kh1", {
      rng: sequence([0.1, 0.99]),
      dc: 15,
    });
    expect(result.d20).toBe(20);
    expect(result.total).toBe(20);
    expect(result.degree).toBe("critical-success");
  });

  it("supports the lowest-die notation for misfortune", () => {
    const result = rollFormula("2d20kl1", { rng: sequence([0.9, 0.05]) });
    expect(result.d20).toBe(2);
    expect(result.total).toBe(2);
  });

  it("applies PF2e degrees with natural 20 and natural 1 adjustments", () => {
    expect(getDegreeOfSuccess(20, 15, 20)).toBe("critical-success");
    expect(getDegreeOfSuccess(15, 15, 15)).toBe("success");
    expect(getDegreeOfSuccess(14, 15, 14)).toBe("failure");
    expect(getDegreeOfSuccess(1, 15, 1)).toBe("critical-failure");
    expect(getDegreeOfSuccess(25, 15, 10)).toBe("critical-success");
    expect(getDegreeOfSuccess(4, 15, 10)).toBe("critical-failure");
  });

  it("rejects malformed formulas and impossible keep counts", () => {
    expect(validateFormula("1d20+").ok).toBe(false);
    expect(validateFormula("hello").ok).toBe(false);
    expect(validateFormula("1d20kh0").ok).toBe(false);
    expect(validateFormula("2d20kh5").ok).toBe(false);
    expect(() => rollFormula("1d20+")).toThrow();
  });

  it("treats whitespace as a separator instead of gluing tokens together", () => {
    expect(validateFormula("1d6 6").ok).toBe(false);
    expect(validateFormula("1 d20").ok).toBe(false);
    expect(rollFormula(" 1d20 +  5 ", { rng: () => 0.5 }).total).toBe(16);
    expect(rollFormula("2d20 kh1+3", { rng: sequence([0.1, 0.99]) }).total).toBe(23);
  });

  it("reads d% as a d100", () => {
    const result = rollFormula("d%", { rng: () => 0.999 });
    expect(result.terms[0].sides).toBe(100);
    expect(result.total).toBe(100);
  });

  it("rolls with a uniform cryptographic default", () => {
    const counts = new Array(20).fill(0);
    for (let i = 0; i < 4000; i++) {
      const value = secureRandom();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      counts[rollFormula("1d20").total - 1] += 1;
    }
    // Every face appears and no face is wildly over-represented (expected 200).
    for (const count of counts) {
      expect(count).toBeGreaterThan(100);
      expect(count).toBeLessThan(320);
    }
  });
});

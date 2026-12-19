import { describe, expect, it } from "vitest";
import {
  initiativeVersion,
  staleTokenFields,
  tokenEditExpectation,
} from "../src/shared/staleEdits";

describe("initiative version", () => {
  it("is stable for the same state and changes with order, round, or turn", () => {
    const entries = JSON.stringify([{ id: "a" }, { id: "b" }]);
    const base = initiativeVersion(entries, 1, 0);
    expect(initiativeVersion(entries, 1, 0)).toBe(base);
    expect(base).toMatch(/^[0-9a-f]{8}$/);
    expect(initiativeVersion(JSON.stringify([{ id: "b" }, { id: "a" }]), 1, 0)).not.toBe(base);
    expect(initiativeVersion(entries, 2, 0)).not.toBe(base);
    expect(initiativeVersion(entries, 1, 1)).not.toBe(base);
  });

  it("treats an empty stored order like []", () => {
    expect(initiativeVersion("", 1, 0)).toBe(initiativeVersion("[]", 1, 0));
  });
});

describe("stale token fields", () => {
  const current = {
    hpCurrent: 12,
    conditions: [
      { name: "Frightened", value: 1 },
      { name: "Prone", value: null },
    ],
  };

  it("accepts edits without expectations (older clients)", () => {
    expect(staleTokenFields(current, undefined)).toEqual([]);
    expect(staleTokenFields(current, {})).toEqual([]);
  });

  it("flags HP that changed since the editor saw it", () => {
    expect(staleTokenFields(current, { hpCurrent: 12 })).toEqual([]);
    expect(staleTokenFields(current, { hpCurrent: 20 })).toEqual(["hpCurrent"]);
    expect(staleTokenFields({ ...current, hpCurrent: null }, { hpCurrent: null })).toEqual([]);
  });

  it("compares conditions by name and value, ignoring order and case", () => {
    expect(
      staleTokenFields(current, {
        conditions: [
          { name: "prone", value: null },
          { name: "frightened", value: 1 },
        ],
      })
    ).toEqual([]);
    expect(staleTokenFields(current, { conditions: [{ name: "Frightened", value: 1 }] })).toEqual([
      "conditions",
    ]);
    expect(
      staleTokenFields(current, {
        hpCurrent: 3,
        conditions: [{ name: "Frightened", value: 2 }],
      })
    ).toEqual(["hpCurrent", "conditions"]);
  });

  it("builds expectations only for the patched fields", () => {
    const seen = { hpCurrent: 7, conditions: [{ name: "Clumsy", value: 1 }] };
    expect(tokenEditExpectation(seen, { hpCurrent: 5 })).toEqual({ hpCurrent: 7 });
    expect(tokenEditExpectation(seen, { conditions: [] })).toEqual({
      conditions: [{ name: "Clumsy", value: 1 }],
    });
    expect(tokenEditExpectation(seen, {})).toBeUndefined();
    expect(tokenEditExpectation(undefined, { hpCurrent: 5 })).toBeUndefined();
  });
});

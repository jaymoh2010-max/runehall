import { describe, expect, it } from "vitest";
import type { InitiativeEntry } from "../src/shared/types";
import {
  beginInitiativeTurn,
  delayInitiativeEntry,
  returnFromDelay,
  sortInitiativeEntries,
} from "../src/shared/initiative";

const entry = (id: string, initiative: number, extra: Partial<InitiativeEntry> = {}) =>
  ({
    id,
    tokenId: null,
    name: id,
    initiative,
    color: "#fff",
    ownerId: null,
    sceneId: null,
    ...extra,
  }) as InitiativeEntry;

describe("Delay", () => {
  const order = [entry("A", 25), entry("B", 20), entry("C", 15), entry("D", 10)];

  it("marks the delaying combatant and drops a readied action", () => {
    const next = delayInitiativeEntry([{ ...order[0], readied: true }, ...order.slice(1)], "A");
    expect(next[0]).toMatchObject({ delayed: true, readied: false });
    expect(next[1].delayed).toBeUndefined();
  });

  it("returns after the active creature and takes its initiative", () => {
    // A delayed on turn 0; the turn moved to C (index 2).
    const delayed = delayInitiativeEntry(order, "A");
    const result = returnFromDelay(delayed, 2, "A");
    expect(result).not.toBeNull();
    expect(result!.entries.map((item) => item.id)).toEqual(["B", "C", "A", "D"]);
    // Removing A from before the active creature shifts the turn index.
    expect(result!.turnIndex).toBe(1);
    const returned = result!.entries[2];
    expect(returned).toMatchObject({ initiative: 15, delayed: false, resumedFromDelay: true });
    // The new position survives a re-sort.
    expect(sortInitiativeEntries(result!.entries).map((item) => item.id)).toEqual([
      "B",
      "C",
      "A",
      "D",
    ]);
  });

  it("refuses to return a combatant that is not delaying or is active", () => {
    expect(returnFromDelay(order, 1, "A")).toBeNull();
    const delayed = delayInitiativeEntry(order, "B");
    expect(returnFromDelay(delayed, 1, "B")).toBeNull();
  });

  it("clears Ready and Delay when the combatant's turn begins", () => {
    const flagged = [entry("A", 25, { delayed: true, readied: true }), entry("B", 20)];
    const begun = beginInitiativeTurn(flagged, 0);
    expect(begun.changed).toBe(true);
    expect(begun.entries[0]).toMatchObject({ delayed: false, readied: false });
    expect(beginInitiativeTurn(flagged, 1).changed).toBe(false);
  });
});

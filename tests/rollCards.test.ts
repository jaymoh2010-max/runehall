import { describe, expect, it } from "vitest";
import { concealBlindRoll, messageForViewer } from "../src/shared/chat";
import {
  attackFollowUps,
  canHeroPointReroll,
  rollMetaPayload,
} from "../src/client/components/table/rollHelpers";
import type { ChatMessage, RollResult } from "../src/shared/types";

const roll = (overrides: Partial<RollResult> = {}): RollResult => ({
  formula: "1d20+7",
  total: 19,
  terms: [{ count: 1, sides: 20, results: [12] } as RollResult["terms"][number]],
  constants: [7],
  breakdown: "1d20 (12) + 7",
  d20: 12,
  dc: null,
  degree: null,
  label: "Arcana",
  requestId: null,
  ...overrides,
});

const message = (data: RollResult, overrides: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id: "msg-1",
    campaignId: "campaign-1",
    sceneId: null,
    userId: "user-1",
    authorName: "Player",
    type: "roll",
    content: data.label,
    data,
    visibility: "gm",
    createdAt: 0,
    ...overrides,
  }) as ChatMessage;

describe("secret (blind) rolls", () => {
  it("strips the dice, total, DC and degree for players", () => {
    const secret = message(roll({ blind: true, dc: 20, degree: "failure", characterId: "c1" }));
    const concealed = concealBlindRoll(secret).data as RollResult;
    expect(concealed.concealed).toBe(true);
    expect(concealed.total).toBe(0);
    expect(concealed.terms).toEqual([]);
    expect(concealed.breakdown).toBe("");
    expect(concealed.dc).toBeNull();
    expect(concealed.degree).toBeNull();
    expect(concealed.formula).toBe("");
    expect(concealed.label).toBe("Arcana");
    expect(concealed.characterId).toBe("c1");
  });

  it("leaves normal rolls and the GM's view untouched", () => {
    const normal = message(roll(), { visibility: "all" });
    expect(concealBlindRoll(normal)).toBe(normal);
    const secret = message(roll({ blind: true }));
    expect(messageForViewer(secret, true)).toBe(secret);
    expect((messageForViewer(secret, false).data as RollResult).concealed).toBe(true);
  });
});

describe("Hero Point rerolls", () => {
  it("is offered for sheet d20 checks only", () => {
    expect(canHeroPointReroll(roll({ characterId: "c1" }))).toBe(true);
    expect(canHeroPointReroll(roll())).toBe(false);
    expect(canHeroPointReroll(roll({ characterId: "c1", d20: null }))).toBe(false);
    expect(canHeroPointReroll(roll({ characterId: "c1", rerollOf: "msg-0" }))).toBe(false);
    expect(canHeroPointReroll(roll({ characterId: "c1", concealed: true }))).toBe(false);
    expect(canHeroPointReroll(roll({ characterId: "c1", rollKind: "damage" }))).toBe(false);
  });
});

describe("attack follow-ups", () => {
  const followUp = {
    damage: { formula: "1d8+4", label: "Longsword damage" },
    critical: {
      formula: "(1d8+4)*2",
      label: "Longsword critical damage",
      damage: { critical: true },
    },
  };

  it("offers damage on a hit and crit damage on a critical hit", () => {
    const hit = attackFollowUps(roll({ rollKind: "attack", followUp, degree: "success", dc: 18 }));
    expect(hit.map((entry) => entry.label)).toEqual(["Longsword damage"]);
    const crit = attackFollowUps(
      roll({ rollKind: "attack", followUp, degree: "critical-success", dc: 18 })
    );
    expect(crit.map((entry) => entry.label)).toEqual(["Longsword critical damage"]);
    expect(attackFollowUps(roll({ rollKind: "attack", followUp, degree: "failure" }))).toEqual([]);
  });

  it("offers both when there is no DC and none for other rolls", () => {
    expect(attackFollowUps(roll({ rollKind: "attack", followUp }))).toHaveLength(2);
    expect(attackFollowUps(roll({ rollKind: "check", followUp }))).toEqual([]);
    expect(attackFollowUps(roll({ rollKind: "attack", followUp, concealed: true }))).toEqual([]);
  });

  it("falls back to normal damage on a crit without a crit formula", () => {
    const crit = attackFollowUps(
      roll({
        rollKind: "attack",
        followUp: { damage: followUp.damage },
        degree: "critical-success",
      })
    );
    expect(crit.map((entry) => entry.label)).toEqual(["Longsword damage"]);
  });

  it("passes follow-ups and secret flags through the socket payload", () => {
    expect(rollMetaPayload({ rollKind: "attack", followUp, blind: true })).toEqual({
      rollKind: "attack",
      followUp,
      blind: true,
    });
  });
});

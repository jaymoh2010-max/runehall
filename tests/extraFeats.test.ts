import { describe, expect, it } from "vitest";
import {
  hasEvolutionExtra,
  isEvolutionFeat,
  placeEvolutionExtra,
} from "../src/client/components/builder/extraFeats";

const feats = {
  "feat:energy-heart": { traits: ["evolution", "summoner"] },
  "feat:advanced-weaponry": { traits: ["Evolution", "summoner"] },
  "feat:toughness": { traits: ["general"] },
  "feat:assurance": { traits: ["general", "skill"] },
};

describe("summoner evolution extra feat", () => {
  it("keeps imported bonus feats when choosing the evolution feat", () => {
    expect(
      placeEvolutionExtra(["feat:toughness", "feat:assurance"], "feat:energy-heart", feats)
    ).toEqual(["feat:toughness", "feat:assurance", "feat:energy-heart"]);
  });

  it("replaces only the previous evolution feat", () => {
    expect(
      placeEvolutionExtra(
        ["feat:toughness", "feat:energy-heart", "feat:assurance"],
        "feat:advanced-weaponry",
        feats
      )
    ).toEqual(["feat:toughness", "feat:assurance", "feat:advanced-weaponry"]);
  });

  it("detects the evolution trait case-insensitively", () => {
    expect(isEvolutionFeat(feats["feat:advanced-weaponry"])).toBe(true);
    expect(isEvolutionFeat(undefined)).toBe(false);
    expect(hasEvolutionExtra(["feat:toughness"], feats)).toBe(false);
    expect(hasEvolutionExtra(["feat:toughness", "feat:energy-heart"], feats)).toBe(true);
  });
});

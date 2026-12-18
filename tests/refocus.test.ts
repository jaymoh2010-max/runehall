import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contextForDraft } from "../src/server/compendium";
import { applyLongRest } from "../src/shared/rest";
import { computeCharacter, emptyCharacterDraft } from "../src/shared/rules";
import {
  REFOCUS_MINUTES,
  applyRefocus,
  focusSpentSinceRefocus,
  hasGraveSpells,
  setFocusPoints,
} from "../src/shared/refocus";
import { castSpell, resetSpellUses, restoreSpellUse } from "../src/shared/spellcasting";
import type { CharacterDraft, DerivedCharacter, Feat, Spell } from "../src/shared/types";

function baseDraft(): CharacterDraft {
  const draft = emptyCharacterDraft("Refocus Test");
  draft.level = 5;
  draft.play.focusPoints = 0;
  return draft;
}

function derived(overrides: Partial<DerivedCharacter> = {}): DerivedCharacter {
  return {
    focusPointsMax: 3,
    selectedFeats: [],
    grantedFeats: [],
    features: [],
    ...overrides,
  } as DerivedCharacter;
}

function feat(name: string): Feat {
  return { id: `feat:${name}`, name } as Feat;
}

describe("PF2e Refocus", () => {
  it("is a 10-minute activity that restores 1 Focus Point, capped at the pool maximum", () => {
    expect(REFOCUS_MINUTES).toBe(10);
    const draft = baseDraft();
    const first = applyRefocus(draft, derived({ focusPointsMax: 3 }));
    expect(first.ok).toBe(true);
    expect(first.restored).toBe(1);
    expect(first.draft.play.focusPoints).toBe(1);
    expect(first.notes.join(" ")).toContain("Restored 1 Focus Point");
    // The input draft is not mutated.
    expect(draft.play.focusPoints).toBe(0);

    const nearFull = {
      ...draft,
      play: { ...draft.play, focusPoints: 2 },
    };
    const second = applyRefocus(nearFull, derived({ focusPointsMax: 3 }));
    expect(second.ok).toBe(true);
    expect(second.restored).toBe(1);
    expect(second.draft.play.focusPoints).toBe(3);

    const full = {
      ...draft,
      play: { ...draft.play, focusPoints: 3 },
    };
    const blocked = applyRefocus(full, derived({ focusPointsMax: 3 }));
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe("full");
    expect(blocked.restored).toBe(0);
    expect(blocked.draft.play.focusPoints).toBe(3);
  });

  it("requires a focus pool and a living, conscious character", () => {
    const draft = baseDraft();
    expect(applyRefocus(draft, derived({ focusPointsMax: 0 }))).toMatchObject({
      ok: false,
      reason: "no-focus-pool",
    });

    const dead = {
      ...draft,
      play: {
        ...draft.play,
        conditions: [{ name: "Dead", value: null, duration: null }],
      },
    };
    expect(applyRefocus(dead, derived())).toMatchObject({ ok: false, reason: "dead" });

    const dying = {
      ...draft,
      play: {
        ...draft.play,
        hp: 0,
        conditions: [
          { name: "Dying", value: 1, duration: null },
          { name: "Unconscious", value: null, duration: null },
        ],
      },
    };
    expect(applyRefocus(dying, derived())).toMatchObject({
      ok: false,
      reason: "incapacitated",
    });
  });

  it("refills the whole pool for Focus feats that say Refocus does so", () => {
    for (const name of [
      "Amp Focus",
      "Bloodline Focus",
      "Conflux Focus",
      "Devoted Focus",
      "Domain Focus",
      "Grave Focus",
      "Hex Focus",
      "Inspirational Focus",
      "Link Focus",
      "Meditative Focus",
      "Primal Focus",
      "Revelation's Focus",
      "Warden's Focus",
    ]) {
      const result = applyRefocus(
        baseDraft(),
        derived({ focusPointsMax: 3, selectedFeats: [feat(name)] })
      );
      expect(result.ok, name).toBe(true);
      expect(result.draft.play.focusPoints, name).toBe(3);
      expect(result.restored, name).toBe(3);
      expect(result.fullRefill, name).toBe(name);
      expect(result.notes.join(" "), name).toContain(`${name} refills your focus pool completely.`);
    }

    const granted = applyRefocus(
      baseDraft(),
      derived({
        focusPointsMax: 2,
        grantedFeats: [{ id: null, name: "Bonded Focus" }],
      })
    );
    expect(granted.ok).toBe(true);
    expect(granted.draft.play.focusPoints).toBe(2);
    expect(granted.notes.join(" ")).toContain("bonded item in your possession");
  });

  it("reduces an oracle's Cursebound by 1 on Refocus, even at full focus", () => {
    const features = [
      { id: "cf:ibX2EhKkyUtbOHLj", name: "Oracular Curse" },
    ] as DerivedCharacter["features"];
    const draft = {
      ...baseDraft(),
      play: {
        ...baseDraft().play,
        focusPoints: 0,
        conditions: [{ name: "Cursebound", value: 2, duration: null }],
      },
    };
    const result = applyRefocus(draft, derived({ focusPointsMax: 2, features }));
    expect(result.ok).toBe(true);
    expect(result.draft.play.focusPoints).toBe(1);
    expect(result.draft.play.conditions).toEqual([
      { name: "Cursebound", value: 1, duration: null },
    ]);
    expect(result.curseboundBefore).toBe(2);
    expect(result.curseboundAfter).toBe(1);
    expect(result.notes.join(" ")).toContain("Cursebound reduced from 2 to 1");

    const lastPoint = {
      ...draft,
      play: {
        ...draft.play,
        conditions: [{ name: "Cursebound", value: 1, duration: null }],
      },
    };
    const removed = applyRefocus(lastPoint, derived({ focusPointsMax: 2, features }));
    expect(removed.draft.play.conditions).toEqual([]);
    expect(removed.notes.join(" ")).toContain("Cursebound removed");

    const fullPool = {
      ...draft,
      play: {
        ...draft.play,
        focusPoints: 2,
        conditions: [{ name: "Cursebound", value: 1, duration: null }],
      },
    };
    const curseOnly = applyRefocus(fullPool, derived({ focusPointsMax: 2, features }));
    expect(curseOnly.ok).toBe(true);
    expect(curseOnly.restored).toBe(0);
    expect(curseOnly.curseboundReduced).toBe(true);
    expect(curseOnly.draft.play.focusPoints).toBe(2);
    expect(curseOnly.draft.play.conditions).toEqual([]);
  });

  it("does not reduce Cursebound for non-oracles", () => {
    const draft = {
      ...baseDraft(),
      play: {
        ...baseDraft().play,
        focusPoints: 0,
        conditions: [{ name: "Cursebound", value: 1, duration: null }],
      },
    };
    const result = applyRefocus(draft, derived({ focusPointsMax: 2 }));
    expect(result.ok).toBe(true);
    expect(result.draft.play.conditions).toEqual([
      { name: "Cursebound", value: 1, duration: null },
    ]);
    expect(result.curseboundReduced).toBe(false);
  });

  it("counts Focus Points spent since the last Refocus for Crimson Oath Devotion and Conflux Wellspring", () => {
    const crimsonFeat = [feat("Crimson Oath Devotion")];
    const withSpent = (spent: number) => ({
      ...baseDraft(),
      play: { ...baseDraft().play, focusSpentSinceRefocus: spent },
    });

    const oneSpent = applyRefocus(
      withSpent(1),
      derived({ focusPointsMax: 3, selectedFeats: crimsonFeat })
    );
    expect(oneSpent.draft.play.focusPoints).toBe(1);
    expect(oneSpent.restored).toBe(1);

    const twoSpent = applyRefocus(
      withSpent(2),
      derived({ focusPointsMax: 3, selectedFeats: crimsonFeat })
    );
    expect(twoSpent.draft.play.focusPoints).toBe(2);
    expect(twoSpent.restored).toBe(2);
    expect(twoSpent.bonusSource).toBe("crimson-oath-devotion");
    expect(twoSpent.notes.join(" ")).toContain("Crimson Oath Devotion");

    const wellspringFeat = [feat("Conflux Wellspring")];
    expect(
      applyRefocus(withSpent(2), derived({ focusPointsMax: 3, selectedFeats: wellspringFeat }))
        .restored
    ).toBe(1);
    const threeSpent = applyRefocus(
      withSpent(3),
      derived({ focusPointsMax: 3, selectedFeats: wellspringFeat })
    );
    expect(threeSpent.restored).toBe(3);
    expect(threeSpent.draft.play.focusPoints).toBe(3);
    expect(threeSpent.bonusSource).toBe("conflux-wellspring");

    // Refocus resets the since-last-Refocus counter.
    expect(threeSpent.draft.play.focusSpentSinceRefocus).toBe(0);
  });

  it("lets a necromancer with Grave Spells destroy a thrall to restore 2 Focus Points", () => {
    const features = [
      { id: "cf:oa47wZGEpPlVwPVz", name: "Grave Spells" },
    ] as DerivedCharacter["features"];
    const draft = baseDraft();
    expect(hasGraveSpells(derived({ features }))).toBe(true);
    expect(applyRefocus(draft, derived({ features })).restored).toBe(1);
    const thrall = applyRefocus(draft, derived({ features }), { destroyThrall: true });
    expect(thrall.ok).toBe(true);
    expect(thrall.restored).toBe(2);
    expect(thrall.draft.play.focusPoints).toBe(2);
    expect(thrall.bonusSource).toBe("grave-spells");
    expect(thrall.notes.join(" ")).toContain("destroyed a thrall");

    expect(applyRefocus(draft, derived(), { destroyThrall: true })).toMatchObject({
      ok: false,
      reason: "thrall-unavailable",
    });
  });

  it("tracks Focus Points spent through casting, manual pips, reset, and long rest", () => {
    const spells = JSON.parse(
      fs.readFileSync(path.resolve("data", "compendium", "spells.json"), "utf8")
    ) as Spell[];
    const layOnHands = spells.find((spell) => spell.name === "Lay on Hands")!;
    const draft = emptyCharacterDraft("Cast Focus");
    draft.level = 1;
    draft.spells.focus = [layOnHands.id];
    draft.play.focusPoints = 2;
    const context = contextForDraft(draft);
    const derivedCharacter = computeCharacter(draft, context);
    expect(derivedCharacter.focusPointsMax).toBeGreaterThan(0);
    const opts = { focus: true, focusPointsMax: 3 };

    const cast = castSpell(draft, layOnHands, context, { rank: 1, resource: "focus" }, opts);
    expect(cast).not.toBeNull();
    expect(cast!.draft.play.focusPoints).toBe(1);
    expect(focusSpentSinceRefocus(cast!.draft)).toBe(1);

    const restored = restoreSpellUse(
      cast!.draft,
      layOnHands,
      context,
      { rank: 1, resource: "focus" },
      opts
    );
    expect(restored?.play.focusPoints).toBe(2);
    expect(focusSpentSinceRefocus(restored!)).toBe(0);

    const manual = setFocusPoints(draft, 0);
    expect(manual.play.focusPoints).toBe(0);
    expect(focusSpentSinceRefocus(manual)).toBe(2);
    // Raising pips manually does not erase spending since the last Refocus.
    expect(focusSpentSinceRefocus(setFocusPoints(manual, 3))).toBe(2);

    const reset = resetSpellUses(draft, { focusPointsMax: 3 });
    expect(reset.play.focusPoints).toBe(3);
    expect(focusSpentSinceRefocus(reset)).toBe(0);

    const spentDraft = { ...manual, play: { ...manual.play, focusSpentSinceRefocus: 2 } };
    const rested = applyLongRest(spentDraft, {
      maxHp: 40,
      focusPointsMax: 3,
      abilityMods: { str: 0, dex: 0, con: 1, int: 0, wis: 0, cha: 0 },
    });
    expect(rested.draft.play.focusPoints).toBe(3);
    expect(focusSpentSinceRefocus(rested.draft)).toBe(0);
  });
});

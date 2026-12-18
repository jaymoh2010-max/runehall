import { describe, expect, it } from "vitest";
import { contextForDraft } from "../src/server/compendium";
import {
  CREATE_THRALL_SPELL_ID,
  normalizeThrallTokenData,
  thrallDamageDice,
  thrallProfileForCharacter,
} from "../src/shared/thralls";
import {
  computeCharacter,
  emptyCharacterDraft,
  knownCantripIds,
  preparedCantripIds,
} from "../src/shared/rules";
import type { Feat } from "../src/shared/types";

const NECROMANCER_ID = "cls:x0vpqoK830wozKMH";
const PUPPETEER_ID = "cf:vt0idZAV9EDD1UN1";
const REAPER_ID = "cf:u9U4ySRgjX77gwsq";
const BLOOD_ID = "cf:gyN8OZZ3txxIAKLf";
const BONE_ID = "cf:4Y2Bt7bvuOeptAqS";
const SPIRIT_ID = "cf:qle7hjEReQK0nByC";
const MOBILE_THRALLS_ID = "feat:SrDN6mzZZ3XVx9FU";
const HALLOWED_DEAD_ID = "feat:CSyjg8ao4jKpUibR";

function necromancerDraft() {
  const draft = emptyCharacterDraft("Thrall Test");
  draft.classId = NECROMANCER_ID;
  draft.keyAbility = "int";
  draft.classChoices["cf:lM2qUPIKrxDGp5HQ:necromancer-fatal-method"] = [PUPPETEER_ID];
  draft.classChoices["cf:PGUiN4995rreH3aU:necromancer-grim-fascination"] = [SPIRIT_ID];
  return draft;
}

describe("necromancer thralls", () => {
  it("scales Strike damage dice at 5th, 9th, 13th, and 17th level", () => {
    expect([1, 4, 5, 8, 9, 12, 13, 16, 17, 20].map(thrallDamageDice)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 5, 5,
    ]);
  });

  it("derives a Spirit Puppeteer thrall from the necromancer sheet", () => {
    const draft = necromancerDraft();
    draft.level = 5;
    const context = contextForDraft(draft);
    const derived = computeCharacter(draft, context);
    const profile = thrallProfileForCharacter({
      draft,
      context,
      derived,
      characterId: "char_1",
      characterName: "Morticia",
      userId: "user_1",
    });
    expect(profile).toMatchObject({
      ownerCharacterId: "char_1",
      ownerName: "Morticia",
      level: 5,
      spellAttack: derived.spellAttack,
      damageDice: 2,
      damageFormula: "2d6",
      speed: 15,
      grimFascination: "spirit",
      fatalMethod: "puppeteer",
      puppeteer: true,
      maxPerCast: 3,
    });
    expect(profile?.damageTypes).toEqual(
      expect.arrayContaining(["bludgeoning", "piercing", "slashing", "spirit", "void"])
    );
  });

  it("applies Bone Speed, Hallowed Dead, and Mobile Thralls enhancements", () => {
    const draft = necromancerDraft();
    draft.level = 9;
    draft.classChoices["cf:lM2qUPIKrxDGp5HQ:necromancer-fatal-method"] = [REAPER_ID];
    draft.classChoices["cf:PGUiN4995rreH3aU:necromancer-grim-fascination"] = [BONE_ID];
    const baseContext = contextForDraft(draft);
    const context = {
      ...baseContext,
      feats: {
        ...baseContext.feats,
        [MOBILE_THRALLS_ID]: { id: MOBILE_THRALLS_ID, name: "Mobile Thralls" } as Feat,
        [HALLOWED_DEAD_ID]: { id: HALLOWED_DEAD_ID, name: "The Hallowed Dead" } as Feat,
      },
    };
    const derived = computeCharacter(draft, context);
    const profile = thrallProfileForCharacter({
      draft,
      context,
      derived,
      characterId: "char_1",
      characterName: "Morticia",
      userId: "user_1",
    });
    expect(profile).toMatchObject({
      speed: 20,
      movementModes: ["climb", "swim", "fly"],
      holyTrait: "holy",
      bonusSpiritDamage: 1,
      fatalMethod: "reaper",
      maxPerCast: 2,
    });
  });

  it("does not expose focus cantrips as ordinary prepared cantrips", () => {
    const draft = necromancerDraft();
    draft.level = 1;
    const context = contextForDraft(draft);
    expect(context.spells[CREATE_THRALL_SPELL_ID]?.name).toBe("Create Thrall");
    expect(knownCantripIds(draft, context)).not.toContain(CREATE_THRALL_SPELL_ID);
    expect(preparedCantripIds(draft, context)).not.toContain(CREATE_THRALL_SPELL_ID);
  });

  it("rejects non-necromancers and sanitizes imported thrall data", () => {
    const fighter = emptyCharacterDraft("Fighter");
    fighter.classId = "cls:RwjIZzIxzPpUglnK";
    const fighterContext = contextForDraft(fighter);
    expect(
      thrallProfileForCharacter({
        draft: fighter,
        context: fighterContext,
        derived: computeCharacter(fighter, fighterContext),
        characterId: "char_f",
        characterName: "Fighter",
        userId: "user_f",
      })
    ).toBeNull();

    expect(normalizeThrallTokenData(null)).toBeNull();
    expect(
      normalizeThrallTokenData({
        ownerCharacterId: "char_1",
        ownerName: "Morticia",
        ownerUserId: "user_1",
        level: 99,
        spellAttack: "12",
        damageDice: 99,
        damageTypes: ["spirit", "nonsense", "spirit"],
        bonusSpiritDamage: 99,
        speed: -4,
        grimFascination: "spirit",
        fatalMethod: "puppeteer",
        puppeteer: true,
        maxPerCast: 99,
        size: "tiny",
        createdAt: 1000,
        expiresAt: 2000,
        sourceSpellId: CREATE_THRALL_SPELL_ID,
      })
    ).toMatchObject({
      level: 20,
      spellAttack: 12,
      damageDice: 5,
      damageFormula: "5d6",
      damageTypes: ["spirit"],
      bonusSpiritDamage: 2,
      speed: 0,
      maxPerCast: 3,
      size: "medium",
    });
  });
});

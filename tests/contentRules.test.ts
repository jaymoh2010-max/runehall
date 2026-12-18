import { describe, expect, it } from "vitest";
import type { CharacterContext, CharacterDraft, Publication } from "../src/shared/types";
import {
  characterContentViolationMessage,
  characterContentViolations,
  normalizeCampaignSourcePacks,
} from "../src/shared/content";

function publication(name: string, source: string, remaster = true): Publication {
  return { name, source, remaster, license: "", playtest: false } as Publication;
}

function context(overrides: Partial<CharacterContext> = {}): CharacterContext {
  return {
    ancestry: null,
    heritage: null,
    background: null,
    classData: null,
    deity: null,
    feats: {},
    spells: {},
    equipment: {},
    ...overrides,
  };
}

const draft = { classChoices: {} } as CharacterDraft;

describe("campaign content rules", () => {
  it("rejects expanded character options in a core campaign", () => {
    const strix = publication("Strix", "Pathfinder Lost Omens Cheliax, Infernal Inheritance");
    const violations = characterContentViolations(
      draft,
      context({ ancestry: strix }),
      "core",
      false
    );
    expect(violations).toEqual([
      {
        kind: "Ancestry",
        name: "Strix",
        source: "Pathfinder Lost Omens Cheliax, Infernal Inheritance",
      },
    ]);
    expect(characterContentViolationMessage(violations, "core")).toContain("Core Remastered");
  });

  it("allows expanded remastered options in an expanded campaign", () => {
    const strix = publication("Strix", "Pathfinder Lost Omens Cheliax, Infernal Inheritance");
    expect(
      characterContentViolations(draft, context({ ancestry: strix }), "expanded", false)
    ).toEqual([]);
  });

  it("rejects legacy options unless the campaign includes legacy", () => {
    const legacyFeat = publication("Old Feat", "Pathfinder Core Rulebook", false);
    const contextData = context({ feats: { "feat:old": legacyFeat as never } });
    expect(characterContentViolations(draft, contextData, "expanded", false)).toHaveLength(1);
    expect(characterContentViolations(draft, contextData, "expanded", true)).toEqual([]);
  });

  it("combines opted-in packs without admitting unrelated legacy options", () => {
    const dragonScholar = publication(
      "Dragon Scholar",
      "Pathfinder Age of Ashes Player's Guide",
      false
    );
    const armoredCloak = publication("Armored Cloak", "Pathfinder Lost Omens Firebrands", false);
    const skeleton = publication("Skeleton", "Pathfinder Book of the Dead", false);
    const unrelated = publication("Unrelated", "Pathfinder Secrets of Magic", false);
    const sourcePacks = normalizeCampaignSourcePacks([
      "firebrands",
      "age-of-ashes",
      "firebrands",
      "book-of-the-dead",
      "other",
    ]);
    expect(sourcePacks).toEqual(["age-of-ashes", "firebrands", "book-of-the-dead"]);
    const build = context({
      background: dragonScholar,
      ancestry: skeleton,
      equipment: { cloak: armoredCloak as never, unrelated: unrelated as never },
      sourcePacks,
    });
    expect(characterContentViolations(draft, build, "core", false).map(({ name }) => name)).toEqual(
      ["Unrelated"]
    );
    expect(
      characterContentViolations(
        draft,
        { ...build, sourcePacks: ["firebrands"] },
        "core",
        false
      ).map(({ name }) => name)
    ).toEqual(["Skeleton", "Dragon Scholar", "Unrelated"]);
  });

  it("checks selected class options and deity sources", () => {
    const option = publication("Expanded Racket", "Pathfinder Lost Omens Shining Kingdoms");
    const classData = {
      id: "class:rogue",
      name: "Rogue",
      source: "Pathfinder Player Core",
      remaster: true,
      choiceGroups: [{ key: "racket", options: [{ ...option, id: "option:racket" }] }],
    } as never;
    const deity = {
      ...publication("Expanded Deity", "Pathfinder Lost Omens Gods & Magic"),
      id: "deity:expanded",
    } as never;
    const violations = characterContentViolations(
      { ...draft, classChoices: { racket: ["option:racket"] } } as CharacterDraft,
      context({ classData, deity }),
      "core",
      false
    );
    expect(violations.map((entry) => entry.kind)).toEqual(["Deity", "Class choice"]);
  });

  it("ignores custom items", () => {
    const custom = publication("Custom item", "Custom");
    expect(
      characterContentViolations(
        draft,
        context({ equipment: { "custom:1": custom as never } }),
        "core",
        false
      )
    ).toEqual([]);
  });
});

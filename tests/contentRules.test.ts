import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CharacterContext, CharacterDraft, Publication } from "../src/shared/types";
import {
  CAMPAIGN_SOURCE_PACK_GROUPS,
  CAMPAIGN_SOURCE_PACKS,
  characterContentConflictNotice,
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

  it("formats a concise GM notice for a save with out-of-scope options", () => {
    const violations = Array.from({ length: 8 }, (_, index) => ({
      kind: "Feat",
      name: `Feat ${index + 1}`,
      source: "Pathfinder Test",
    }));
    const notice = characterContentConflictNotice("Aria", violations, "core");
    expect(notice).toContain("Aria has options outside Core Remastered");
    expect(notice).toContain("Feat: Feat 1 (Pathfinder Test)");
    expect(notice).toContain("and 2 more");
    expect(notice).not.toContain("Feat: Feat 7");
    expect(characterContentConflictNotice("Aria", [], "core")).toBe("");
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

  it("ships a grouped catalog of popular source packs", () => {
    expect(CAMPAIGN_SOURCE_PACKS.length).toBeGreaterThanOrEqual(70);
    expect(new Set(CAMPAIGN_SOURCE_PACKS.map((pack) => pack.id)).size).toBe(
      CAMPAIGN_SOURCE_PACKS.length
    );
    for (const group of CAMPAIGN_SOURCE_PACK_GROUPS) {
      expect(CAMPAIGN_SOURCE_PACKS.some((pack) => pack.group === group.id)).toBe(true);
    }
    expect(CAMPAIGN_SOURCE_PACKS.find((pack) => pack.id === "impossible-magic")?.sources).toContain(
      "Pathfinder Impossible Magic"
    );
    expect(
      CAMPAIGN_SOURCE_PACKS.find((pack) => pack.id === "abomination-vaults")?.sources
    ).toContain("Pathfinder #163: Ruins of Gauntlight");
    expect(CAMPAIGN_SOURCE_PACKS.find((pack) => pack.id === "treasure-vault")?.sources).toContain(
      "Treasure Vault (Remastered)"
    );
    expect(CAMPAIGN_SOURCE_PACKS.find((pack) => pack.id === "bestiary")?.sources).toContain(
      "Pathfinder Bestiary"
    );
  });

  it("maps every source pack source to shipped compendium data without overlaps", () => {
    const dir = path.resolve("data", "compendium");
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".json") && file !== "manifest.json");
    const shipped = new Set<string>();
    for (const file of files) {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as unknown;
      const items = Array.isArray(parsed) ? parsed : Object.values(parsed as object);
      for (const item of items) {
        if (item && typeof item === "object" && "source" in item) {
          const source = (item as { source?: unknown }).source;
          if (typeof source === "string" && source) shipped.add(source);
        }
      }
    }
    const contentFiles = [
      "ancestries",
      "heritages",
      "backgrounds",
      "classes",
      "classFeatures",
      "feats",
      "spells",
      "equipment",
      "deities",
      "monsters",
      "hazards",
      "vehicles",
      "runes",
      "actions",
      "boonsAndCurses",
      "familiarAbilities",
    ];
    const contentSources = new Set<string>();
    for (const file of contentFiles) {
      const items = JSON.parse(fs.readFileSync(path.join(dir, `${file}.json`), "utf8")) as {
        source?: string;
      }[];
      for (const item of items) if (item.source) contentSources.add(item.source);
    }
    const seen = new Map<string, string>();
    for (const pack of CAMPAIGN_SOURCE_PACKS) {
      expect(pack.sources.length, `${pack.id} has no sources`).toBeGreaterThan(0);
      expect(
        pack.sources.some((source) => contentSources.has(source)),
        `${pack.id} has no playable data`
      ).toBe(true);
      for (const source of pack.sources) {
        expect(shipped.has(source), `${pack.id} references unknown source ${source}`).toBe(true);
        const owner = seen.get(source);
        expect(owner, `${source} is claimed by both ${owner} and ${pack.id}`).toBeUndefined();
        seen.set(source, pack.id);
      }
    }
    const sourcePacksBySource = new Map(
      CAMPAIGN_SOURCE_PACKS.flatMap((pack) => pack.sources.map((source) => [source, pack] as const))
    );
    for (const source of shipped) {
      if (/^Pathfinder #\d+/.test(source)) {
        expect(sourcePacksBySource.has(source), `adventure issue ${source} is in no pack`).toBe(
          true
        );
      }
      if (/^Pathfinder Lost Omens/.test(source)) {
        expect(sourcePacksBySource.get(source)?.group, `${source} should be in Lost Omens`).toBe(
          "lost-omens"
        );
      }
      if (
        /^Pathfinder Adventures?:|^Pathfinder Claws of the Tyrant$|^The Dead God's Hand$/.test(
          source
        )
      ) {
        expect(
          sourcePacksBySource.get(source)?.id,
          `${source} should be a standalone adventure`
        ).toBe("standalone-adventures");
      }
    }
  });

  it("lets a core campaign opt into popular rulebooks and adventures selectively", () => {
    const necromancer = publication("Necromancer", "Pathfinder Impossible Magic", true);
    const localScion = publication("Local Scion", "Pathfinder Age of Ashes Player's Guide", false);
    expect(
      characterContentViolations(
        draft,
        context({
          classData: { ...necromancer, id: "class:necromancer" } as never,
          background: localScion,
        }),
        "core",
        false
      ).map(({ name }) => name)
    ).toEqual(["Local Scion", "Necromancer"]);
    expect(
      characterContentViolations(
        draft,
        context({
          classData: { ...necromancer, id: "class:necromancer" } as never,
          background: localScion,
          sourcePacks: ["impossible-magic", "age-of-ashes"],
        }),
        "core",
        false
      )
    ).toEqual([]);
  });
});

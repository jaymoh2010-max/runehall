import type {
  CampaignRuleset,
  CampaignSourcePack,
  CharacterContext,
  CharacterDraft,
  ContentMode,
} from "./types";

export type CampaignSourcePackGroup = "rulebooks" | "lost-omens" | "adventure-paths" | "adventures";

export const CAMPAIGN_SOURCE_PACK_GROUPS: ReadonlyArray<{
  id: CampaignSourcePackGroup;
  label: string;
}> = [
  { id: "rulebooks", label: "Rulebooks" },
  { id: "lost-omens", label: "Lost Omens" },
  { id: "adventure-paths", label: "Adventure Paths" },
  { id: "adventures", label: "Adventures" },
];

type SourcePackDefinition = {
  id: CampaignSourcePack;
  label: string;
  group: CampaignSourcePackGroup;
  sources: readonly string[];
};

const SOURCE_PACK_DEFINITIONS: ReadonlyArray<SourcePackDefinition> = [
  {
    id: "age-of-ashes",
    label: "Age of Ashes",
    group: "adventure-paths",
    sources: [
      "Pathfinder Age of Ashes Player's Guide",
      "Pathfinder #145: Hellknight Hill",
      "Pathfinder #146: Cult of Cinders",
      "Pathfinder #147: Tomorrow Must Burn",
      "Pathfinder #148: Fires of the Haunted City",
      "Pathfinder #149: Against the Scarlet Triad",
      "Pathfinder #150: Broken Promises",
    ],
  },
  {
    id: "firebrands",
    label: "Lost Omens Firebrands",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Firebrands"],
  },
  {
    id: "book-of-the-dead",
    label: "Book of the Dead",
    group: "rulebooks",
    sources: ["Pathfinder Book of the Dead"],
  },
  {
    id: "advanced-players-guide",
    label: "Advanced Player's Guide",
    group: "rulebooks",
    sources: ["Pathfinder Advanced Player's Guide"],
  },
  {
    id: "secrets-of-magic",
    label: "Secrets of Magic",
    group: "rulebooks",
    sources: ["Pathfinder Secrets of Magic"],
  },
  {
    id: "guns-and-gears",
    label: "Guns & Gears",
    group: "rulebooks",
    sources: ["Pathfinder Guns & Gears"],
  },
  {
    id: "dark-archive",
    label: "Dark Archive",
    group: "rulebooks",
    sources: ["Pathfinder Dark Archive (Remastered)", "Pathfinder Dark Archive"],
  },
  {
    id: "treasure-vault",
    label: "Treasure Vault",
    group: "rulebooks",
    sources: ["Pathfinder Treasure Vault (Remastered)", "Pathfinder Treasure Vault"],
  },
  {
    id: "rage-of-elements",
    label: "Rage of Elements",
    group: "rulebooks",
    sources: ["Pathfinder Rage of Elements"],
  },
  {
    id: "howl-of-the-wild",
    label: "Howl of the Wild",
    group: "rulebooks",
    sources: ["Pathfinder Howl of the Wild"],
  },
  {
    id: "war-of-immortals",
    label: "War of Immortals",
    group: "rulebooks",
    sources: ["Pathfinder War of Immortals"],
  },
  {
    id: "impossible-magic",
    label: "Impossible Magic",
    group: "rulebooks",
    sources: ["Pathfinder Impossible Magic"],
  },
  { id: "battlecry", label: "Battlecry!", group: "rulebooks", sources: ["Pathfinder Battlecry!"] },
  { id: "feybound", label: "Feybound", group: "rulebooks", sources: ["Pathfinder Feybound"] },
  {
    id: "gamemastery-guide",
    label: "Gamemastery Guide",
    group: "rulebooks",
    sources: ["Pathfinder Gamemastery Guide"],
  },
  {
    id: "divine-mysteries",
    label: "Lost Omens Divine Mysteries",
    group: "lost-omens",
    sources: [
      "Pathfinder Lost Omens Divine Mysteries",
      "Pathfinder Lost Omens Divine Mysteries Web Supplement",
    ],
  },
  {
    id: "tian-xia",
    label: "Lost Omens Tian Xia",
    group: "lost-omens",
    sources: [
      "Pathfinder Lost Omens Tian Xia Character Guide",
      "Pathfinder Lost Omens Tian Xia World Guide",
    ],
  },
  {
    id: "grand-bazaar",
    label: "Lost Omens The Grand Bazaar",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens The Grand Bazaar"],
  },
  {
    id: "ancestry-guide",
    label: "Lost Omens Ancestry Guide",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Ancestry Guide"],
  },
  {
    id: "impossible-lands",
    label: "Lost Omens Impossible Lands",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Impossible Lands"],
  },
  {
    id: "cheliax",
    label: "Lost Omens Cheliax, Infernal Inheritance",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Cheliax, Infernal Inheritance"],
  },
  {
    id: "character-guide",
    label: "Lost Omens Character Guide",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Character Guide"],
  },
  {
    id: "rival-academies",
    label: "Lost Omens Rival Academies",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Rival Academies"],
  },
  {
    id: "hellfire-dispatches",
    label: "Lost Omens Hellfire Dispatches",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Hellfire Dispatches"],
  },
  {
    id: "pathfinder-society-guide",
    label: "Lost Omens Pathfinder Society Guide",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Pathfinder Society Guide"],
  },
  {
    id: "shining-kingdoms",
    label: "Lost Omens Shining Kingdoms",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Shining Kingdoms"],
  },
  {
    id: "knights-of-lastwall",
    label: "Lost Omens Knights of Lastwall",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Knights of Lastwall"],
  },
  {
    id: "world-guide",
    label: "Lost Omens World Guide",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens World Guide"],
  },
  {
    id: "draconic-codex",
    label: "Lost Omens Draconic Codex",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Draconic Codex"],
  },
  {
    id: "high-seas",
    label: "Lost Omens High Seas",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens High Seas"],
  },
  {
    id: "mwangi-expanse",
    label: "Lost Omens The Mwangi Expanse",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens The Mwangi Expanse"],
  },
  {
    id: "highhelm",
    label: "Lost Omens Highhelm",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Highhelm"],
  },
  {
    id: "legends",
    label: "Lost Omens Legends",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Legends"],
  },
  {
    id: "monsters-of-myth",
    label: "Lost Omens Monsters of Myth",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Monsters of Myth"],
  },
  {
    id: "travel-guide",
    label: "Lost Omens Travel Guide",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Travel Guide"],
  },
  {
    id: "gods-and-magic",
    label: "Lost Omens Gods & Magic",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Gods & Magic"],
  },
  {
    id: "absalom",
    label: "Lost Omens Absalom, City of Lost Omens",
    group: "lost-omens",
    sources: ["Pathfinder Lost Omens Absalom, City of Lost Omens"],
  },
  {
    id: "extinction-curse",
    label: "Extinction Curse",
    group: "adventure-paths",
    sources: [
      "Pathfinder Extinction Curse Player's Guide",
      "Pathfinder #151: The Show Must Go On",
      "Pathfinder #152: Legacy of the Lost God",
      "Pathfinder #153: Life's Long Shadows",
      "Pathfinder #154: Siege of the Dinosaurs",
      "Pathfinder #155: Lord of the Black Sands",
      "Pathfinder #156: The Apocalypse Prophet",
    ],
  },
  {
    id: "agents-of-edgewatch",
    label: "Agents of Edgewatch",
    group: "adventure-paths",
    sources: [
      "Pathfinder Agents of Edgewatch Player's Guide",
      "Pathfinder #157: Devil at the Dreaming Palace",
      "Pathfinder #158: Sixty Feet Under",
      "Pathfinder #159: All or Nothing",
      "Pathfinder #160: Assault on Hunting Lodge Seven",
      "Pathfinder #161: Belly of the Black Whale",
      "Pathfinder #162: Ruins of the Radiant Siege",
    ],
  },
  {
    id: "abomination-vaults",
    label: "Abomination Vaults",
    group: "adventure-paths",
    sources: [
      "Pathfinder Abomination Vaults Player's Guide",
      "Pathfinder #163: Ruins of Gauntlight",
      "Pathfinder #164: Hands of the Devil",
      "Pathfinder #165: Eyes of Empty Death",
      "Pathfinder Abomination Vaults Hardcover Compilation",
    ],
  },
  {
    id: "fists-of-the-ruby-phoenix",
    label: "Fists of the Ruby Phoenix",
    group: "adventure-paths",
    sources: [
      "Pathfinder Fists of the Ruby Phoenix Player's Guide",
      "Pathfinder #166: Despair on Danger Island",
      "Pathfinder #167: Ready? Fight!",
      "Pathfinder #168: King of the Mountain",
      "Pathfinder Fists of the Ruby Phoenix Hardcover Compilation",
    ],
  },
  {
    id: "strength-of-thousands",
    label: "Strength of Thousands",
    group: "adventure-paths",
    sources: [
      "Pathfinder Strength of Thousands Player's Guide",
      "Pathfinder #169: Kindled Magic",
      "Pathfinder #170: Spoken on the Song Wind",
      "Pathfinder #171: Hurricane's Howl",
      "Pathfinder #172: Secrets of the Temple-City",
      "Pathfinder #173: Doorway to the Red Star",
      "Pathfinder #174: Shadows of the Ancients",
    ],
  },
  {
    id: "quest-for-the-frozen-flame",
    label: "Quest for the Frozen Flame",
    group: "adventure-paths",
    sources: [
      "Pathfinder Quest for the Frozen Flame Player's Guide",
      "Pathfinder #175: Broken Tusk Moon",
      "Pathfinder #176: Lost Mammoth Valley",
      "Pathfinder #177: Burning Tundra",
    ],
  },
  {
    id: "outlaws-of-alkenstar",
    label: "Outlaws of Alkenstar",
    group: "adventure-paths",
    sources: [
      "Pathfinder Outlaws of Alkenstar Player's Guide",
      "Pathfinder #178: Punks in a Powder Keg",
      "Pathfinder #179: Cradle of Quartz",
      "Pathfinder #180: The Smoking Gun",
    ],
  },
  {
    id: "blood-lords",
    label: "Blood Lords",
    group: "adventure-paths",
    sources: [
      "Pathfinder Blood Lords Player's Guide",
      "Pathfinder #181: Zombie Feast",
      "Pathfinder #182: Graveclaw",
      "Pathfinder #183: Field of Maidens",
      "Pathfinder #184: The Ghouls Hunger",
      "Pathfinder #185: A Taste of Ashes",
      "Pathfinder #186: Ghost King's Rage",
    ],
  },
  {
    id: "gatewalkers",
    label: "Gatewalkers",
    group: "adventure-paths",
    sources: [
      "Pathfinder Gatewalkers Player's Guide",
      "Pathfinder #187: The Seventh Arch",
      "Pathfinder #188: They Watched the Stars",
      "Gatewalkers Player's Guide (Remastered)",
      "Pathfinder Adventure Path: Gatewalkers",
    ],
  },
  {
    id: "stolen-fate",
    label: "Stolen Fate",
    group: "adventure-paths",
    sources: [
      "Pathfinder Stolen Fate Player's Guide",
      "Pathfinder #190: The Choosing",
      "Pathfinder #191: The Destiny War",
      "Pathfinder #192: Worst of All Possible Worlds",
    ],
  },
  {
    id: "sky-kings-tomb",
    label: "Sky King's Tomb",
    group: "adventure-paths",
    sources: [
      "Pathfinder Sky King's Tomb Player's Guide",
      "Pathfinder #193: Mantle of Gold",
      "Pathfinder #194: Cult of the Cave Worm",
      "Pathfinder #195: Heavy is the Crown",
    ],
  },
  {
    id: "season-of-ghosts",
    label: "Season of Ghosts",
    group: "adventure-paths",
    sources: [
      "Pathfinder Season of Ghosts Player's Guide",
      "Pathfinder #199: To Bloom Below the Web",
      "Pathfinder Season of Ghosts Hardcover Compilation",
    ],
  },
  {
    id: "seven-dooms-for-sandpoint",
    label: "Seven Dooms for Sandpoint",
    group: "adventure-paths",
    sources: [
      "Pathfinder Seven Dooms for Sandpoint Player's Guide",
      "Pathfinder #200: Seven Dooms for Sandpoint",
    ],
  },
  {
    id: "wardens-of-wildwood",
    label: "Wardens of Wildwood",
    group: "adventure-paths",
    sources: [
      "Pathfinder Wardens of Wildwood Player's Guide",
      "Pathfinder #201: Pactbreaker",
      "Pathfinder #202: Severed at the Root",
      "Pathfinder #203: Shepherd of Decay",
    ],
  },
  {
    id: "curtain-call",
    label: "Curtain Call",
    group: "adventure-paths",
    sources: [
      "Pathfinder Curtain Call Player's Guide",
      "Pathfinder #204: Stage Fright",
      "Pathfinder #205: Singer, Stalker, Skinsaw Man",
      "Pathfinder #206: Bring the House Down",
      "Pathfinder #207: The Resurrection Flood",
    ],
  },
  {
    id: "triumph-of-the-tusk",
    label: "Triumph of the Tusk",
    group: "adventure-paths",
    sources: [
      "Pathfinder Triumph of The Tusk Player's Guide",
      "Pathfinder #208: Hoof, Cinder, and Storm",
      "Pathfinder #209: Destroyer's Doom",
      "Pathfinder #210: Whispers in the Dirt",
    ],
  },
  {
    id: "spore-war",
    label: "Spore War",
    group: "adventure-paths",
    sources: [
      "Pathfinder Spore War Player's Guide",
      "Pathfinder #211: The Secret of Deathstalk Tower",
      "Pathfinder #212: A Voice in the Blight",
      "Pathfinder #213: Thirst for Blood",
    ],
  },
  {
    id: "shades-of-blood",
    label: "Shades of Blood",
    group: "adventure-paths",
    sources: [
      "Pathfinder Shades of Blood Player's Guide",
      "Pathfinder #214: The Broken Palace",
      "Pathfinder #215: To Blot Out the Sun",
      "Pathfinder #216: The Acropolis Pyre",
    ],
  },
  {
    id: "revenge-of-the-runelords",
    label: "Revenge of the Runelords",
    group: "adventure-paths",
    sources: [
      "Pathfinder Revenge of the Runelords Player's Guide",
      "Pathfinder #217: Death Sails a Wine-Dark Sea",
      "Pathfinder #218: Titanbane",
      "Pathfinder #219: Lord of the Trinity Star",
    ],
  },
  {
    id: "hellbreakers",
    label: "Hellbreakers",
    group: "adventure-paths",
    sources: [
      "Pathfinder Hellbreakers Player's Guide",
      "Pathfinder #220: Crypt of Runes",
      "Pathfinder #221: Into the Apocalypse Archive",
      "Pathfinder #222: Hellbreakers",
    ],
  },
  {
    id: "hells-destiny",
    label: "Hell's Destiny",
    group: "adventure-paths",
    sources: ["Pathfinder Hell's Destiny Player's Guide", "Pathfinder #223: Hell's Destiny"],
  },
  {
    id: "bastion-of-blasphemies",
    label: "Bastion of Blasphemies",
    group: "adventure-paths",
    sources: [
      "Pathfinder Bastion of Blasphemies Player's Guide",
      "Pathfinder #224: Bastion of Blasphemies",
    ],
  },
  {
    id: "vaultlines",
    label: "Vaultlines",
    group: "adventure-paths",
    sources: ["Pathfinder Vaultlines Player's Guide", "Pathfinder #225: Vaultlines"],
  },
  {
    id: "kingmaker",
    label: "Kingmaker",
    group: "adventure-paths",
    sources: ["Pathfinder Kingmaker Player's Guide", "Pathfinder Kingmaker"],
  },
  {
    id: "myth-speaker",
    label: "Myth-Speaker",
    group: "adventure-paths",
    sources: ["Pathfinder Myth-Speaker Player's Guide"],
  },
  {
    id: "standalone-adventures",
    label: "Standalone Adventures",
    group: "adventures",
    sources: [
      "Pathfinder Adventure: A Few Flowers More",
      "Pathfinder Adventure: A Fistful of Flowers",
      "Pathfinder Adventure: Crown of the Kobold King",
      "Pathfinder Adventure: Little Trouble in Big Absalom",
      "Pathfinder Adventure: Malevolence",
      "Pathfinder Adventure: Night of the Gray Death",
      "Pathfinder Adventure: Prey for Death",
      "Pathfinder Adventure: Rusthenge",
      "Pathfinder Adventure: Shadows at Sundown",
      "Pathfinder Adventure: The Enmity Cycle",
      "Pathfinder Adventure: The Fall of Plaguestone",
      "Pathfinder Adventure: The Slithering",
      "Pathfinder Adventure: Threshold of Knowledge",
      "Pathfinder Adventure: Troubles in Otari",
      "Pathfinder Adventures: Troubles in Grayce",
      "Pathfinder Claws of the Tyrant",
      "The Dead God's Hand",
    ],
  },
  {
    id: "pathfinder-society",
    label: "Pathfinder Society",
    group: "adventures",
    sources: [
      "Organized Play Foundation",
      "Pathfinder Blog: Pathfinder Society Year 4 Rule Updates",
      "Pathfinder Society Clockwork Mystery Player's Guide",
      "Pathfinder Society Quest #10: The Broken Scales",
      "Pathfinder Society Quest #5: The Dragon who Stole Evoking Day",
      "Pathfinder Society Scenario #1-03: Escaping the Grave",
      "Pathfinder Society Scenario #1-15: The Blooming Catastrophe",
      "Pathfinder Society Scenario #1-19: Iolite Squad Alpha",
      "Pathfinder Society Scenario #1-23: The Star-Crossed Court",
      "Pathfinder Society Scenario #1-24: Lightning Strikes, Stars Fall",
      "Pathfinder Society Scenario #2-22: Breaking the Storm: Excising Ruination",
      "Pathfinder Society Scenario #4-11: Prisoners of the Electric Castle",
      "Pathfinder Society Scenario #6-05: Silver Bark, Golden Blades",
    ],
  },
  {
    id: "bestiary",
    label: "Bestiary",
    group: "rulebooks",
    sources: ["Pathfinder Bestiary"],
  },
  {
    id: "bestiary-2",
    label: "Bestiary 2",
    group: "rulebooks",
    sources: ["Pathfinder Bestiary 2"],
  },
  {
    id: "bestiary-3",
    label: "Bestiary 3",
    group: "rulebooks",
    sources: ["Pathfinder Bestiary 3"],
  },
  {
    id: "monster-core-2",
    label: "Monster Core 2",
    group: "rulebooks",
    sources: ["Pathfinder Monster Core 2"],
  },
  {
    id: "npc-core",
    label: "NPC Core",
    group: "rulebooks",
    sources: ["Pathfinder NPC Core"],
  },
  {
    id: "beginner-box",
    label: "Beginner Box",
    group: "rulebooks",
    sources: [
      "Pathfinder Beginner Box",
      "Pathfinder Beginner Box: Hero's Handbook",
      "Pathfinder Beginner Box: Secrets of the Unlit Star",
    ],
  },
];

/**
 * Some compendium categories (traits, afflictions, and a few hardcover rows)
 * store the same product under a shortened or variant source label. Attach
 * those database spellings to the same pack so selecting a pack covers every
 * matching row and every source string stays auditable against the data.
 */
const SOURCE_PACK_EXTRA_SOURCES: Partial<Record<CampaignSourcePack, readonly string[]>> = {
  "book-of-the-dead": ["Book of the Dead"],
  "advanced-players-guide": ["Advanced Player's Guide"],
  "secrets-of-magic": ["Secrets of Magic"],
  "guns-and-gears": ["Guns & Gears (Remastered)"],
  "dark-archive": ["Dark Archive (Remastered)"],
  "treasure-vault": ["Treasure Vault (Remastered)", "Treasure Vault"],
  "rage-of-elements": ["Rage of Elements"],
  "howl-of-the-wild": ["Howl of the Wild"],
  "war-of-immortals": ["War of Immortals"],
  "impossible-magic": ["Impossible Magic"],
  battlecry: ["Battlecry!"],
  feybound: ["Feybound"],
  "gamemastery-guide": ["Gamemastery Guide"],
  "tian-xia": ["Tian Xia Character Guide", "Tian Xia World Guide"],
  "grand-bazaar": ["Grand Bazaar"],
  "ancestry-guide": ["Ancestry Guide"],
  "impossible-lands": ["Impossible Lands"],
  "shining-kingdoms": ["Shining Kingdoms"],
  "draconic-codex": ["Draconic Codex"],
  "mwangi-expanse": ["The Mwangi Expanse"],
  legends: ["Legends"],
  "monsters-of-myth": ["Monsters of Myth"],
  "travel-guide": ["Travel Guide"],
  bestiary: ["Bestiary"],
  "bestiary-2": ["Bestiary 2"],
  "bestiary-3": ["Bestiary 3"],
  "monster-core-2": ["Monster Core 2"],
  "npc-core": ["NPC Core"],
  gatewalkers: ["Gatewalkers (Hardcover)"],
  "season-of-ghosts": ["Pathfinder #197: Let the Leaves Fall", "Season of Ghosts (Hardcover)"],
  "wardens-of-wildwood": ["Pathfinder #203 Shepherd of Decay"],
  kingmaker: ["Kingmaker Adventure Path", "Kingmaker Companion Guide"],
  "standalone-adventures": [
    "Crown of the Kobold King",
    "Prey for Death",
    "Rusthenge",
    "Pathfinder One-Shot #2: Dinner at Lionlodge",
  ],
  "pathfinder-society": ["Pathfinder Society Scenario #6-09: The Power of Legends"],
};

export const CAMPAIGN_SOURCE_PACKS: ReadonlyArray<SourcePackDefinition> =
  SOURCE_PACK_DEFINITIONS.map((pack) => ({
    ...pack,
    sources: [...pack.sources, ...(SOURCE_PACK_EXTRA_SOURCES[pack.id] ?? [])],
  }));

const sourcePackBySource = new Map(
  CAMPAIGN_SOURCE_PACKS.flatMap(({ id, sources }) => sources.map((source) => [source, id] as const))
);

export function isCampaignSourcePack(value: unknown): value is CampaignSourcePack {
  return CAMPAIGN_SOURCE_PACKS.some((pack) => pack.id === value);
}

export function normalizeCampaignSourcePacks(value: unknown): CampaignSourcePack[] {
  if (!Array.isArray(value)) return [];
  return CAMPAIGN_SOURCE_PACKS.map(({ id }) => id).filter((id) => value.includes(id));
}

/**
 * Tier 1 character options. These are the remastered core books most tables
 * expect to have available by default. Everything else stays available through
 * the "Expanded sources" toggle.
 */
export const CORE_CHARACTER_SOURCES = new Set([
  "Pathfinder Core Rulebook",
  "Pathfinder Player Core",
  "Pathfinder Player Core 2",
  "Pathfinder GM Core",
  "Pathfinder Monster Core",
  // Shortened source labels used by traits and afflictions for the same books.
  "Core Rulebook",
  "Player Core",
  "Player Core 2",
  "GM Core",
  "Monster Core",
]);

/** Current core deity references. Deity data lives in Lost Omens books. */
export const CORE_DEITY_SOURCES = new Set([
  "Pathfinder Lost Omens Divine Mysteries",
  "Pathfinder Lost Omens Divine Mysteries Web Supplement",
]);

export function isCoreSource(source: string, kind: "character" | "deity" = "character"): boolean {
  const value = String(source || "").trim();
  return (kind === "deity" ? CORE_DEITY_SOURCES : CORE_CHARACTER_SOURCES).has(value);
}

export function allowsExpanded(mode: ContentMode | undefined): boolean {
  return mode === "expanded";
}

/** Whether an item may be bought or granted under a character's content scope. */
export function itemAllowedByContent(
  item: { source: string; remaster: boolean },
  mode: ContentMode,
  includeLegacy: boolean,
  sourcePacks?: readonly CampaignSourcePack[]
): boolean {
  return sourceAllowedByContent(item, mode, includeLegacy, "character", sourcePacks);
}

/** Shared source gate for character options and deity references. */
export function sourceAllowedByContent(
  item: { source: string; remaster: boolean },
  mode: ContentMode,
  includeLegacy: boolean,
  kind: "character" | "deity" = "character",
  sourcePacks?: readonly CampaignSourcePack[]
): boolean {
  const pack = sourcePackBySource.get(item.source.trim());
  if (pack && sourcePacks?.includes(pack)) return true;
  if (!item.remaster && !includeLegacy) return false;
  return mode === "expanded" || isCoreSource(item.source, kind);
}

export interface CharacterContentViolation {
  kind: string;
  name: string;
  source: string;
}

type ContentEntry = { name: string; source: string; remaster: boolean };

/** Selected options that fall outside the campaign's content scope. */
export function characterContentViolations(
  draft: CharacterDraft,
  context: CharacterContext,
  mode: ContentMode,
  includeLegacy: boolean
): CharacterContentViolation[] {
  const violations: CharacterContentViolation[] = [];
  const seen = new Set<string>();
  const add = (kind: string, item: ContentEntry | null | undefined) => {
    if (!item || !item.name || !item.source || item.source === "Custom") return;
    const deity = kind === "Deity";
    if (
      sourceAllowedByContent(
        item,
        mode,
        includeLegacy,
        deity ? "deity" : "character",
        context.sourcePacks
      )
    )
      return;
    const key = `${kind}|${item.name}|${item.source}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({ kind, name: item.name, source: item.source });
  };

  add("Ancestry", context.ancestry);
  add("Heritage", context.heritage);
  add("Background", context.background);
  add("Class", context.classData);
  add("Deity", context.deity);
  for (const feat of Object.values(context.feats)) add("Feat", feat);
  for (const spell of Object.values(context.spells)) add("Spell", spell);
  for (const item of Object.values(context.equipment)) add("Item", item);
  for (const rune of Object.values(context.runes ?? {})) add("Rune", rune);

  const choices = new Map<string, ContentEntry>();
  for (const group of context.classData?.choiceGroups ?? []) {
    for (const option of group.options) choices.set(option.id, option);
  }
  for (const ids of Object.values(draft.classChoices)) {
    for (const id of ids) add("Class choice", choices.get(id));
  }

  return violations;
}

function describeContentViolations(violations: CharacterContentViolation[]): string {
  const listed = violations
    .slice(0, 6)
    .map((entry) => `${entry.kind}: ${entry.name} (${entry.source})`)
    .join(", ");
  const extra = violations.length > 6 ? ` and ${violations.length - 6} more` : "";
  return `${listed}${extra}`;
}

/** A player-facing explanation of out-of-scope Pathbuilder content. */
export function characterContentViolationMessage(
  violations: CharacterContentViolation[],
  ruleset: CampaignRuleset | null | undefined
): string {
  if (!violations.length) return "";
  return `This character uses options outside ${rulesetLabel(ruleset)}: ${describeContentViolations(violations)}. Remove those options or ask the GM to use a broader ruleset.`;
}

/** GM-only notice when a player saves a character that uses out-of-scope options. */
export function characterContentConflictNotice(
  characterName: string,
  violations: CharacterContentViolation[],
  ruleset: CampaignRuleset | null | undefined
): string {
  if (!violations.length) return "";
  return `${characterName} has options outside ${rulesetLabel(ruleset)}: ${describeContentViolations(violations)}. The save was allowed so play could continue; review the character when convenient.`;
}

export const CAMPAIGN_RULESET_OPTIONS: {
  value: CampaignRuleset;
  label: string;
  description: string;
}[] = [
  {
    value: "core",
    label: "Core Remastered",
    description: "Player Core, Player Core 2, Core Rulebook, GM Core, and Monster Core.",
  },
  {
    value: "expanded",
    label: "Expanded Remastered",
    description: "All remastered sources, including Lost Omens, adventures, and supplements.",
  },
  {
    value: "legacy",
    label: "Legacy + Remastered",
    description: "Everything in Expanded plus pre-remaster legacy options.",
  },
];

export function isCampaignRuleset(value: unknown): value is CampaignRuleset {
  return value === "core" || value === "expanded" || value === "legacy";
}

export function normalizeCampaignRuleset(value: unknown): CampaignRuleset {
  return value === "expanded" || value === "legacy" ? value : "core";
}

export function rulesetContentMode(ruleset: CampaignRuleset | null | undefined): ContentMode {
  return ruleset === "expanded" || ruleset === "legacy" ? "expanded" : "core";
}

export function rulesetIncludesLegacy(ruleset: CampaignRuleset | null | undefined): boolean {
  return ruleset === "legacy";
}

export function rulesetLabel(ruleset: CampaignRuleset | null | undefined): string {
  return (
    CAMPAIGN_RULESET_OPTIONS.find((option) => option.value === ruleset)?.label ?? "Core Remastered"
  );
}

export function rulesetDescription(ruleset: CampaignRuleset | null | undefined): string {
  return (
    CAMPAIGN_RULESET_OPTIONS.find((option) => option.value === ruleset)?.description ??
    CAMPAIGN_RULESET_OPTIONS[0].description
  );
}

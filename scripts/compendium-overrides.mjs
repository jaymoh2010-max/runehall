import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OVERRIDE_DIR = path.dirname(fileURLToPath(import.meta.url));
const generatedMonsterOverrides = JSON.parse(
  fs.readFileSync(path.join(OVERRIDE_DIR, "monster-overrides.json"), "utf8")
);

/**
 * Curated corrections for PF2e compendium entries where the upstream Foundry
 * data disagrees with the published rules. Keep this file small and cite the
 * source of each correction in the accompanying audit document.
 *
 * These overrides are applied both by the ingest pipeline and by
 * `scripts/apply-compendium-overrides.mjs`, so regenerating the compendium does
 * not silently reintroduce a corrected value.
 */

export const ALL_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

/** Spells confirmed against Archives of Nethys entry pages. */
export const SPELL_OVERRIDES = {
  "Gloom Mantle": { actionType: "1", actions: "1" },
  "Metal Merged": { actionType: "1", actions: "1" },
  "Wish Market": { actionType: "1", actions: "1" },
  "Far-Flung Fetch": { actionType: "1", actions: "1" },
  "Timely Reminder": { actionType: "3", actions: "3" },
  "Cup of Dust": { actionType: "2", actions: "2" },
  "Warning Stripes": { actionType: "1", actions: "1" },
  "Channel Arrogance": { actionType: "1 or 3", actions: "1 or 3" },
  "Ember Doppelgänger": { actionType: "3", actions: "3" },
  "Howling Blizzard": { actionType: "2 or 3", actions: "2 or 3" },
  "Sawtooth Terrain": { actionType: "3", actions: "3" },
  "Spiritual Torrent": { actionType: "2 or 3", actions: "2 or 3" },
  "Patron's Protector": { actionType: "3", actions: "3" },
  Theogeny: { actionType: "3", actions: "3" },
  "Summon Oliphaunt of Jandelay": { actionType: "3", actions: "3" },
  "Glimpse the Netherworld": { actionType: "reaction", actions: "reaction" },
  "The Night is Mine": { actionType: "reaction or 1", actions: "reaction or 1" },
  "Pin the Spears in the Lamb": { rank: 2 },
  "Tenebrous Freedom": { rank: 4 },
  "Theatrical Throwdown": { rank: 5 },
  "Adapt Self": { rarity: "uncommon" },
  "Guiding Star": { traditions: ["divine", "occult", "primal"] },
  "Unending Tears": { traditions: ["arcane", "occult"] },
  "Incarnate Draconic Legion": { traditions: ["arcane", "divine", "occult", "primal"] },
  "Thief of Fortune": { range: "30 feet" },
  "Flame Barrier": { range: "60 feet" },
  // The generated data keeps these damage rolls in prose. Their base damage is
  // unconditional enough to automate: Flame Wisp's wisp and Ideal Mimicry's
  // per-component mental damage.
  "Flame Wisp": {
    damage: [{ formula: "1d4", type: "fire" }],
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d4", type: "fire" }],
      area: null,
    },
  },
  "Ideal Mimicry": {
    damage: [{ formula: "3d6", type: "mental" }],
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d6", type: "mental" }],
      area: null,
    },
  },
  "Heat Metal": {
    damage: [
      { formula: "4d6", type: "fire" },
      { formula: "2d4", type: "fire", persistent: true },
    ],
    heightening: {
      type: "interval",
      interval: 1,
      damage: [
        { formula: "2d6", type: "fire" },
        { formula: "1d4", type: "fire", persistent: true },
      ],
      area: null,
    },
  },
  "Charged Javelin": {
    damage: [
      { formula: "1d6", type: "electricity" },
      { formula: "1", type: "electricity", persistent: true },
    ],
    heightening: {
      type: "interval",
      interval: 1,
      damage: [
        { formula: "1d6", type: "electricity" },
        { formula: "1", type: "electricity", persistent: true },
      ],
      area: null,
    },
  },
  "Gouging Claw": {
    damage: [
      { formula: "2d6", type: "slashing" },
      { formula: "2", type: "bleed", persistent: true },
    ],
    heightening: {
      type: "interval",
      interval: 1,
      damage: [
        { formula: "1d6", type: "slashing" },
        { formula: "1", type: "bleed", persistent: true },
      ],
      area: null,
    },
  },
  "Telekinetic Rend": {
    damage: [{ formula: "1d6", type: "bludgeoning" }],
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d6", type: "bludgeoning" }],
      area: null,
    },
  },
  "Purging Toxins": {
    damage: [{ formula: "3", type: "poison", rankScaled: true }],
    heightening: null,
  },
  "Acid Splash": {
    damage: [
      { formula: "1d6", type: "acid" },
      { formula: "1", type: "acid", splash: true },
    ],
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d6", type: "acid" }],
      area: null,
    },
  },
  "Breath of Life": {
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d8", type: "untyped" }],
      area: null,
    },
  },
  "Gluttonous Growth": {
    heightening: {
      type: "interval",
      interval: 1,
      damage: [{ formula: "2d6", type: "piercing" }],
      area: null,
    },
  },
  "Wall of Ice": {
    heightening: {
      type: "interval",
      interval: 2,
      damage: [{ formula: "1d6", type: "cold" }],
      area: null,
    },
  },
};

/** Deities whose Foundry attributes, domains, fonts, skills, or sanctification drifted. */
export const DEITY_OVERRIDES = {
  Alocer: {
    domains: ["nature", "pain", "zeal"],
    sanctification: {},
  },
  Angazhan: { sanctification: {} },
  Bharnarol: { sanctification: { modal: "can", what: ["holy"] } },
  Charg: { sanctification: { modal: "can", what: ["unholy"] } },
  Chavazvug: { sanctification: { modal: "can", what: ["unholy"] } },
  Cixyron: {
    font: ["harm"],
    sanctification: { modal: "must", what: ["unholy"] },
  },
  Cormion: { font: ["harm", "heal"] },
  Daikitsu: { alternateDomains: ["earth"] },
  Dajermube: { alternateDomains: ["cities", "introspection", "star", "zeal"] },
  Diomazul: {
    font: ["harm", "heal"],
    sanctification: { modal: "can", what: ["unholy"] },
  },
  Droskar: {
    alternateDomains: ["ambition", "fire", "metal", "toil"],
    sanctification: { modal: "can", what: ["unholy"] },
  },
  Elion: { domains: ["cities", "family", "nature", "travel"] },
  "Essence Dancers": { sanctification: {} },
  Husk: { sanctification: { modal: "must", what: ["unholy"] } },
  "Hei Feng": {
    sanctification: { modal: "can", what: ["unholy", "holy"] },
    sanctificationNote: "Can choose holy only if you are a tengu.",
  },
  "Immaculate Growth": { sanctification: { modal: "can", what: ["holy"] } },
  Imot: { font: ["harm"] },
  Ketephys: { font: ["heal"] },
  Kitumu: { sanctification: { modal: "can", what: ["unholy"] } },
  "Lao Shu Po": { alternateDomains: ["secrecy", "wealth"] },
  Laudinmio: {
    alternateDomains: ["wealth"],
    attribute: ["str", "cha"],
    domains: ["change", "creation", "metal", "sorrow"],
  },
  Lissala: {
    alternateDomains: [],
    attribute: ["int", "wis"],
    domains: ["fate", "glyph", "magic", "toil"],
    font: ["harm"],
    sanctification: { modal: "can", what: ["unholy"] },
  },
  "Lissala (The Order of Virtue)": {
    alternateDomains: ["glyph"],
    attribute: ["int", "cha"],
    domains: ["ambition", "duty", "fate", "knowledge"],
    font: ["harm", "heal"],
    sanctification: { modal: "can", what: ["holy", "unholy"] },
  },
  Lorthact: { sanctification: { modal: "can", what: ["unholy"] } },
  Mazludeh: { alternateDomains: ["duty", "nature"] },
  Myr: { sanctification: { modal: "must", what: ["holy"] } },
  Pazuzu: { sanctification: { modal: "must", what: ["unholy"] } },
  Scal: { font: ["harm"] },
  "Sorrow's Sword": { alternateDomains: ["confidence", "fire"] },
  "Srikalis, Sritaming, and Sribaril": { font: ["heal"] },
  Telvrys: { font: ["harm"] },
  Thamir: { font: ["harm"] },
  "The Circle of the Damned": { sanctification: { modal: "must", what: ["unholy"] } },
  "The Perplexing Jest": { attribute: ["con", "cha"] },
  Thremyr: {
    attribute: ["str", "con"],
    sanctification: { modal: "can", what: ["unholy"] },
    skill: ["religion"],
  },
  "Tolte Coatl": { attribute: ["con", "int"] },
  Treerazer: { font: ["harm"] },
  Umarik: {
    font: ["harm"],
    sanctification: { modal: "can", what: ["unholy"] },
  },
  Uskyeria: { font: ["harm", "heal"] },
  Vavaalrav: { font: ["heal"] },
  Ylimancha: { font: ["heal"] },
  Baphomet: { attribute: ["con", "wis"] },
  Corosbel: { attribute: ["con", "wis"] },
  Jezelda: { attribute: ["str", "int"] },
  Kabriri: { attribute: ["dex", "int"] },
  Shawnari: { attribute: ["int", "cha"] },
  Shyka: { attribute: ["con", "int"] },
  "Conqueror Worm": { alternateDomains: [] },
};

/** Class training choices the Foundry export encodes only as ChoiceSet rules. */
export const CLASS_OVERRIDES = {
  Fighter: {
    skillChoices: [
      { prompt: "Choose Acrobatics or Athletics", options: ["acrobatics", "athletics"], count: 1 },
    ],
  },
  Ranger: {
    trainedSkills: { value: ["nature", "survival"], additional: 4, custom: "" },
  },
  Animist: {
    skillChoices: [
      {
        prompt: "Choose Nature or Occultism",
        options: ["nature", "occultism"],
        count: 1,
      },
    ],
  },
  Runesmith: {
    skillChoices: [
      {
        prompt: "Choose Arcana, Nature, Occultism, or Religion",
        options: ["arcana", "nature", "occultism", "religion"],
        count: 1,
      },
    ],
  },
};

/** Feats whose category/remaster metadata drifted in the export. */
export const FEAT_OVERRIDES = {
  "One Among the Masses": { category: "class" },
  "Deathless Servant": { category: "class" },
  "Mystic Life Force": { category: "class" },
  "Dormant Eruption": { remaster: true },
  "Shatter Space": { remaster: true },
  "Walk on the Wind": { remaster: true },
  Chronocognizance: { remaster: true },
  "Shackles of Law": { remaster: true },
  "Trailblazing Stride": { remaster: true },
  // AoN-verified level/action corrections from the December 2026 site audit.
  "Devoted Focus": { level: 12 },
  "Uplifting Winds": { level: 16 },
  "Ritual Reversion": { actionType: "action", actions: 2 },
  "Unobstructed Shot": { actionType: "action", actions: 2 },
};

/** Hazard stat corrections. */
export const HAZARD_OVERRIDES = {
  "Insistent Privacy Fence": { stealth: 20 },
  Snowfall: { ac: 18, fortitude: 11, reflex: 3 },
};

/** Vehicle stat/remaster corrections. */
export const VEHICLE_OVERRIDES = {
  "Battery Tower": { level: 16 },
  "Undersurf Boat": { level: 5 },
  Cart: { hardness: 4 },
  "Cauldron of Flying": { hp: 79 },
  "Hellclad Trireme": { hardness: 20 },
  "Sky Chariot, Armored": { price: { gp: 12000 } },
  "Flying Fortress": { price: { gp: 210000 } },
  "The Dark Prince": { remaster: true },
};

/** Ancestry fields the Foundry export omits. */
export const ANCESTRY_OVERRIDES = {
  "Awakened Animal": {
    hpBySize: { tiny: 6, sm: 6, med: 8, lg: 10 },
    sizeChoices: ["tiny", "sm", "med", "lg"],
    speed: 0,
    speedNote: "Determined by heritage",
  },
  Kashrishi: { languages: ["common", "kashrishi"] },
  Dragonet: { traits: ["dragon", "dragonet"] },
  Fleshwarp: { traits: ["aberration", "fleshwarp", "humanoid"] },
  Poppet: { traits: ["construct", "humanoid", "poppet"] },
};

/** Heritage speed data that the Foundry export leaves only in prose. */
export const HERITAGE_OVERRIDES = {
  "Climbing Animal": { speeds: { base: 20, other: [{ type: "climb", value: 20 }] } },
  "Flying Animal": { speeds: { base: 20, other: [] } },
  "Running Animal": { speeds: { base: 30, other: [] } },
  "Swimming Animal": { speeds: { base: 20, other: [{ type: "swim", value: 20 }] } },
};

/** Background choices that exist only in the published prose. */
/** Background choices that exist only in the published prose. */
export function addProseLoreChoices(backgrounds) {
  for (const background of backgrounds) {
    if ((background.lore ?? []).length || (background.loreChoices ?? []).length) continue;
    const text = String(background.description ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;/gi, " ")
      .replace(/\s+/g, " ");
    if (!/\blore\b/i.test(text)) continue;
    const loreSentences = text
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => /\blore\b/i.test(sentence));
    const generic = loreSentences.some((sentence) =>
      /such as|related to|of your choice|for your|associated with|\ba lore skill\b|any lore/i.test(
        sentence
      )
    );
    const names = [
      ...new Set(
        [...text.matchAll(/\b([A-Z][A-Za-z'’]+(?:\s+[A-Z][A-Za-z'’]+){0,2})\s+Lore\b/g)]
          .map((match) => match[0].replace(/\s+/g, " ").trim())
          .filter((name) => !/^(a|an|the|any|one|your|this|that|such|specific)\b/i.test(name))
      ),
    ];
    background.loreChoices =
      generic || names.length === 0
        ? [{ prompt: "Choose a Lore skill", options: [], count: 1 }]
        : [
            {
              prompt: names.length === 1 ? `Choose ${names[0]}` : `Choose ${names.join(" or ")}`,
              options: names,
              count: 1,
            },
          ];
  }
  return backgrounds;
}

export const BACKGROUND_OVERRIDES = {
  "Bachuan Revolutionary": { lore: ["Legal Lore"] },
  "Bekyar Restorer": { lore: ["Abyssal Lore"] },
  "Eagle Hunter": {
    grantedFeats: [
      { id: "feat:nowEaHgIyij7im8F", name: "Train Animal", level: 1 },
      { id: "feat:6yPrvbSDaa8glLjn", name: "Pet", level: 1 },
    ],
  },
  "Outskirt Dweller": {
    featChoices: [],
    grantedFeats: [{ id: "feat:4tTkRyOQ0VuRBac3", name: "Terrain Expertise", level: 1 }],
  },
  "Planar Migrant": {
    grantedFeats: [
      { id: "feat:C0Tcelg3BAPhML6J", name: "Hefty Hauler", level: 1 },
      { id: "feat:bh2jHyyYrkLMsIdX", name: "Prescient Planner", level: 1 },
    ],
  },
  "Brevic Noble": {
    trainedSkills: [],
    skillChoices: [
      {
        prompt: "Choose your Brevic lineage skill",
        options: ["crafting", "society", "athletics", "survival", "diplomacy", "deception"],
        count: 1,
      },
    ],
    loreChoices: [
      {
        prompt: "Choose your Brevic lineage Lore skill",
        options: [
          "Architecture Lore",
          "Mercantile Lore",
          "Fishing Lore",
          "Hunting Lore",
          "Brevoy Lore",
          "Politics Lore",
        ],
        count: 1,
      },
    ],
  },
  Noble: {
    loreChoices: [
      {
        prompt: "Choose Genealogy Lore or Heraldry Lore",
        options: ["Genealogy Lore", "Heraldry Lore"],
        count: 1,
      },
    ],
  },
  "Street Urchin": {
    loreChoices: [
      {
        prompt: "Choose a Lore skill for the city where you lived",
        options: [],
        count: 1,
      },
    ],
  },
  "Gold Falls Regular": {
    loreChoices: [
      {
        prompt: "Choose Cooking Lore or Volcano Lore",
        options: ["Cooking Lore", "Volcano Lore"],
        count: 1,
      },
    ],
  },
  "Second Chance Champion": { trainedSkills: ["acrobatics"] },
  "Streetfood Vendor": {
    skillChoices: [
      {
        prompt: "Choose Crafting or Society",
        options: ["crafting", "society"],
        count: 1,
      },
    ],
  },
  "Archival Assistant": {
    boosts: [
      { from: ["con", "wis"], fixed: false },
      { from: [...ALL_ABILITIES], fixed: false },
    ],
  },
  "Chitterwood Refugee": {
    boosts: [
      { from: ["con", "wis"], fixed: false },
      { from: [...ALL_ABILITIES], fixed: false },
    ],
  },
};

/** Creature entries with confirmed transcription errors in the Foundry export. */
export const MONSTER_OVERRIDES = {
  ...generatedMonsterOverrides,
  "Totum Font": { hp: 325 },
  Adlet: { level: 9 },
  Zebub: { hp: 45 },
  "Oread Guard": {
    ac: 17,
    fortitude: 7,
    hp: 20,
    perception: 7,
    reflex: 6,
    skills: { society: { base: 3 } },
    will: 5,
  },
  // Foundry omits spelldc on these entries; restore the published DC and the
  // rules-derived spell attack modifier (DC - 10).
  "Kitsune Trickster": {
    spellcasting: [
      {
        id: "MvhfdrtoGXFUqvIO",
        name: "Primal Spontaneous Spells",
        tradition: "primal",
        type: "spontaneous",
        attack: 10,
        dc: 18,
      },
    ],
  },
  Dvorovoi: {
    spellcasting: [
      {
        id: "VbQ3aBtjsFtweu9k",
        name: "Primal Innate Spells",
        tradition: "primal",
        type: "innate",
        attack: 10,
        dc: 20,
      },
    ],
  },
  Esobok: {
    spellcasting: [
      {
        id: "LMPfxeF6hmAkRpyE",
        name: "Divine Innate Spells",
        tradition: "divine",
        type: "innate",
        // Published statblock lists DC 17 and no spell attack (the esobok has
        // no attack spells); derive the standard DC - 10 attack modifier.
        attack: 7,
        dc: 17,
      },
    ],
  },
  Jyoti: {
    spellcasting: [
      {
        id: "tO7xFjOE4FLorRTK",
        name: "Occult Innate Spells",
        tradition: "occult",
        type: "innate",
        attack: 20,
        dc: 28,
      },
    ],
  },
  Tzitzimitl: {
    spellcasting: [
      {
        id: "1r5gMk85DnCBJX6E",
        name: "Occult Innate Spells",
        tradition: "occult",
        type: "innate",
        // Published statblock lists DC 38 and no spell attack; derive the
        // standard DC - 10 attack modifier.
        attack: 28,
        dc: 38,
      },
    ],
  },
};

/**
 * Equipment level/price/bulk/rarity/trait values corrected against the
 * published item pages on Archives of Nethys. Foundry's data still carries a
 * number of transcription errors (mostly prices off by a factor of ten and
 * variant levels assigned to the wrong rarity tier), so these corrections are
 * applied after every ingest.
 */
export const EQUIPMENT_OVERRIDES = {
  // Foundry fixes that predate the 2026-12 audit.
  Switchscythe: { bulk: 2 },
  Polytool: { bulk: 0.1 },
  "Holy Water": { weapon: { group: "bomb" } },
  "Unholy Water": { weapon: { group: "bomb" } },
  Donchak: { traits: ["hampering", "reach", "reload-1", "tethered", "thrown-20"] },
  "Clockwork Macuahuitl": { traits: ["backswing", "clockwork", "forceful", "versatile-b"] },
  "Rotary Bow": { weapon: { group: "bow" } },
  "Taw Launcher": { weapon: { group: "bow" } },
  "Tri-bladed Katar": { weapon: { group: "brawling" } },

  // Level corrections.
  "Rattling Bolt (Greater)": { level: 16 },
  "Vernai Shell": { level: 15 },
  "Blood-Drinker": { level: 16 },
  Lifebloom: { level: 8 },
  "Reaper's Sigh": { level: 8 },
  "Songbird's Brush": { level: 15 },
  "Chimera Thread": { level: 4 },
  "Harpy's Talon": { level: 2 },
  "Stolen Countenance": { level: 11 },
  "Beekeeper's Smoker": { level: 2 },
  "Traveler's Chair": { level: 1, price: { gp: 5 } },
  "Cartographer's Kit": { level: 3, price: { gp: 42 }, bulk: 1 },
  // Foundry has the two variant names reversed. Set the correct names by
  // stable ID so re-running overrides stays idempotent.
  "item:tajXzwAgjUBZLD6b": { name: "Judgment Thurible (Greater)" },
  "item:4PtxcrCPnBhhYmg4": { name: "Judgment Thurible (Major)" },
  "Buckle Armor": { remaster: true },
  "Purloining Cloak": { remaster: true },
  "Kraken's Guard": { bulk: 1 },
  // Precious-material stock shares the refined material's level.
  "Adamantine Chunk": { level: 8 },
  "Adamantine Ingot": { level: 8 },
  "Orichalcum Chunk": { level: 17 },
  "Orichalcum Ingot": { level: 17 },
  "Oneiric Crystals of the Slumberer": { remaster: true },

  // Price corrections.
  "Rusting Ammunition (Greater)": { price: { gp: 3600 } },
  "Elven Chain (Standard-Grade)": { price: { gp: 2500 } },
  "Elven Chain (High-Grade)": { price: { gp: 52000 } },
  "Slumber Arrow": { price: { gp: 10 } },
  "Dark Pepper Powder": { price: { gp: 7 } },
  "Digly's Oil of Sympathy (Minor)": { price: { gp: 40 } },
  Fearcracker: { price: { gp: 5 } },
  "Hero Killer": { price: { gp: 120 } },
  "Look-Me-Not": { price: { gp: 150 } },
  "One Day's Breath": { price: { gp: 6 } },
  "Three Day's Breath": { price: { gp: 25 } },
  "Ten Day's Breath": { price: { gp: 100 } },
  "Aeon Stone (Peering)": { price: { gp: 9500 } },
  "Arclord Eye": { price: { gp: 350 } },
  "Bellows Pipes": { price: { gp: 50 } },
  "Chromatic Robe": { price: { gp: 950 } },
  "Gloves of Precision": { price: { gp: 900 } },
  "Paradigm Cube": { price: { gp: 450 } },
  "Ring of Fair Assessment": { price: { gp: 35 } },
  "Sanguine Pendant (Greater)": { price: { gp: 13000 } },
  "The Lens of the Outreaching Eye": { price: { sp: 1 } },
  "Traitor's Ring": { price: { gp: 1, sp: 5 } },
  "Undertaker's Manifest": { price: { gp: 220 } },
  "Whispering Veil": { price: { gp: 2600 } },
  "Sihedron Medallion": { price: { gp: 16 } },
  "Lyrakien Staff": { price: { gp: 225 } },
  "Mentalist's Staff (Greater)": { price: { gp: 460 } },
  "Steelscour (Major)": { price: { gp: 210 } },
  "Hollow Robes": { price: { gp: 300 } },

  // Rarity corrections.
  Swarmsuit: { rarity: "uncommon", armor: { checkPenalty: -1 } },
  "Swarmsuit (Impenetrable)": { rarity: "uncommon" },

  // Bulk corrections.
  // Kits carry one bundle Bulk value in the published rules. Foundry omits
  // `system.bulk` on kit items because the contents are nested instead.
  "Adventurer's Pack": { bulk: 1 },
  "Cloister Robe (Lesser)": { bulk: 1 },
  "Cloister Robe (Moderate)": { bulk: 1 },
  "Cloister Robe (Greater)": { bulk: 1 },
  "Cloister Robe (Major)": { bulk: 1 },
  "Tales in Timber": { bulk: 2 },
  "Tales in Timber (Greater)": { bulk: 2 },
  "Tales in Timber (Major)": { bulk: 2 },
  "Smuggler's Sack (Type I)": { bulk: 1 },
  "Smuggler's Sack (Type II)": { bulk: 1 },
  "Smuggler's Sack (Type III)": { bulk: 1 },
  "Smuggler's Sack (Type IV)": { bulk: 1 },
  "Smuggler's Sack (Type V)": { bulk: 1 },
  "Knapsack of Halflingkind": { bulk: 0.1 },
  "Knapsack of Halflingkind (Greater)": { bulk: 0.1 },
  "Feyfoul (Lesser)": { bulk: 0.1 },
  "Feyfoul (Moderate)": { bulk: 0.1 },
  "Feyfoul (Greater)": { bulk: 0.1 },
  "Poet's Fritter (Lesser)": { bulk: 0.1 },
  "Poet's Fritter (Moderate)": { bulk: 0.1 },
  "Poet's Fritter (Greater)": { bulk: 0.1 },
  "Smoke Screen Snare (Lesser)": { bulk: 0.1 },
  "Smoke Screen Snare (Greater)": { bulk: 0.1 },
  "Sparking Spellgun (Moderate)": { bulk: 0.1 },
  "Sparking Spellgun (Greater)": { bulk: 0.1 },
  "Crown of the Fire Eater": { bulk: 0.1 },
  "Crown of the Fire Eater (Greater)": { bulk: 0.1 },
  "Crown of the Fire Eater (Major)": { bulk: 0.1 },
  "Commander's Signet": { bulk: 0.1 },
  "General's Signet": { bulk: 0.1 },
  Eversweep: { bulk: 0.1 },
  "Eversweep (Greater)": { bulk: 0.1 },
  "Jester's Bell": { bulk: 0.1 },
  "Jester's Bell (Greater)": { bulk: 0.1 },
  "Jester's Bell (Major)": { bulk: 0.1 },
  "Tattletale Orb (Clear Quartz)": { bulk: 1 },
  "Tattletale Orb (Moonstone)": { bulk: 1 },
  "Tattletale Orb (Obsidian)": { bulk: 1 },
  "Tattletale Orb (Peridot)": { bulk: 1 },
  "Tattletale Orb (Selenite)": { bulk: 1 },
  "Waffle Iron (Mithral)": { bulk: 1 },
  "Waffle Iron (High-grade Mithral)": { bulk: 1 },
  "Staff of Metal": { bulk: 1 },
  "Staff of Metal (Greater)": { bulk: 1 },
  "Staff of Metal (Major)": { bulk: 1 },
  "Buzzsaw Axe": { bulk: 1 },
  "Buzzsaw Axe (Greater)": { bulk: 1 },
  "Buzzsaw Axe (Major)": { bulk: 1 },
  "Floating Tent (Four-Person)": { bulk: 2 },
  "Fan of Soothing Winds": { bulk: 1 },
  "Fan of Soothing Winds (Greater)": { bulk: 1 },
  "Staff-Storing Shield": { bulk: 1 },
  "Wondrous Figurine, Stuffed Fox": { bulk: 0.1 },
  "Skyrider Sword": { bulk: 1 },
  "Skyrider Sword (Greater)": { bulk: 1 },
};

/**
 * Foundry stores both melee and ranged NPC strikes as item type "melee"; a
 * nonzero range increment is the reliable ranged indicator.
 */
export function normalizeMonsterAttackTypes(monsters) {
  for (const monster of monsters) {
    for (const attack of monster.attacks ?? []) {
      attack.type = attack.range != null && Number(attack.range) > 0 ? "ranged" : "melee";
    }
  }
  return monsters;
}

export function applyNameOverrides(items, overrides) {
  return items.map((item) => {
    const override = overrides[item.id] ?? overrides[item.name];
    if (!override) return item;
    const merged = { ...item, ...override };
    if (override.price) {
      const gp = Number(override.price.gp ?? 0) || 0;
      const sp = Number(override.price.sp ?? 0) || 0;
      const cp = Number(override.price.cp ?? 0) || 0;
      merged.price = { gp, sp, cp, cpTotal: gp * 100 + sp * 10 + cp };
    }
    if (override.weapon && item.weapon) merged.weapon = { ...item.weapon, ...override.weapon };
    if (override.armor && item.armor) merged.armor = { ...item.armor, ...override.armor };
    if (override.shield && item.shield) merged.shield = { ...item.shield, ...override.shield };
    if (override.skills && item.skills) merged.skills = { ...item.skills, ...override.skills };
    return merged;
  });
}

/** Deity weapons are stored as Foundry slugs; publish normal English names. */
export function normalizeDeityWeapons(deities, equipment = []) {
  const key = (value) =>
    String(value)
      .normalize("NFKD")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const byName = new Map(equipment.map((item) => [key(item.name), item.name.toLowerCase()]));
  // Foundry uses slugs for category-like weapons that have no single item row.
  const aliases = new Map([
    ["shuriken drone", "shuriken (drone)"],
    ["alchemical bomb", "alchemical bomb"],
    ["natural attacks", "natural attacks"],
    ["unarmed attacks", "unarmed attacks"],
  ]);
  for (const deity of deities) {
    deity.weapons = (deity.weapons ?? []).map((weapon) => {
      const slug = String(weapon);
      const normalized = key(slug);
      return (
        byName.get(normalized) ??
        aliases.get(normalized) ??
        slug.replace(/-/g, " ").replace(/\s+/g, " ").trim()
      );
    });
  }
  return deities;
}

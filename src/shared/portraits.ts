export type PortraitAncestry =
  "Human" | "Elf" | "Orc" | "Tiefling" | "Dwarf" | "Gnome" | "Goblin" | "Halfling" | "Leshy";

export type PortraitRole = "martial" | "arcane" | "divine" | "skill";

export interface BuiltinPortrait {
  id: string;
  name: string;
  ancestry: PortraitAncestry;
  role: PortraitRole;
  tags: string[];
  url: string;
  credit: string;
  license: string;
  sourceUrl: string;
}

const WARHEAD_CREDIT = "Portrait by WarheadDnC";
const WARHEAD_SOURCE = "https://warheaddnc.itch.io/385-fantasy-portraits";
const WARHEAD_LICENSE = "Free use (WarheadDnC)";
const OOZEJAR_CREDIT = "Illustration by Oozejar / Gourdin Konbo Club";
const OOZEJAR_SOURCE = "https://gourdin-konbo-club.itch.io/illustrated-bestiary";
const OOZEJAR_LICENSE = "CC BY-SA 4.0";

function warhead(
  id: string,
  name: string,
  ancestry: PortraitAncestry,
  role: PortraitRole,
  tags: string[]
): BuiltinPortrait {
  return {
    id,
    name,
    ancestry,
    role,
    tags,
    url: `/portraits/${id}.webp`,
    credit: WARHEAD_CREDIT,
    license: WARHEAD_LICENSE,
    sourceUrl: WARHEAD_SOURCE,
  };
}

function oozejar(
  id: string,
  name: string,
  ancestry: PortraitAncestry,
  role: PortraitRole,
  tags: string[]
): BuiltinPortrait {
  return {
    id,
    name,
    ancestry,
    role,
    tags,
    url: `/portraits/${id}.webp`,
    credit: OOZEJAR_CREDIT,
    license: OOZEJAR_LICENSE,
    sourceUrl: OOZEJAR_SOURCE,
  };
}

export const BUILTIN_PORTRAITS: BuiltinPortrait[] = [
  warhead("human-ranger", "Greenwood ranger", "Human", "skill", ["ranger", "hunter"]),
  warhead("human-scout", "Briar scout", "Human", "skill", ["ranger", "rogue"]),
  oozejar("human-acolyte", "Lantern acolyte", "Human", "divine", ["cleric", "acolyte"]),
  oozejar("human-bandit", "Roadside bandits", "Human", "skill", ["rogue", "bandit"]),
  oozejar("human-berserker", "Fur-clad berserker", "Human", "martial", ["barbarian", "berserker"]),
  oozejar("human-hooded", "Hooded wanderer", "Human", "arcane", ["rogue", "wanderer"]),

  warhead("elf-blade", "Duskblade", "Elf", "martial", ["fighter", "magus"]),
  warhead("elf-warlock", "Void-touched warlock", "Elf", "arcane", ["warlock", "sorcerer"]),
  warhead("elf-moonpriest", "Moon priest", "Elf", "divine", ["cleric", "oracle"]),
  warhead("elf-shadow", "Shadow scout", "Elf", "skill", ["rogue", "scout"]),
  warhead("elf-oracle", "Starlit oracle", "Elf", "divine", ["oracle", "cleric"]),
  warhead("elf-mage", "Moonlit mage", "Elf", "arcane", ["wizard", "mage"]),
  warhead("elf-warden", "Canopy warden", "Elf", "skill", ["ranger", "warden"]),
  warhead("elf-loremaster", "Lorekeeper", "Elf", "arcane", ["wizard", "loremaster"]),
  warhead("elf-duskblade", "Elder duskblade", "Elf", "martial", ["magus", "fighter"]),
  warhead("elf-stargazer", "Stargazer", "Elf", "arcane", ["wizard", "astrologer"]),

  warhead("orc-warrior", "Ironjaw warrior", "Orc", "martial", ["fighter", "warrior"]),
  warhead("orc-berserker", "Bloodmane berserker", "Orc", "martial", ["barbarian", "berserker"]),
  warhead("orc-warden", "Tusk warden", "Orc", "martial", ["champion", "guard"]),
  warhead("orc-hunter", "Badlands hunter", "Orc", "skill", ["ranger", "hunter"]),
  warhead("orc-shaman", "Ancestor shaman", "Orc", "divine", ["oracle", "shaman"]),
  warhead("orc-chieftain", "War chieftain", "Orc", "martial", ["fighter", "chieftain"]),
  warhead("orc-scout", "Ridge scout", "Orc", "skill", ["rogue", "scout"]),
  warhead("orc-bloodrager", "Bloodrager", "Orc", "martial", ["barbarian", "bloodrager"]),

  warhead("tiefling-hellknight", "Hellknight revenant", "Tiefling", "martial", [
    "champion",
    "hellknight",
  ]),
  warhead("tiefling-voidcaller", "Voidcaller", "Tiefling", "arcane", ["sorcerer", "warlock"]),

  oozejar("dwarf-forgewarden", "Forge warden", "Dwarf", "martial", ["fighter", "forge"]),
  oozejar("gnome-illusionist", "Illusionist tinker", "Gnome", "arcane", ["wizard", "illusionist"]),
  oozejar("goblin-cutpurse", "Cutpurse", "Goblin", "skill", ["rogue", "cutpurse"]),
  oozejar("goblin-redcap", "Redcap marauder", "Goblin", "martial", ["fighter", "redcap"]),
  oozejar("halfling-scout", "Hearth scout", "Halfling", "skill", ["ranger", "scout"]),
  oozejar("leshy-grovewarden", "Grove warden", "Leshy", "divine", ["druid", "warden"]),
];

export function builtinPortraitUrl(id: string): string | null {
  return BUILTIN_PORTRAITS.find((portrait) => portrait.id === id)?.url ?? null;
}

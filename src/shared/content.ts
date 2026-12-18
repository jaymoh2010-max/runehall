import type {
  CampaignRuleset,
  CampaignSourcePack,
  CharacterContext,
  CharacterDraft,
  ContentMode,
} from "./types";

export const CAMPAIGN_SOURCE_PACKS: ReadonlyArray<{
  id: CampaignSourcePack;
  label: string;
  sources: readonly string[];
}> = [
  {
    id: "age-of-ashes",
    label: "Age of Ashes",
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
    sources: ["Pathfinder Lost Omens Firebrands"],
  },
  {
    id: "book-of-the-dead",
    label: "Book of the Dead",
    sources: ["Pathfinder Book of the Dead", "Book of the Dead"],
  },
];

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

/** A player-facing explanation of out-of-scope Pathbuilder content. */
export function characterContentViolationMessage(
  violations: CharacterContentViolation[],
  ruleset: CampaignRuleset | null | undefined
): string {
  if (!violations.length) return "";
  const listed = violations
    .slice(0, 6)
    .map((entry) => `${entry.kind}: ${entry.name} (${entry.source})`)
    .join(", ");
  const extra = violations.length > 6 ? ` and ${violations.length - 6} more` : "";
  return `This character uses options outside ${rulesetLabel(ruleset)}: ${listed}${extra}. Remove those options or ask the GM to use a broader ruleset.`;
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

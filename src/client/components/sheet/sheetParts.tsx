import { Dices, Star } from "lucide-react";
import type {
  AbilityKey,
  CharacterFavorite,
  DegreeOfSuccess,
  Equipment,
  RollResult,
  SaveKey,
} from "../../../shared/types";
import { titleCase } from "../../../shared/rules";
import { actionCostGlyphs } from "../../../shared/actionCost";
import type { RecoveryActivity } from "../../../shared/recovery";
import type { RefocusResult } from "../../../shared/refocus";

/*
 * Module-level constants, small helpers, and leaf components for the
 * character sheet, split out of CharacterSheetView.tsx.
 */

export type SheetTab = "overview" | "gear" | "spells" | "feats" | "details" | "status";

export function FavoriteStarButton({
  favorite,
  active,
  disabled,
  onToggle,
}: {
  favorite: CharacterFavorite;
  active: boolean;
  disabled?: boolean;
  onToggle: (favorite: CharacterFavorite) => void;
}) {
  return (
    <button
      type="button"
      className={`pb-favorite-star${active ? " is-on" : ""}`}
      aria-label={
        active ? `Remove ${favorite.name} from favorites` : `Add ${favorite.name} to favorites`
      }
      aria-pressed={active}
      title={active ? "Remove from favorites" : "Add to favorites"}
      disabled={disabled}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle(favorite);
      }}
    >
      <Star size={14} fill={active ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

// "overview" is the Play tab: strikes and actions grouped by action cost.
export const TABS: { id: SheetTab; label: string }[] = [
  { id: "overview", label: "Play" },
  { id: "spells", label: "Spells" },
  { id: "gear", label: "Inventory" },
  { id: "feats", label: "Feats & Features" },
  { id: "status", label: "Status" },
  { id: "details", label: "Notes & Bio" },
];

/** Small dice mark shown on every control that posts a roll. */
export const SAVE_SHORT: Record<SaveKey, string> = {
  fortitude: "Fort",
  reflex: "Ref",
  will: "Will",
};

export function RollMark({ size = 12 }: { size?: number }) {
  return <Dices size={size} aria-hidden="true" className="pb-roll-mark" />;
}

export const RANK_LABELS = ["U", "T", "E", "M", "L"];
export const RANK_NAMES = ["Untrained", "Trained", "Expert", "Master", "Legendary"];

export function nameInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase());
  return letters.join("") || "?";
}

export type CostGroupId = "one" | "two" | "three" | "reaction" | "free" | "other";

export const COST_GROUPS: { id: CostGroupId; glyph: string; label: string }[] = [
  { id: "one", glyph: "◆", label: "1 action" },
  { id: "two", glyph: "◆◆", label: "2 actions" },
  { id: "three", glyph: "◆◆◆", label: "3 actions" },
  { id: "reaction", glyph: "↩", label: "Reactions" },
  { id: "free", glyph: "◇", label: "Free actions" },
  { id: "other", glyph: "", label: "Activities and other" },
];

/** Place an action cost (see formatActionCost) in a Play-tab group. */
export function costGroupOf(cost: string): CostGroupId {
  const first = actionCostGlyphs(cost)[0];
  if (!first) return "other";
  if (first.kind === "reaction") return "reaction";
  if (first.kind === "free") return "free";
  if (first.kind === "actions") {
    return first.count === 1 ? "one" : first.count === 2 ? "two" : "three";
  }
  return "other";
}

export const COIN_LABELS = { gp: "Gold", sp: "Silver", cp: "Copper" } as const;

export const COMPANION_KIND_LABELS: Record<string, string> = {
  animal: "Animal companion",
  familiar: "Familiar",
  eidolon: "Eidolon",
  summon: "Summon",
};

/** Coins are whole, non-negative values; keep absurd pastes from overflowing. */
export function parsePurseCoin(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(1_000_000_000, Math.floor(parsed)));
}
export const ABILITY_LABELS: Record<AbilityKey, string> = {
  str: "STR",
  dex: "DEX",
  con: "CON",
  int: "INT",
  wis: "WIS",
  cha: "CHA",
};
export const SAVE_LABELS: Record<SaveKey, string> = {
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
};

export type ItemCategoryId =
  | "all"
  | "weapon"
  | "armor"
  | "shield"
  | "consumable"
  | "ammo"
  | "equipment"
  | "rune"
  | "treasure"
  | "container"
  | "custom"
  | "other";

export interface ItemSubcategory {
  id: string;
  label: string;
  values?: string[];
}

export const ITEM_CATEGORY_LABELS: Record<ItemCategoryId, string> = {
  all: "All",
  weapon: "Weapons",
  armor: "Armor",
  shield: "Shields",
  consumable: "Consumables",
  ammo: "Ammunition",
  equipment: "Gear",
  rune: "Runes",
  treasure: "Treasure",
  container: "Containers",
  custom: "Custom",
  other: "Other",
};

export const ITEM_CATEGORIES: {
  id: ItemCategoryId;
  type?: string;
  runeOnly?: boolean;
  subcategories?: ItemSubcategory[];
}[] = [
  { id: "all" },
  {
    id: "weapon",
    type: "weapon",
    subcategories: [
      { id: "all", label: "All weapons" },
      { id: "simple", label: "Simple", values: ["simple"] },
      { id: "martial", label: "Martial", values: ["martial"] },
      { id: "advanced", label: "Advanced", values: ["advanced"] },
      { id: "unarmed", label: "Unarmed", values: ["unarmed"] },
    ],
  },
  {
    id: "armor",
    type: "armor",
    subcategories: [
      { id: "all", label: "All armor" },
      { id: "unarmored", label: "Unarmored", values: ["unarmored"] },
      { id: "light", label: "Light", values: ["light"] },
      { id: "medium", label: "Medium", values: ["medium"] },
      { id: "heavy", label: "Heavy", values: ["heavy"] },
      { id: "barding", label: "Barding", values: ["light-barding", "heavy-barding"] },
    ],
  },
  { id: "shield", type: "shield" },
  {
    id: "consumable",
    type: "consumable",
    subcategories: [
      { id: "all", label: "All consumables" },
      { id: "potion", label: "Potions", values: ["potion"] },
      { id: "elixir", label: "Elixirs", values: ["elixir"] },
      { id: "oil", label: "Oils", values: ["oil"] },
      { id: "talisman", label: "Talismans", values: ["talisman"] },
      { id: "wand", label: "Wands", values: ["wand"] },
      { id: "scroll", label: "Scrolls", values: ["scroll"] },
      { id: "snare", label: "Snares", values: ["snare"] },
      { id: "poison", label: "Poisons", values: ["poison"] },
      { id: "mutagen", label: "Mutagens", values: ["mutagen"] },
      {
        id: "other",
        label: "Other",
        values: ["other", "catalyst", "fulu", "gadget", "drug", "toolkit"],
      },
    ],
  },
  { id: "ammo", type: "ammo" },
  { id: "equipment", type: "equipment" },
  { id: "rune", type: "equipment", runeOnly: true },
  { id: "treasure", type: "treasure" },
  { id: "container", type: "backpack,kit" },
];

export const ITEM_CATEGORY_ORDER: ItemCategoryId[] = [
  "weapon",
  "armor",
  "shield",
  "consumable",
  "ammo",
  "equipment",
  "rune",
  "treasure",
  "container",
  "custom",
  "other",
];

export const ITEM_LEVEL_FILTERS: {
  id: string;
  label: string;
  min?: number;
  max?: number;
}[] = [
  { id: "all", label: "Any level" },
  { id: "0", label: "Level 0", min: 0, max: 0 },
  { id: "1-3", label: "Levels 1–3", min: 1, max: 3 },
  { id: "4-6", label: "Levels 4–6", min: 4, max: 6 },
  { id: "7-10", label: "Levels 7–10", min: 7, max: 10 },
  { id: "11-15", label: "Levels 11–15", min: 11, max: 15 },
  { id: "16+", label: "Levels 16+", min: 16 },
];

export function itemCategoryForType(type: string): ItemCategoryId {
  if (
    type === "weapon" ||
    type === "armor" ||
    type === "shield" ||
    type === "consumable" ||
    type === "ammo" ||
    type === "equipment" ||
    type === "treasure"
  ) {
    return type;
  }
  if (type === "backpack" || type === "kit") return "container";
  if (type === "custom") return "custom";
  return "other";
}

export function itemCategoryFor(item: Equipment): ItemCategoryId {
  if (item.type === "equipment" && item.usage.startsWith("etched-onto")) return "rune";
  return itemCategoryForType(item.type);
}

export function equipmentTypeLabel(item: Equipment): string {
  switch (item.type) {
    case "weapon":
      return `${titleCase(item.weapon?.category ?? "weapon")} weapon`;
    case "armor":
      return `${titleCase(item.armor?.category ?? "armor")} armor`;
    case "shield":
      return "Shield";
    case "consumable":
      return titleCase(item.consumable?.category ?? "consumable");
    case "ammo":
      return "Ammunition";
    case "treasure":
      return "Treasure";
    case "backpack":
      return "Container";
    case "kit":
      return "Kit";
    case "equipment":
      if (item.usage.startsWith("etched-onto")) return "Rune";
      return item.traits.includes("magical") ? "Magic item" : "Gear";
    case "custom":
      return "Custom item";
    default:
      return titleCase(item.type || "Item");
  }
}

export interface LastRoll {
  label: string;
  total: number;
  breakdown: string;
}

export interface RecoveryResult {
  targetId: string;
  targetName: string;
  activity: RecoveryActivity;
  dc: number;
  degree: DegreeOfSuccess;
  roll: RollResult;
  healingRoll: RollResult | null;
  damageRoll: RollResult | null;
  healed: number;
  damage: number;
  notes: string[];
}

export interface RefocusOutcome {
  focusBefore: number;
  focusAfter: number;
  focusMax: number;
  restored: number;
  fullRefill: string | null;
  bonusSource: RefocusResult["bonusSource"];
  curseboundBefore: number;
  curseboundAfter: number;
  curseboundReduced: boolean;
  notes: string[];
}

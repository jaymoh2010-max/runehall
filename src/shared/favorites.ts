import { validateFormula } from "./dice";
import type {
  CharacterFavorite,
  CharacterPlay,
  DiceRollMeta,
  FavoriteKind,
  FavoriteRoll,
  RollDamageInfo,
  RollKind,
} from "./types";

export const FAVORITE_LIMIT = 50;

export const FAVORITE_KINDS: FavoriteKind[] = [
  "weapon",
  "spell",
  "check",
  "save",
  "ability",
  "action",
];

export const FAVORITE_KIND_LABELS: Record<FavoriteKind, string> = {
  weapon: "WEAPON",
  spell: "SPELL",
  check: "CHECK",
  save: "SAVE",
  ability: "ABILITY",
  action: "ACTION",
};

const ROLL_KINDS: RollKind[] = ["attack", "damage", "heal", "check", "other"];
const MAX_ROLLS_PER_FAVORITE = 12;

/** A character group shown in the chat panel's Favorites tab. */
export interface FavoriteCharacterGroup {
  characterId: string;
  characterName: string;
  favorites: CharacterFavorite[];
}

function trimmedText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeFavoriteDamage(value: unknown): RollDamageInfo | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const info: RollDamageInfo = {};
  const damageType = trimmedText(raw.damageType, 40).toLowerCase();
  if (damageType) info.damageType = damageType;
  if (typeof raw.material === "string") {
    info.material = trimmedText(raw.material, 40).toLowerCase() || null;
  }
  for (const key of ["critical", "nonlethal", "area", "magical", "precision", "splash"] as const) {
    if (typeof raw[key] === "boolean") info[key] = raw[key];
  }
  return Object.keys(info).length ? info : undefined;
}

function normalizeFavoriteRoll(raw: unknown): FavoriteRoll | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const formula = trimmedText(record.formula, 300);
  if (!formula || !validateFormula(formula).ok) return null;
  const label = trimmedText(record.label, 160) || "Roll";
  const shortLabel = trimmedText(record.shortLabel, 80) || label;
  const rollKind = ROLL_KINDS.includes(record.rollKind as RollKind)
    ? (record.rollKind as RollKind)
    : undefined;
  const damage = normalizeFavoriteDamage(record.damage);
  return {
    shortLabel,
    label,
    formula,
    ...(record.upgradeSuccess === true ? { upgradeSuccess: true } : {}),
    ...(rollKind ? { rollKind } : {}),
    ...(damage ? { damage } : {}),
  };
}

export function normalizeFavoriteRolls(value: unknown): FavoriteRoll[] {
  if (!Array.isArray(value)) return [];
  const out: FavoriteRoll[] = [];
  for (const raw of value) {
    const roll = normalizeFavoriteRoll(raw);
    if (!roll) continue;
    out.push(roll);
    if (out.length >= MAX_ROLLS_PER_FAVORITE) break;
  }
  return out;
}

export function normalizeFavorites(value: unknown): CharacterFavorite[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: CharacterFavorite[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const id = trimmedText(record.id, 160);
    if (!id || seen.has(id)) continue;
    const kind = FAVORITE_KINDS.includes(record.kind as FavoriteKind)
      ? (record.kind as FavoriteKind)
      : "ability";
    const name = trimmedText(record.name, 120) || "Favorite";
    const detail = trimmedText(record.detail, 240);
    const rolls = normalizeFavoriteRolls(record.rolls);
    if (!rolls.length) continue;
    const spellGroup = trimmedText(record.spellGroup, 40);
    const castRank =
      typeof record.castRank === "number" && Number.isFinite(record.castRank)
        ? Math.max(1, Math.min(10, Math.round(record.castRank)))
        : undefined;
    const strikeId = trimmedText(record.strikeId, 160);
    const actionCost = trimmedText(record.actionCost, 40);
    seen.add(id);
    out.push({
      id,
      kind,
      name,
      detail,
      rolls,
      ...(spellGroup ? { spellGroup } : {}),
      ...(castRank !== undefined ? { castRank } : {}),
      ...(record.amped === true ? { amped: true } : {}),
      ...(strikeId ? { strikeId } : {}),
      ...(actionCost ? { actionCost } : {}),
    });
    if (out.length >= FAVORITE_LIMIT) break;
  }
  return out;
}

/** Read favorites safely even from legacy character rows saved before favorites existed. */
export function favoritesFromPlay(
  play: Pick<CharacterPlay, "favorites"> | Partial<CharacterPlay> | null | undefined
): CharacterFavorite[] {
  return normalizeFavorites(play?.favorites);
}

export function addFavorite(
  favorites: CharacterFavorite[],
  favorite: CharacterFavorite
): CharacterFavorite[] {
  if (favorites.some((entry) => entry.id === favorite.id)) return favorites;
  if (favorites.length >= FAVORITE_LIMIT) return favorites;
  return [...favorites, favorite];
}

export function removeFavorite(favorites: CharacterFavorite[], id: string): CharacterFavorite[] {
  return favorites.filter((entry) => entry.id !== id);
}

export function toggleFavorite(
  favorites: CharacterFavorite[],
  favorite: CharacterFavorite
): CharacterFavorite[] {
  return favorites.some((entry) => entry.id === favorite.id)
    ? removeFavorite(favorites, favorite.id)
    : addFavorite(favorites, favorite);
}

export function replaceFavorite(
  favorites: CharacterFavorite[],
  favorite: CharacterFavorite
): CharacterFavorite[] {
  return favorites.map((entry) => (entry.id === favorite.id ? favorite : entry));
}

function sameDamageInfo(left?: RollDamageInfo, right?: RollDamageInfo): boolean {
  if (!left || !right) return !left && !right;
  return (
    left.damageType === right.damageType &&
    left.material === right.material &&
    Boolean(left.critical) === Boolean(right.critical) &&
    Boolean(left.nonlethal) === Boolean(right.nonlethal) &&
    Boolean(left.area) === Boolean(right.area) &&
    Boolean(left.magical) === Boolean(right.magical) &&
    Boolean(left.precision) === Boolean(right.precision) &&
    Boolean(left.splash) === Boolean(right.splash)
  );
}

export function favoriteRollsEqual(left: FavoriteRoll[], right: FavoriteRoll[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (
      a.shortLabel !== b.shortLabel ||
      a.label !== b.label ||
      a.formula !== b.formula ||
      Boolean(a.upgradeSuccess) !== Boolean(b.upgradeSuccess) ||
      a.rollKind !== b.rollKind ||
      !sameDamageInfo(a.damage, b.damage)
    ) {
      return false;
    }
  }
  return true;
}

export function favoritesEqual(left: CharacterFavorite, right: CharacterFavorite): boolean {
  return (
    left.id === right.id &&
    left.kind === right.kind &&
    left.name === right.name &&
    left.detail === right.detail &&
    left.spellGroup === right.spellGroup &&
    left.castRank === right.castRank &&
    Boolean(left.amped) === Boolean(right.amped) &&
    left.strikeId === right.strikeId &&
    left.actionCost === right.actionCost &&
    favoriteRollsEqual(left.rolls, right.rolls)
  );
}

/** Convert a favorite roll into the socket metadata shape used by the table. */
export function favoriteRollMeta(roll: FavoriteRoll): DiceRollMeta | undefined {
  if (!roll.rollKind && !roll.damage) return undefined;
  return {
    ...(roll.rollKind ? { rollKind: roll.rollKind } : {}),
    ...(roll.damage ? { damage: roll.damage } : {}),
  };
}

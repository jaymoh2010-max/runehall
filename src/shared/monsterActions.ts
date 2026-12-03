import { applyAttackPenalty, signed } from "./dice";
import type {
  Monster,
  MonsterAbility,
  MonsterAttack,
  MonsterSpellDamage,
  MonsterSpellcastingEntry,
  SaveKey,
} from "./types";
import { SAVE_LABELS } from "./types";

const DAMAGE_TYPES =
  "acid|cold|electricity|fire|force|mental|poison|sonic|vitality|void|bleed|bludgeoning|piercing|slashing|spirit";
const DAMAGE_PATTERN = new RegExp(
  `\\b((?:\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?)|(?:\\d+))\\s+((?:persistent\\s+)?(?:${DAMAGE_TYPES}))\\b`,
  "gi"
);
const SAVE_PATTERN = /DC\s+(\d+)\s+(basic\s+)?(Fortitude|Reflex|Will)(?:\s+save)?/i;

export function monsterAttackFormula(bonus: number, penalty = 0): string {
  return `1d20${signed(bonus - Math.max(0, penalty))}`;
}

export function monsterAttackPenaltyFormula(attack: MonsterAttack, penalty: number): string {
  return applyAttackPenalty(monsterAttackFormula(attack.bonus), penalty);
}

/** Split a statblock damage string such as "1d6+1 piercing plus 1d6 fire". */
export function parseMonsterDamage(damage: string): MonsterSpellDamage[] {
  return String(damage ?? "")
    .split(/\s+plus\s+/i)
    .flatMap((part) => {
      const match = part.trim().match(/^((?:\d+d\d+(?:\s*[+-]\s*\d+)?)|(?:\d+))\s+(.+)$/i);
      if (!match) return [];
      const formula = match[1].replace(/\s+/g, "");
      const type = match[2].trim();
      return formula && type ? [{ formula, type }] : [];
    });
}

/** Conservative damage extraction for prose abilities and unenriched spells. */
export function parseDamageFromText(html: string): MonsterSpellDamage[] {
  const text = String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
  const seen = new Set<string>();
  const parts: MonsterSpellDamage[] = [];
  for (const match of text.matchAll(DAMAGE_PATTERN)) {
    const formula = match[1].replace(/\s+/g, "");
    const type = match[2].toLowerCase();
    const key = `${formula}|${type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push({ formula, type });
  }
  return parts;
}

export function monsterSpellDamage(spell: MonsterAbility): MonsterSpellDamage[] {
  return spell.damage?.length ? spell.damage : parseDamageFromText(spell.description);
}

export function parseSaveDc(
  html: string
): { dc: number; save: SaveKey | null; basic: boolean } | null {
  const text = String(html ?? "").replace(/<[^>]+>/g, " ");
  const match = text.match(SAVE_PATTERN);
  if (!match) return null;
  const dc = Number(match[1]);
  if (!Number.isFinite(dc) || dc <= 0) return null;
  const save = match[3].toLowerCase() as SaveKey;
  return { dc, save: save in SAVE_LABELS ? save : null, basic: Boolean(match[2]) };
}

export function monsterSaveFormula(monster: Monster, save: SaveKey, penalty = 0): string {
  return `1d20${signed(monster[save] - Math.max(0, penalty))}`;
}

export function monsterPerceptionFormula(monster: Monster, penalty = 0): string {
  return `1d20${signed(monster.perception - Math.max(0, penalty))}`;
}

export function spellcastingEntryFor(
  monster: Monster,
  spell: MonsterAbility
): MonsterSpellcastingEntry | null {
  if (!monster.spellcasting?.length) return null;
  if (spell.spellcastingId) {
    return monster.spellcasting.find((entry) => entry.id === spell.spellcastingId) ?? null;
  }
  return monster.spellcasting[0] ?? null;
}

/**
 * The published spell attack modifier. Some compendium entries store only a
 * spell DC and leave attack as a 0 placeholder; use the source convention
 * attack = DC - 8 rather than exposing a rollable +0.
 */
export function spellAttackBonus(entry: MonsterSpellcastingEntry | null): number | null {
  if (!entry) return null;
  if (typeof entry.attack === "number" && entry.attack !== 0) return entry.attack;
  if (typeof entry.dc === "number" && entry.dc > 0) return entry.dc - 8;
  return null;
}

export function spellAttackFormula(
  entry: MonsterSpellcastingEntry | null,
  spell: MonsterAbility
): string | null {
  const bonus = spellAttackBonus(entry);
  if (bonus === null) return null;
  return `1d20${signed(bonus)}`;
}

export function spellSaveLabel(
  entry: MonsterSpellcastingEntry | null,
  spell: MonsterAbility
): string | null {
  if (!entry?.dc || !spell.save) return null;
  const save = spell.save.toLowerCase();
  return `DC ${entry.dc} ${spell.basicSave ? "basic " : ""}${save[0].toUpperCase()}${save.slice(1)}`;
}

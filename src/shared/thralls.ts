import type { CharacterContext, CharacterDraft, DerivedCharacter, ThrallTokenData } from "./types";
import { selectedClassGrants } from "./classGrants";

export const CREATE_THRALL_SPELL_ID = "spell:1JaRoJvlf8EPvnnD";
export const THRALL_BASE_SPEED = 15;
export const THRALL_DURATION_MS = 60_000;
export const THRALL_PHYSICAL_DAMAGE_TYPES = ["bludgeoning", "piercing", "slashing"];
export const THRALL_SPIRIT_DAMAGE_TYPES = ["spirit", "void"];

const MOBILE_THRALLS_FEAT_ID = "feat:SrDN6mzZZ3XVx9FU";
const HALLOWED_DEAD_FEAT_ID = "feat:CSyjg8ao4jKpUibR";
const UNHOLY_DEAD_FEAT_ID = "feat:RILJjpTU4WKK6wVk";
const GRIM_FASCINATION_TAG = "necromancer-grim-fascination";
const FATAL_METHOD_TAG = "necromancer-fatal-method";

export type ThrallGrimFascination = "blood" | "bone" | "flesh" | "spirit" | null;
export type ThrallFatalMethod = "puppeteer" | "reaper" | null;
export type ThrallProfile = Omit<
  ThrallTokenData,
  "createdAt" | "expiresAt" | "size" | "sourceSpellId"
>;

/** Strike damage dice scale at 5th, 9th, 13th, and 17th level. */
export function thrallDamageDice(level: number): number {
  const safe = Math.max(1, Math.min(20, Math.round(Number(level) || 1)));
  return Math.min(5, 1 + Math.floor((safe - 1) / 4));
}

function hasFeat(context: CharacterContext, id: string): boolean {
  return Boolean(context.feats?.[id]);
}

function selectedChoiceName(
  draft: CharacterDraft,
  context: CharacterContext,
  tag: string
): string | null {
  for (const feature of context.classData?.features ?? []) {
    for (const group of feature.choiceGroups ?? []) {
      if (group.tag !== tag) continue;
      const picked = draft.classChoices?.[group.key]?.[0];
      if (!picked) return null;
      return group.options?.find((option) => option.id === picked)?.name.toLowerCase() ?? null;
    }
  }
  return null;
}

export function canCastCreateThrall(draft: CharacterDraft, context: CharacterContext): boolean {
  if (context.classData?.name.toLowerCase() !== "necromancer") return false;
  if (context.spells?.[CREATE_THRALL_SPELL_ID]) return true;
  return selectedClassGrants(draft, context.classData, context.deity).spells.some(
    (spell) => spell.id === CREATE_THRALL_SPELL_ID
  );
}

/**
 * Derive the temporary profile for a thrall created by a Necromancer. Returns
 * null when the character cannot cast Create Thrall.
 */
export function thrallProfileForCharacter(input: {
  draft: CharacterDraft;
  context: CharacterContext;
  derived: DerivedCharacter;
  characterId: string;
  characterName: string;
  userId: string;
}): ThrallProfile | null {
  const { draft, context, derived, characterId, characterName, userId } = input;
  if (!canCastCreateThrall(draft, context)) return null;
  const spellAttack = derived.spellAttack ?? derived.focusSpellAttack;
  if (typeof spellAttack !== "number" || !Number.isFinite(spellAttack)) return null;

  const rawFascination = selectedChoiceName(draft, context, GRIM_FASCINATION_TAG);
  const grimFascination: ThrallGrimFascination =
    rawFascination === "blood" ||
    rawFascination === "bone" ||
    rawFascination === "flesh" ||
    rawFascination === "spirit"
      ? rawFascination
      : null;
  const rawMethod = selectedChoiceName(draft, context, FATAL_METHOD_TAG);
  const fatalMethod: ThrallFatalMethod =
    rawMethod === "puppeteer" || rawMethod === "reaper" ? rawMethod : null;
  const puppeteer = fatalMethod === "puppeteer";
  const level = Math.max(1, Math.min(20, Math.round(draft.level)));
  const damageDice = thrallDamageDice(level);
  const holy = hasFeat(context, HALLOWED_DEAD_FEAT_ID);
  const unholy = !holy && hasFeat(context, UNHOLY_DEAD_FEAT_ID);
  const bonusSpiritDamage = holy || unholy ? (level >= 10 ? 2 : 1) : 0;
  const movementModes: ThrallProfile["movementModes"] = hasFeat(context, MOBILE_THRALLS_FEAT_ID)
    ? level >= 8
      ? ["climb", "swim", "fly"]
      : ["climb", "swim"]
    : [];
  const damageTypes = [
    ...THRALL_PHYSICAL_DAMAGE_TYPES,
    ...(grimFascination === "spirit" ? THRALL_SPIRIT_DAMAGE_TYPES : []),
  ];

  return {
    ownerCharacterId: characterId,
    ownerName: characterName,
    ownerUserId: userId,
    level,
    spellAttack: Math.round(spellAttack),
    damageDice,
    damageFormula: `${damageDice}d6`,
    damageTypes,
    bonusSpiritDamage,
    holyTrait: holy ? "holy" : unholy ? "unholy" : null,
    speed: THRALL_BASE_SPEED + (grimFascination === "bone" ? 5 : 0),
    movementModes,
    grimFascination,
    fatalMethod,
    puppeteer,
    maxPerCast: puppeteer ? 3 : 2,
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

/** Validate persisted/imported thrall metadata before exposing it to clients. */
export function normalizeThrallTokenData(raw: unknown): ThrallTokenData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const ownerCharacterId =
    typeof record.ownerCharacterId === "string" ? record.ownerCharacterId.slice(0, 120) : "";
  if (!ownerCharacterId) return null;
  const ownerName = typeof record.ownerName === "string" ? record.ownerName.slice(0, 120) : "";
  const ownerUserId =
    typeof record.ownerUserId === "string" ? record.ownerUserId.slice(0, 120) : "";
  const level = clampInt(record.level, 1, 20, 1);
  const damageDice = clampInt(record.damageDice, 1, 5, thrallDamageDice(level));
  const rawTypes = Array.isArray(record.damageTypes)
    ? record.damageTypes.filter((entry): entry is string => typeof entry === "string")
    : [];
  const allowedTypes = [...THRALL_PHYSICAL_DAMAGE_TYPES, ...THRALL_SPIRIT_DAMAGE_TYPES];
  const damageTypes = [
    ...new Set(
      rawTypes.map((entry) => entry.toLowerCase()).filter((entry) => allowedTypes.includes(entry))
    ),
  ];
  if (!damageTypes.length) damageTypes.push(...THRALL_PHYSICAL_DAMAGE_TYPES);
  const grimFascination =
    record.grimFascination === "blood" ||
    record.grimFascination === "bone" ||
    record.grimFascination === "flesh" ||
    record.grimFascination === "spirit"
      ? record.grimFascination
      : null;
  const fatalMethod =
    record.fatalMethod === "puppeteer" || record.fatalMethod === "reaper"
      ? record.fatalMethod
      : null;
  const holyTrait =
    record.holyTrait === "holy" || record.holyTrait === "unholy" ? record.holyTrait : null;
  const movementModes = Array.isArray(record.movementModes)
    ? [...new Set(record.movementModes)].filter(
        (entry): entry is "climb" | "swim" | "fly" =>
          entry === "climb" || entry === "swim" || entry === "fly"
      )
    : [];
  const createdAt = clampInt(record.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now());
  const expiresAt = clampInt(
    record.expiresAt,
    0,
    Number.MAX_SAFE_INTEGER,
    createdAt + THRALL_DURATION_MS
  );
  return {
    ownerCharacterId,
    ownerName,
    ownerUserId,
    level,
    spellAttack: clampInt(record.spellAttack, -100, 100, 0),
    damageDice,
    damageFormula: `${damageDice}d6`,
    damageTypes,
    bonusSpiritDamage: clampInt(record.bonusSpiritDamage, 0, 2, 0),
    holyTrait,
    speed: clampInt(record.speed, 0, 240, THRALL_BASE_SPEED),
    movementModes,
    grimFascination,
    fatalMethod,
    puppeteer: record.puppeteer === true,
    maxPerCast: clampInt(record.maxPerCast, 1, 3, fatalMethod === "puppeteer" ? 3 : 2),
    size: record.size === "small" ? "small" : "medium",
    createdAt,
    expiresAt,
    sourceSpellId:
      typeof record.sourceSpellId === "string" && record.sourceSpellId
        ? record.sourceSpellId.slice(0, 120)
        : CREATE_THRALL_SPELL_ID,
  };
}

/**
 * Monster damage defenses. PF2e statblocks store immunities as strings and
 * weaknesses/resistances as `{ type, value, exceptions? }` rows.
 */
export const DAMAGE_TYPE_GROUPS: ReadonlyArray<{ label: string; types: string[] }> = [
  {
    label: "Physical",
    types: ["bludgeoning", "piercing", "slashing"],
  },
  {
    label: "Energy",
    types: ["acid", "cold", "electricity", "fire", "sonic", "vitality", "void"],
  },
  {
    label: "Other",
    types: ["force", "mental", "poison", "bleed", "spirit"],
  },
];

export const DAMAGE_TYPES = DAMAGE_TYPE_GROUPS.flatMap((group) => group.types);

/** Common weapon/attack materials used for resistance exceptions and immunities. */
export const DAMAGE_MATERIALS = [
  "adamantine",
  "cold-iron",
  "dawnsilver",
  "duskwood",
  "ghost-touch",
  "mithral",
  "orichalcum",
  "silver",
  "sovereign-steel",
] as const;

/** Untyped damage ignores typed resistance and weakness. */
export const DEFAULT_DAMAGE_TYPE = "untyped";

export interface DamageDefenseEntry {
  type: string;
  value: number;
  exceptions: string[];
  doubleVs: string[];
}

export interface DamageDefenseInput {
  amount: number;
  damageType?: string | null;
  nonlethal?: boolean;
  /** Damage came from an area effect (area-damage weaknesses/immunities). */
  area?: boolean;
  /** Damage is splash damage. */
  splash?: boolean;
  /** Damage includes precision damage (sneak attack, precise strike). */
  precision?: boolean;
  /** Damage came from a critical hit. */
  critical?: boolean;
  /** Weapon/attack material such as adamantine, silver, cold-iron. */
  material?: string | null;
  /** Whether the damage source is magical; used for doubleVs non-magical. */
  magical?: boolean;
  /** Creature traits used to derive construct/mindless/object/swarm immunities. */
  traits?: string[];
  immunities?: unknown[];
  weaknesses?: unknown[];
  resistances?: unknown[];
}

export interface DamageDefenseResult {
  amount: number;
  notes: string[];
}

function normalizeType(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function parseDefense(raw: unknown): DamageDefenseEntry | null {
  if (typeof raw === "string") {
    const type = normalizeType(raw);
    return type ? { type, value: 0, exceptions: [], doubleVs: [] } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const type = normalizeType(record.type);
  if (!type) return null;
  return {
    type,
    value: Math.max(0, Math.round(Number(record.value) || 0)),
    exceptions: Array.isArray(record.exceptions)
      ? record.exceptions.map(normalizeType).filter(Boolean)
      : [],
    doubleVs: Array.isArray(record.doubleVs)
      ? record.doubleVs.map(normalizeType).filter(Boolean)
      : [],
  };
}

const PHYSICAL_DAMAGE = new Set(["bludgeoning", "piercing", "slashing"]);

const CONSTRUCT_IMMUNITIES = [
  "bleed",
  "death-effects",
  "disease",
  "doomed",
  "drained",
  "fatigued",
  "healing",
  "mental",
  "nonlethal-attacks",
  "paralyzed",
  "poison",
  "sickened",
  "spirit",
  "unconscious",
  "vitality",
  "void",
];

function traitImmunities(traits: string[] | undefined): string[] {
  const set = new Set((traits ?? []).map(normalizeType));
  const out: string[] = [];
  if (set.has("construct") || set.has("object")) out.push(...CONSTRUCT_IMMUNITIES);
  if (set.has("mindless")) out.push("mental");
  if (set.has("swarm")) out.push("precision");
  return out;
}

function matches(
  entry: DamageDefenseEntry,
  input: DamageDefenseInput,
  damageType: string
): boolean {
  if (entry.type === "all" || entry.type === "all damage" || entry.type === "all-damage")
    return true;
  if (entry.type === "physical") return PHYSICAL_DAMAGE.has(damageType);
  if (entry.type === "nonlethal" || entry.type === "nonlethal-attacks")
    return Boolean(input.nonlethal);
  if (entry.type === "area-damage" || entry.type === "area") return Boolean(input.area);
  if (entry.type === "splash-damage" || entry.type === "splash") return Boolean(input.splash);
  if (entry.type === "precision" || entry.type === "precision-damage")
    return Boolean(input.precision);
  if (entry.type === "critical-hits" || entry.type === "critical-hit")
    return Boolean(input.critical);
  return entry.type === damageType;
}

export function applyDamageDefenses(input: DamageDefenseInput): DamageDefenseResult {
  const amount = Math.max(0, Math.round(Number(input.amount) || 0));
  const damageType = normalizeType(input.damageType);
  const nonlethal = Boolean(input.nonlethal);
  const material = normalizeType(input.material);
  const notes: string[] = [];
  if (!amount) return { amount, notes };

  const derivedImmunities = traitImmunities(input.traits);
  const parseAll = (rows: unknown[]) =>
    rows.map(parseDefense).filter((entry): entry is DamageDefenseEntry => Boolean(entry));
  const knownImmunities = new Set(parseAll(input.immunities ?? []).map((entry) => entry.type));
  const immunities = [
    ...parseAll(input.immunities ?? []),
    ...derivedImmunities
      .filter((type) => !knownImmunities.has(type))
      .map((type): DamageDefenseEntry => ({ type, value: 0, exceptions: [], doubleVs: [] })),
  ];
  const weaknesses = parseAll(input.weaknesses ?? []);
  const resistances = parseAll(input.resistances ?? []);
  const applicable = (entry: DamageDefenseEntry) =>
    matches(entry, input, damageType) &&
    !(damageType && entry.exceptions.includes(damageType)) &&
    !(material && entry.exceptions.includes(material)) &&
    !(nonlethal && entry.exceptions.includes("nonlethal"));
  const applies = applicable;

  const immunity = immunities.find(applies);
  if (immunity) {
    notes.push(`Immune to ${immunity.type}`);
    return { amount: 0, notes };
  }

  const resistance = resistances.filter(applies).sort((a, b) => b.value - a.value)[0];
  const weakness = weaknesses.filter(applies).sort((a, b) => b.value - a.value)[0];
  const resistanceValue = resistance
    ? resistance.doubleVs.includes("non-magical") && input.magical === false
      ? resistance.value * 2
      : resistance.value
    : 0;

  // Player Core: apply weakness first, then resistance, then clamp at zero.
  let adjusted = amount;
  if (weakness && weakness.value > 0) {
    adjusted += weakness.value;
    notes.push(`Weakness ${weakness.value} to ${weakness.type}`);
  }
  if (resistance && resistanceValue > 0) {
    adjusted = Math.max(0, adjusted - resistanceValue);
    notes.push(`Resistance ${resistanceValue} to ${resistance.type}`);
  }
  return { amount: adjusted, notes };
}

export function damageTypeLabel(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Untyped";
}

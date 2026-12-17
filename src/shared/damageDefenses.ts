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

/** One damage component of a single effect (for example slashing + fire). */
export interface DamageDefensePart {
  amount: number;
  damageType?: string | null;
  material?: string | null;
  magical?: boolean;
  precision?: boolean;
  splash?: boolean;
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

interface PreparedDamagePart {
  amount: number;
  input: DamageDefenseInput;
  damageType: string;
}

function isCriticalImmunity(entry: DamageDefenseEntry): boolean {
  return entry.type === "critical-hits" || entry.type === "critical-hit";
}

function immunityApplies(entry: DamageDefenseEntry, input: DamageDefenseInput): boolean {
  const damageType = normalizeType(input.damageType);
  const material = normalizeType(input.material);
  return (
    matches(entry, input, damageType) &&
    !(damageType && entry.exceptions.includes(damageType)) &&
    !(material && entry.exceptions.includes(material)) &&
    !(input.nonlethal && entry.exceptions.includes("nonlethal"))
  );
}

/**
 * Apply defenses once to a whole effect. A broad resistance (such as resistance
 * 5 to all damage, or to physical damage) applies once across every qualifying
 * component, not once per component.
 */
export function applyDamageDefensesToParts(
  base: DamageDefenseInput,
  rawParts: DamageDefensePart[]
): DamageDefenseResult {
  const notes = new Set<string>();
  const parseAll = (rows: unknown[]) =>
    rows.map(parseDefense).filter((entry): entry is DamageDefenseEntry => Boolean(entry));
  const knownImmunities = new Set(parseAll(base.immunities ?? []).map((entry) => entry.type));
  const immunities = [
    ...parseAll(base.immunities ?? []),
    ...traitImmunities(base.traits)
      .filter((type) => !knownImmunities.has(type))
      .map((type): DamageDefenseEntry => ({ type, value: 0, exceptions: [], doubleVs: [] })),
  ];
  const weaknesses = parseAll(base.weaknesses ?? []);
  const resistances = parseAll(base.resistances ?? []);

  const parts: PreparedDamagePart[] = [];
  for (const raw of rawParts) {
    let amount = Math.max(0, Math.round(Number(raw.amount) || 0));
    if (!amount) continue;
    const input: DamageDefenseInput = { ...base, ...raw };
    const damageType = normalizeType(raw.damageType);
    if (base.critical) {
      const criticalImmunity = immunities.find(
        (entry) => isCriticalImmunity(entry) && immunityApplies(entry, input)
      );
      if (criticalImmunity) {
        // Player Core: immunity to critical hits prevents the doubling, not
        // the Strike's ordinary damage. Additional critical riders cannot be
        // separated by this defense helper, so halve the doubled total.
        amount = Math.floor(amount / 2);
        notes.add("Critical hit immunity ignores critical doubling");
      }
    }
    const immunity = immunities.find(
      (entry) => !isCriticalImmunity(entry) && immunityApplies(entry, input)
    );
    if (immunity) {
      notes.add(`Immune to ${immunity.type}`);
      continue;
    }
    if (amount > 0) parts.push({ amount, input, damageType });
  }
  if (!parts.length) return { amount: 0, notes: [...notes] };

  // Player Core: apply weakness first, then resistance, then clamp at zero.
  // A component takes only its highest applicable weakness. A shared broad
  // weakness applies once across every component that selected it.
  const weaknessByEntry = new Map<number, number>();
  const weaknessForPart = parts.map((part) => {
    let bestIndex = -1;
    let bestValue = 0;
    weaknesses.forEach((entry, index) => {
      if (entry.value > bestValue && immunityApplies(entry, part.input)) {
        bestIndex = index;
        bestValue = entry.value;
      }
    });
    if (bestIndex >= 0) {
      weaknessByEntry.set(bestIndex, (weaknessByEntry.get(bestIndex) ?? 0) + part.amount);
    }
    return bestIndex;
  });
  let total = parts.reduce((sum, part) => sum + part.amount, 0);
  for (const [index, qualifying] of weaknessByEntry) {
    const entry = weaknesses[index];
    if (!entry || !qualifying) continue;
    total += entry.value;
    notes.add(`Weakness ${entry.value} to ${entry.type}`);
  }

  // Each component takes its highest effective resistance. Deduplicate by
  // resistance entry so a broad resistance reduces the combined effect once.
  const resistanceGroups = new Map<string, { value: number; entry: DamageDefenseEntry }>();
  const qualifyingAmount = new Map<string, number>();
  const partResistanceKeys = parts.map((part) => {
    let bestIndex = -1;
    let bestValue = 0;
    resistances.forEach((entry, entryIndex) => {
      if (entry.value <= 0 || !immunityApplies(entry, part.input)) return;
      const effective =
        entry.doubleVs.includes("non-magical") && part.input.magical === false
          ? entry.value * 2
          : entry.value;
      if (effective > bestValue) {
        bestIndex = entryIndex;
        bestValue = effective;
      }
    });
    if (bestIndex < 0) return null;
    const entry = resistances[bestIndex];
    const key = `${bestIndex}:${bestValue}`;
    resistanceGroups.set(key, { value: bestValue, entry });
    qualifyingAmount.set(key, (qualifyingAmount.get(key) ?? 0) + part.amount);
    return key;
  });
  // A weakness bonus is added once per weakness entry. If any qualifying
  // component is also reduced by resistance, include that bonus in the
  // resistance cap so a large resistance can still absorb it.
  const assignedWeakness = new Set<number>();
  parts.forEach((part, index) => {
    const weaknessIndex = weaknessForPart[index] ?? -1;
    if (weaknessIndex < 0 || assignedWeakness.has(weaknessIndex)) return;
    const key = partResistanceKeys[index];
    if (!key) return;
    const bonus = weaknesses[weaknessIndex]?.value ?? 0;
    if (!bonus) return;
    assignedWeakness.add(weaknessIndex);
    qualifyingAmount.set(key, (qualifyingAmount.get(key) ?? 0) + bonus);
  });
  let reduction = 0;
  for (const [key, group] of resistanceGroups) {
    const applied = Math.min(group.value, qualifyingAmount.get(key) ?? 0);
    if (!applied) continue;
    reduction += applied;
    notes.add(`Resistance ${group.value} to ${group.entry.type}`);
  }
  return { amount: Math.max(0, total - reduction), notes: [...notes] };
}

export function applyDamageDefenses(input: DamageDefenseInput): DamageDefenseResult {
  return applyDamageDefensesToParts(input, [input]);
}

export function damageTypeLabel(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Untyped";
}

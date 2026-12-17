import {
  isPreparedCasterClass,
  knownCantripIds,
  knownSpellRanks,
  ordinarySpellSlotsFor,
  preparedCantripIds,
  preparedEntries,
  preparedUsedKey,
} from "../shared/rules";
import { innateUsesMax, innateUsesRemaining } from "../shared/innate";
import type {
  AbilityKey,
  CharacterContext,
  CharacterDraft,
  DerivedCharacter,
  Spell,
  SpellTradition,
} from "../shared/types";

function spellSystem(spell: Spell, location: Record<string, unknown>) {
  const defense = spell.defense;
  return {
    level: { value: Math.max(1, spell.rank) },
    description: { value: spell.description },
    traits: { value: spell.traits, traditions: spell.traditions, rarity: spell.rarity },
    time: { value: spell.actions || spell.actionType },
    range: { value: spell.range },
    target: { value: spell.targets },
    duration: { value: spell.duration, sustained: /\bsustained\b/i.test(spell.duration) },
    cost: { value: spell.cost },
    requirements: spell.requirements,
    defense:
      defense?.save && ["fortitude", "reflex", "will"].includes(defense.save)
        ? { passive: null, save: { statistic: defense.save, basic: defense.basic } }
        : spell.traits.includes("attack")
          ? { passive: { statistic: "ac" }, save: null }
          : null,
    damage: Object.fromEntries(
      (spell.damage ?? [])
        .filter((row) => !row.rankScaled)
        .map((row, index) => [
          `damage${index + 1}`,
          {
            formula: row.formula,
            type: row.healing ? "untyped" : row.type,
            category: row.persistent ? "persistent" : row.splash ? "splash" : null,
            kinds: [row.healing ? "healing" : "damage"],
            materials: [],
          },
        ])
    ),
    ritual: spell.ritual
      ? {
          primary: { check: spell.ritualData?.primaryCheck ?? "" },
          secondary: {
            checks: spell.ritualData?.secondaryChecks ?? "",
            casters: spell.ritualData?.secondaryCasters ?? 0,
          },
        }
      : null,
    location,
  };
}

interface PreparedCopy {
  id: string;
  rank: number;
  expended: boolean;
}

interface CastingEntry {
  name: string;
  mode: "prepared" | "spontaneous" | "focus" | "innate";
  ids: string[];
  tradition?: SpellTradition | null;
  ability?: AbilityKey;
  attack?: number | null;
  dc?: number | null;
  maxSlots?: number[];
  usedSlots?: Record<string, number>;
  prepared?: PreparedCopy[];
  primary?: boolean;
  flexible?: boolean;
}

export function foundrySpellItems(
  draft: CharacterDraft,
  context: CharacterContext,
  derived: DerivedCharacter
): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [];
  let documentIndex = 0;
  const nextId = () => (++documentIndex).toString(36).padStart(16, "0");
  const state = draft.spells;
  const tradition = derived.casterTradition ?? state.tradition;
  const ability = draft.keyAbility ?? context.classData?.keyAbility[0] ?? "cha";
  const addSpell = (spell: Spell, location: Record<string, unknown>) => {
    const id = nextId();
    items.push({
      _id: id,
      type: "spell",
      name: spell.name,
      system: spellSystem(spell, location),
      flags: { runehall: { sourceId: spell.id } },
    });
    return id;
  };

  const addEntry = (entry: CastingEntry) => {
    const spells = [...new Set(entry.ids)]
      .flatMap((id) => {
        const spell = context.spells[id];
        return spell && !spell.ritual ? [spell] : [];
      })
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    if (!spells.length && !entry.maxSlots?.some(Boolean)) return;
    const entryId = nextId();
    const itemIds = new Map<string, string>();
    for (const spell of spells) {
      const ranks =
        entry.primary && entry.mode === "spontaneous"
          ? knownSpellRanks(draft, spell)
          : [spell.rank];
      for (const rank of ranks) {
        const location: Record<string, unknown> = { value: entryId };
        if (entry.mode === "spontaneous") {
          if (rank > 0) location.heightenedLevel = rank;
          if (entry.primary && state.signature.includes(spell.id) && rank === ranks[0]) {
            location.signature = true;
          }
        }
        if (entry.mode === "innate") {
          const max = innateUsesMax(spell, state.innateMax[spell.id]);
          if (max !== null) location.uses = { max, value: innateUsesRemaining(draft, spell) };
        }
        itemIds.set(spell.id, addSpell(spell, location));
      }
    }
    const preparedByRank = new Map<number, { id: string; expended: boolean }[]>();
    for (const row of entry.prepared ?? []) {
      const id = itemIds.get(row.id);
      if (!id) continue;
      const rows = preparedByRank.get(row.rank) ?? [];
      rows.push({ id, expended: row.expended });
      preparedByRank.set(row.rank, rows);
    }
    const slots = Object.fromEntries(
      Array.from({ length: 11 }, (_, rank) => {
        const prepared = preparedByRank.get(rank) ?? [];
        const max = Math.max(prepared.length, entry.maxSlots?.[rank] ?? 0);
        const used =
          entry.usedSlots?.[String(rank)] ?? prepared.filter((slot) => slot.expended).length;
        return [`slot${rank}`, { max, value: Math.max(0, max - used), prepared }];
      })
    );
    items.push({
      _id: entryId,
      type: "spellcastingEntry",
      name: entry.name,
      system: {
        ability: { value: entry.ability ?? ability },
        tradition: { value: entry.tradition ?? tradition ?? spells[0]?.traditions[0] ?? "arcane" },
        prepared: { value: entry.mode, flexible: entry.flexible ?? false, validItems: null },
        proficiency: { slug: "", value: Math.max(1, derived.prof.spellcasting) },
        spelldc: {
          value: entry.attack ?? derived.spellAttack ?? 0,
          dc: entry.dc ?? derived.spellDc ?? 0,
        },
        showSlotlessLevels: { value: true },
        autoHeightenLevel: { value: null },
        slots,
      },
    });
  };

  const prepared = isPreparedCasterClass(context.classData?.name);
  const cantrips = knownCantripIds(draft, context);
  const ordinary: PreparedCopy[] = preparedCantripIds(draft, context).map((id) => ({
    id,
    rank: 0,
    expended: false,
  }));
  const font: PreparedCopy[] = [];
  const usedCopies = new Map<string, number>();
  for (const row of preparedEntries(draft, context)) {
    const key = row.font ? row.id : preparedUsedKey(row.rank, row.id);
    const count = usedCopies.get(key) ?? 0;
    const used = row.font ? state.fontUsed[key] : state.preparedUsed[key];
    (row.font ? font : ordinary).push({
      id: row.id,
      rank: row.rank,
      expended: count < (used ?? 0),
    });
    usedCopies.set(key, count + 1);
  }
  const grants = derived.grantedSpells;
  const focusGrants = grants.filter(
    (grant) => grant.kind === "focus" || grant.kind === "focusCantrip"
  );
  const focusIds = new Set([...state.focus, ...focusGrants.map((grant) => grant.id)]);
  addEntry({
    name: context.classData?.name ?? "Spellcasting",
    mode: prepared ? "prepared" : "spontaneous",
    primary: true,
    ids: [
      ...cantrips,
      ...state.known,
      ...state.spellbook,
      ...state.learned,
      ...ordinary.map((row) => row.id),
      ...grants.map((grant) => grant.id),
    ].filter((id) => !focusIds.has(id)),
    maxSlots: [
      cantrips.length,
      ...(ordinarySpellSlotsFor(draft.level, derived.casterProgression, context.classData?.name) ??
        []),
    ],
    usedSlots: prepared ? undefined : state.slotsUsed,
    prepared: prepared ? ordinary : undefined,
  });
  if (derived.divineFontRank && derived.divineFontSlots) {
    const maxSlots: number[] = [];
    maxSlots[derived.divineFontRank] = derived.divineFontSlots;
    addEntry({
      name: "Divine Font",
      mode: "prepared",
      ids: font.map((row) => row.id),
      maxSlots,
      prepared: font,
    });
  }
  if (derived.studiousSlots) {
    const { rank, count } = derived.studiousSlots;
    const maxSlots: number[] = [];
    maxSlots[rank] = count;
    addEntry({
      name: "Studious Spells",
      mode: "prepared",
      ids: state.studiousPrepared,
      maxSlots,
      prepared: state.studiousPrepared.map((id) => ({
        id,
        rank,
        expended: (state.studiousUsed[id] ?? 0) > 0,
      })),
    });
  }
  const apparition = derived.animistApparitions;
  if (apparition) {
    addEntry({
      name: "Apparition Spells",
      mode: "spontaneous",
      ids: apparition.repertoire.map(({ spell }) => spell.id),
      maxSlots: [0, ...apparition.slots],
      usedSlots: state.apparitionUsed,
    });
  }
  const archetype = derived.multiclassCaster;
  addEntry({
    name: archetype ? `${archetype.className} Archetype` : "Spellcasting Archetype",
    mode: archetype?.casting ?? "spontaneous",
    flexible: archetype?.casting === "prepared",
    ids: [...state.multiclassCantrips, ...state.multiclassSpells],
    maxSlots: [state.multiclassCantrips.length, ...(archetype?.spellSlots ?? [])],
    usedSlots: state.multiclassSlotsUsed,
    tradition: archetype?.tradition ?? state.multiclassTradition,
    ability: archetype?.ability,
    attack: archetype?.spellAttack,
    dc: archetype?.spellDc,
    prepared:
      archetype?.casting === "prepared"
        ? state.multiclassCantrips.map((id) => ({ id, rank: 0, expended: false }))
        : undefined,
  });
  addEntry({
    name: "Focus Spells",
    mode: "focus",
    ids: [...focusIds],
    attack: derived.focusSpellAttack,
    dc: derived.focusSpellDc,
  });
  addEntry({
    name: "Innate Spells",
    mode: "innate",
    ids: state.innate,
    ability: "cha",
    attack: derived.innateSpellAttack,
    dc: derived.innateSpellDc,
  });
  for (const id of new Set(state.rituals)) {
    const spell = context.spells[id];
    if (spell?.ritual) addSpell(spell, { value: null });
  }
  return items;
}

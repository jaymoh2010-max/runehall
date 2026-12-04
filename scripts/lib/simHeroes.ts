/**
 * Deterministic level-1 hero factory for campaign simulations.
 *
 * The normal character simulation script builds random characters across the
 * whole compendium. This smaller helper exists so campaign-level simulations
 * can create representative, valid party members through the real API without
 * depending on random rolls or on a pathbuilder export for every class.
 *
 * The hero is built against the same `contextForDraft` the server uses so
 * background grants, heritage grants, class grants, feat grants, apparition
 * spells, and custom-item rules are exercised exactly like a real character.
 */
import fs from "node:fs";
import path from "node:path";
import {
  animistApparitionLimit,
  cantripLimitFor,
  cantripPreparedLimitFor,
  casterInfo,
  casterTraditionFor,
  classKeyOptions,
  computeCharacter,
  divineFontInfo,
  emptyCharacterDraft,
  featClassAccess,
  featPrerequisiteStatus,
  featSlotsFor,
  flexibleBoosts,
  grantedTrainedSkills,
  isPreparedCasterClass,
  ordinarySpellSlotsFor,
  requiredExtraSkills,
  spellRepertoireLimits,
  startingWealthCp,
} from "../../src/shared/rules";
import {
  featChoice,
  featChoiceOptions,
  featGrant,
  featGrantChoiceKey,
} from "../../src/shared/effects";
import {
  featAllowedByHeritageGrant,
  heritageChosenFeatId,
  heritageFeatGrant,
  heritageSkillChoice,
} from "../../src/shared/heritage";
import { activeGrantChoiceGroups, deitySupportsClass } from "../../src/shared/classGrantChoices";
import { selectedClassGrants } from "../../src/shared/classGrants";
import { applyBackgroundGrantOverrides } from "../../src/shared/backgroundGrants";
import { ANIMIST_APPARITIONS } from "../../src/shared/apparitions";
import { cpToCurrency } from "../../src/shared/inventory";
import { ancestryFeatTraitAllowed, focusSpellPool, isDedicationFeat } from "./simFilters";
import { SKILLS } from "../../src/shared/types";
import { contextForDraft } from "../../src/server/compendium";
import type {
  AbilityKey,
  Ancestry,
  Background,
  CharacterContext,
  CharacterDraft,
  ClassData,
  Deity,
  Equipment,
  Feat,
  Heritage,
  RunesmithRune,
  Spell,
} from "../../src/shared/types";

export { contextForDraft };

const compendiumDir = path.resolve(import.meta.dirname, "..", "..", "data", "compendium");
const read = <T>(file: string): T[] =>
  JSON.parse(fs.readFileSync(path.join(compendiumDir, file), "utf8")) as T[];

const ancestries = read<Ancestry>("ancestries.json");
const heritages = read<Heritage>("heritages.json");
const backgrounds = read<Background>("backgrounds.json");
const classes = read<ClassData>("classes.json");
const feats = read<Feat>("feats.json");
const spells = read<Spell>("spells.json");
const equipment = read<Equipment>("equipment.json");
const deities = read<Deity>("deities.json");
const runes = read<RunesmithRune>("runes.json");

const remasterFeats = feats.filter((feat) => feat.remaster);
const remasterSpells = spells.filter((spell) => spell.remaster);

function byName<T extends { name: string }>(items: T[], name: string): T | null {
  const wanted = name.trim().toLowerCase();
  return items.find((entry) => entry.name.trim().toLowerCase() === wanted) ?? null;
}

function itemCostCp(item: Equipment): number {
  const price = item.price;
  if (!price) return 0;
  if (Number.isFinite(price.cpTotal)) return Math.max(0, Math.round(price.cpTotal));
  return Math.max(0, Math.round((price.gp || 0) * 100 + (price.sp || 0) * 10 + (price.cp || 0)));
}

function isDedication(feat: Feat): boolean {
  return isDedicationFeat(feat);
}

function eligibleFocusSpells(
  pool: Spell[],
  draft: CharacterDraft,
  classData: ClassData,
  context: CharacterContext
): Spell[] {
  return focusSpellPool(pool, draft, classData, context);
}

function fillFeatSelection(
  draft: CharacterDraft,
  context: CharacterContext,
  feat: Feat,
  slotKey: string,
  usedNames: Set<string>,
  depth = 0
): void {
  const choice = featChoice(feat.id);
  if (choice) {
    if (choice.kind === "text") {
      const text =
        (choice.placeholder ?? "").replace(/^e\.g\.\s*/i, "").trim() || "Adventuring Lore";
      draft.featChoices[feat.id] = [text];
    } else if (!draft.featChoices[feat.id]?.length) {
      const options = featChoiceOptions(choice, draft, context);
      if (options.length) draft.featChoices[feat.id] = [options[0].id];
    }
  }

  const grant = featGrant(feat.id);
  if (!grant || depth >= 3) return;
  const derived = computeCharacter(draft, context);
  const candidate = remasterFeats.find((entry) => {
    if (entry.id === feat.id) return false;
    if (entry.category !== grant.category || entry.level > grant.level) return false;
    if (usedNames.has(entry.name.toLowerCase())) return false;
    if (entry.category === "ancestry") {
      const ancestry = context.ancestry;
      if (!ancestry || !ancestryFeatTraitAllowed(entry, ancestry, context.heritage)) return false;
    }
    if (entry.category === "class" && !featClassAccess(entry, context).allowed) return false;
    return featPrerequisiteStatus(entry, draft, context, derived).status !== "unmet";
  });
  if (!candidate) return;
  draft.featChoices[featGrantChoiceKey(feat.id, slotKey)] = [candidate.id];
  usedNames.add(candidate.name.toLowerCase());
  const nextContext = contextForDraft(draft);
  fillFeatSelection(draft, nextContext, candidate, `${slotKey}>grant`, usedNames, depth + 1);
}

function chooseFeats(
  draft: CharacterDraft,
  context: CharacterContext,
  ancestry: Ancestry,
  heritage: Heritage | null
): void {
  const usedNames = new Set<string>();
  for (const selected of [
    ...Object.values(draft.feats.ancestry),
    ...Object.values(draft.feats.class),
    ...Object.values(draft.feats.skill),
    ...Object.values(draft.feats.general),
    ...draft.feats.extras,
  ]) {
    const feat = feats.find((entry) => entry.id === selected);
    if (feat) usedNames.add(feat.name.toLowerCase());
  }
  const backgroundFeat = draft.backgroundFeat
    ? feats.find((feat) => feat.id === draft.backgroundFeat)
    : null;
  if (backgroundFeat) fillFeatSelection(draft, context, backgroundFeat, "background", usedNames);

  for (const slot of featSlotsFor(context.classData, draft.level)) {
    if (slot.freeArchetype) continue;
    const bucket = draft.feats[slot.category];
    if (bucket[String(slot.level)]) continue;
    const slotContext = contextForDraft(draft);
    const derived = computeCharacter(draft, slotContext);
    const expected = slot.category === "class" ? ["class", "archetype"] : [slot.category];
    const selection = remasterFeats.find((feat) => {
      if (!expected.includes(feat.category) || feat.level > slot.level) return false;
      if (usedNames.has(feat.name.toLowerCase())) return false;
      if (feat.category === "ancestry" && !ancestryFeatTraitAllowed(feat, ancestry, heritage)) {
        return false;
      }
      if (feat.category === "class" && !featClassAccess(feat, slotContext).allowed) return false;
      if (isDedication(feat)) return false;
      return featPrerequisiteStatus(feat, draft, slotContext, derived).status !== "unmet";
    });
    if (!selection) continue;
    bucket[String(slot.level)] = selection.id;
    usedNames.add(selection.name.toLowerCase());
    const nextContext = contextForDraft(draft);
    fillFeatSelection(draft, nextContext, selection, `${slot.category}:${slot.level}`, usedNames);
  }
}

function chooseGrantChoices(
  draft: CharacterDraft,
  classData: ClassData,
  deity: Deity | null | undefined
): void {
  const featIds = selectedClassGrants(draft, classData, deity).feats.map((feat) => feat.id);
  for (const group of activeGrantChoiceGroups(draft, classData, deity, featIds)) {
    if (!group.options.length) continue;
    draft.grantChoices[group.key] = group.options.slice(0, group.count).map((option) => option.id);
  }
}

function fillSpells(
  draft: CharacterDraft,
  classData: ClassData,
  deity: Deity | null | undefined,
  context: CharacterContext
): void {
  const caster = casterInfo(classData);
  if (caster.progression === "none") return;

  const tradition =
    caster.tradition ??
    casterTraditionFor(draft, classData) ??
    caster.traditionOptions?.[0] ??
    null;
  draft.spells.tradition = tradition;
  const pool = remasterSpells.filter((spell) => !tradition || spell.traditions.includes(tradition));
  const classGrants = selectedClassGrants(draft, classData, deity);
  const grantedIds = new Set(classGrants.spells.map((spell) => spell.id));
  const grantedByRank = new Map<number, number>();
  const repertoire = spellRepertoireLimits(classData, draft.level);
  if (repertoire?.subtractGranted) {
    for (const spell of classGrants.spells) {
      if (spell.kind === "focus" || spell.rank <= 0) continue;
      grantedByRank.set(spell.rank, (grantedByRank.get(spell.rank) ?? 0) + 1);
    }
  }

  const focusPool = eligibleFocusSpells(pool, draft, classData, context);
  if (caster.progression === "focus") {
    const focus = focusPool[0];
    if (focus) {
      draft.spells.focus.push(focus.id);
      context.spells[focus.id] = focus;
    }
    return;
  }

  const cantripLimit = cantripLimitFor(classData) ?? repertoire?.cantrips ?? 5;
  const cantrips = pool
    .filter((spell) => spell.rank === 0 && !grantedIds.has(spell.id))
    .slice(0, cantripLimit);
  for (const spell of cantrips) {
    draft.spells.cantrips.push(spell.id);
    context.spells[spell.id] = spell;
  }
  if (isPreparedCasterClass(classData.name)) {
    const preparedLimit = cantripPreparedLimitFor(classData) ?? draft.spells.cantrips.length;
    draft.spells.preparedCantrips = draft.spells.cantrips.slice(0, preparedLimit);
  }

  const ordinary = ordinarySpellSlotsFor(draft.level, caster.progression, classData.name) ?? [];
  const maxRank = spellRepertoireLimits(classData, draft.level)?.ranks.length ?? ordinary.length;
  for (let rank = 1; rank <= maxRank; rank += 1) {
    const slotCount = ordinary[rank - 1] ?? 0;
    const repertoireLimit = repertoire?.ranks[rank - 1];
    const limit =
      repertoireLimit !== undefined
        ? Math.max(0, repertoireLimit - (grantedByRank.get(rank) ?? 0))
        : Math.max(1, slotCount);
    if (!limit) continue;
    const exact = pool.filter(
      (spell) => spell.rank === rank && !grantedIds.has(spell.id) && !spell.traits.includes("focus")
    );
    const lower = pool.filter(
      (spell) =>
        spell.rank > 0 &&
        spell.rank < rank &&
        !grantedIds.has(spell.id) &&
        !spell.traits.includes("focus")
    );
    const rankPool = exact.length ? exact : lower;
    for (let index = 0; index < limit && index < rankPool.length; index += 1) {
      const spell = rankPool[index];
      if (draft.spells.known.includes(spell.id)) continue;
      draft.spells.known.push(spell.id);
      context.spells[spell.id] = spell;
    }
    if (isPreparedCasterClass(classData.name) && slotCount) {
      const curriculum = classGrants.spells
        .filter((spell) => spell.kind === "curriculum" && spell.rank > 0 && spell.rank <= rank)
        .map((spell) => context.spells[spell.id])
        .filter((spell): spell is Spell => Boolean(spell));
      const knownForRank = draft.spells.known
        .filter((id) => {
          const spell = remasterSpells.find((entry) => entry.id === id);
          return (
            spell &&
            spell.rank > 0 &&
            spell.rank <= rank &&
            !curriculum.some((entry) => entry.id === id)
          );
        })
        .map((id) => remasterSpells.find((entry) => entry.id === id))
        .filter((spell): spell is Spell => Boolean(spell));
      const preparedOrder = [...curriculum.slice(0, 1), ...knownForRank, ...curriculum.slice(1)];
      const preparedIds = preparedOrder.slice(0, slotCount).map((spell) => spell.id);
      if (preparedIds.length) {
        draft.spells.preparedByRank[String(rank)] = preparedIds;
        draft.spells.prepared.push(...preparedIds);
      }
    }
  }

  if (classData.name.toLowerCase() === "cleric") {
    const font = divineFontInfo(draft.level, classData.name);
    const fontNames = (deity?.font?.length ? deity.font : ["heal", "harm"]).map((name) =>
      name.toLowerCase()
    );
    const fontSpell =
      pool.find((spell) => fontNames.includes(spell.name.toLowerCase())) ??
      pool.find((spell) => spell.name === "Heal") ??
      pool.find((spell) => spell.name === "Harm");
    if (font && fontSpell) {
      const lower = fontSpell.name.trim().toLowerCase();
      if (lower === "heal" || lower === "harm") draft.spells.fontChoice = lower;
      if (!draft.spells.known.includes(fontSpell.id)) {
        draft.spells.known.push(fontSpell.id);
        context.spells[fontSpell.id] = fontSpell;
      }
      const key = String(font.rank);
      for (let index = 0; index < font.slots; index += 1) {
        draft.spells.prepared.push(fontSpell.id);
        (draft.spells.preparedByRank[key] ??= []).push(fontSpell.id);
      }
    }
  }

  if (classData.name.toLowerCase() === "animist") {
    const attuned = ANIMIST_APPARITIONS.slice(0, animistApparitionLimit(draft.level)).map(
      (entry) => entry.id
    );
    draft.spells.attunedApparitions = attuned;
    draft.spells.primaryApparition = attuned[0] ?? null;
  }

  // Focus spells are optional, but when the class has an eligible one it is
  // better coverage than leaving the focus pool empty.
  if (!draft.spells.focus.length && !classGrants.spells.some((spell) => spell.kind === "focus")) {
    const focus = focusPool[0];
    if (focus) {
      draft.spells.focus.push(focus.id);
      context.spells[focus.id] = focus;
    }
  }
}

function chooseEquipment(draft: CharacterDraft, context: CharacterContext): void {
  const derived = computeCharacter(draft, context);
  const budget = draft.wealthBudgetCp ?? startingWealthCp(draft.level);
  let remaining = budget;
  const buy = (item: Equipment): boolean => {
    const cost = itemCostCp(item);
    if (cost > remaining) return false;
    remaining -= cost;
    draft.equipment.push({ itemId: item.id, quantity: 1, equipped: true });
    context.equipment[item.id] = item;
    return true;
  };

  const attacks = derived.prof.attacks;
  const weaponCategory =
    attacks.martial > 0
      ? "martial"
      : attacks.simple > 0
        ? "simple"
        : attacks.unarmed > 0
          ? "unarmed"
          : "simple";
  const weapon = equipment.find(
    (item) =>
      item.weapon?.category === weaponCategory &&
      item.level <= 1 &&
      item.weapon.damage.dice > 0 &&
      itemCostCp(item) <= remaining
  );
  if (weapon) buy(weapon);

  const armorCategory = derived.prof.defenses.heavy
    ? "heavy"
    : derived.prof.defenses.medium
      ? "medium"
      : derived.prof.defenses.light
        ? "light"
        : null;
  if (armorCategory) {
    const armor = equipment.find(
      (item) =>
        item.armor?.category === armorCategory && item.level <= 1 && itemCostCp(item) <= remaining
    );
    if (armor) buy(armor);
  }

  const shield = equipment.find(
    (item) => item.shield && item.level <= 1 && itemCostCp(item) <= remaining
  );
  if (shield) buy(shield);

  draft.currency = cpToCurrency(remaining);
}

export interface SimulatedHeroOptions {
  name: string;
  className: string;
  ancestryName?: string;
  heritageName?: string;
  backgroundName?: string;
  /** Preferred key ability; defaults to the class's first option. */
  keyAbility?: AbilityKey;
}

export function buildSimulatedHero(options: SimulatedHeroOptions): CharacterDraft {
  const ancestry = byName(ancestries, options.ancestryName ?? "Human") ?? ancestries[0];
  const heritage = options.heritageName
    ? (byName(heritages, options.heritageName) ?? null)
    : (heritages.find(
        (entry) =>
          entry.ancestry === ancestry.name || entry.ancestrySlug === ancestry.name.toLowerCase()
      ) ?? null);
  const background =
    applyBackgroundGrantOverrides(
      byName(backgrounds, options.backgroundName ?? "Warrior") ?? backgrounds[0]
    ) ?? backgrounds[0];
  const classData = byName(classes, options.className);
  if (!classData) throw new Error(`Unknown class in compendium: ${options.className}`);

  const draft = emptyCharacterDraft(options.name);
  draft.contentMode = "expanded";
  draft.includeLegacy = false;
  draft.level = 1;
  draft.ancestryId = ancestry.id;
  draft.ancestrySize = ancestry.sizeChoices?.[0] ?? null;
  draft.heritageId = heritage?.id ?? null;
  draft.backgroundId = background.id;
  draft.classId = classData.id;
  draft.skills.classSkills = (classData.skillChoices ?? []).flatMap((group) =>
    group.options.slice(0, group.count)
  );

  for (const group of background.skillChoices) {
    for (const skill of group.options.slice(0, group.count)) {
      if (!draft.skills.background.includes(skill)) draft.skills.background.push(skill);
    }
  }
  for (const group of background.loreChoices) {
    const options = group.options.length
      ? group.options
      : Array.from({ length: group.count }, (_, index) => `Simulation ${index + 1} Lore`);
    for (const lore of options.slice(0, group.count)) {
      if (!draft.skills.backgroundLore.includes(lore)) draft.skills.backgroundLore.push(lore);
    }
  }
  const backgroundFeat = background.featChoices[0]?.options[0];
  if (backgroundFeat) draft.backgroundFeat = backgroundFeat.id;

  if (heritage?.name === "Skilled Human") {
    const heritageSkill = heritageSkillChoice(heritage);
    draft.featChoices[heritage.id] = [
      heritageSkill?.options.find((skill) => !draft.skills.trained.includes(skill)) ??
        heritageSkill?.options[0] ??
        "stealth",
    ];
  } else if (heritage?.name === "Versatile Human") {
    const toughness = feats.find((feat) => feat.name === "Toughness");
    if (toughness) draft.featChoices[heritage.id] = [toughness.id];
  } else if (heritage?.name === "Ancient Elf") {
    const grant = heritageFeatGrant(heritage);
    const dedication = grant
      ? feats.find(
          (feat) =>
            featAllowedByHeritageGrant(feat, grant, classData.name) &&
            !feat.traits.some((trait) => trait.toLowerCase() === classData.name.toLowerCase())
        )
      : null;
    if (dedication) draft.featChoices[heritage.id] = [dedication.id];
  }

  // Subclass-style choices that exist at 1st level. The first option is
  // deterministic and keeps the simulation stable from run to run.
  for (const group of classData.choiceGroups) {
    if ((group.sourceFeature?.level ?? 0) > 1) continue;
    draft.classChoices[group.key] = group.options.slice(0, group.count).map((entry) => entry.id);
  }

  let context = contextForDraft(draft);
  const fixed = new Set<string>();
  for (const entry of ancestry.boosts) if (entry.fixed) for (const id of entry.from) fixed.add(id);
  for (const entry of background.boosts)
    if (entry.fixed) for (const id of entry.from) fixed.add(id);

  const ancestryPicks: string[] = [];
  for (const group of flexibleBoosts(ancestry)) {
    const choice =
      group.from.find((id) => !ancestryPicks.includes(id) && !fixed.has(id)) ?? group.from[0];
    ancestryPicks.push(choice);
  }
  draft.boosts.ancestry = ancestryPicks as CharacterDraft["boosts"]["ancestry"];

  const backgroundPicks: string[] = [];
  for (const group of background.boosts.filter((entry) => !entry.fixed)) {
    const choice = group.from.find((id) => !backgroundPicks.includes(id)) ?? group.from[0];
    backgroundPicks.push(choice);
  }
  draft.boosts.background = backgroundPicks as CharacterDraft["boosts"]["background"];

  const keyOptions = classKeyOptions(draft, classData);
  draft.keyAbility =
    options.keyAbility && keyOptions.includes(options.keyAbility)
      ? options.keyAbility
      : (keyOptions[0] ?? null);

  const freePreferences: Record<string, AbilityKey[]> = {
    fighter: ["str", "dex", "con", "wis"],
    wizard: ["int", "dex", "con", "wis"],
    cleric: ["wis", "con", "str", "cha"],
    rogue: ["dex", "con", "wis", "cha"],
    ranger: ["dex", "str", "con", "wis"],
    bard: ["cha", "dex", "con", "wis"],
  };
  const preferred =
    freePreferences[classData.name.toLowerCase()] ?? (["str", "dex", "con", "wis"] as AbilityKey[]);
  const free: AbilityKey[] = [];
  for (const ability of preferred)
    if (!free.includes(ability) && free.length < 4) free.push(ability);
  for (const ability of ["str", "dex", "con", "int", "wis", "cha"] as AbilityKey[]) {
    if (free.length >= 4) break;
    if (!free.includes(ability)) free.push(ability);
  }
  draft.boosts.free = free as CharacterDraft["boosts"]["free"];

  const needsDeity =
    classData.name.toLowerCase() === "cleric" ||
    classData.name.toLowerCase() === "champion" ||
    classData.features.some((feature) => feature.name.toLowerCase().startsWith("deity ("));
  if (needsDeity) {
    const legal = deities.filter((entry) => deitySupportsClass(entry, classData));
    const deity =
      legal.find((entry) => entry.skill?.length || entry.weapons?.length) ??
      legal[0] ??
      deities[0] ??
      null;
    draft.deityId = deity?.id ?? null;
    const skills = deity?.skill ?? [];
    draft.deitySkill = skills.length > 1 ? skills[0] : null;
  }

  context = contextForDraft(draft);
  chooseGrantChoices(draft, classData, context.deity);
  chooseFeats(draft, contextForDraft(draft), ancestry, heritage);
  context = contextForDraft(draft);
  chooseGrantChoices(draft, classData, context.deity);
  context = contextForDraft(draft);

  // Fill any feat choices opened by heritage or granted feats.
  const backgroundFeatData = draft.backgroundFeat
    ? feats.find((feat) => feat.id === draft.backgroundFeat)
    : null;
  if (backgroundFeatData) {
    fillFeatSelection(
      draft,
      context,
      backgroundFeatData,
      "background",
      new Set([backgroundFeatData.name.toLowerCase()])
    );
  }
  const heritageFeatId = heritageChosenFeatId(draft, heritage);
  const heritageFeat = heritageFeatId
    ? (feats.find((feat) => feat.id === heritageFeatId) ?? null)
    : null;
  if (heritageFeat) {
    fillFeatSelection(
      draft,
      context,
      heritageFeat,
      `heritage:${heritage?.id ?? "none"}`,
      new Set([heritageFeat.name.toLowerCase()])
    );
  }

  context = contextForDraft(draft);
  const granted = grantedTrainedSkills(draft, context);
  const additional = requiredExtraSkills(draft, context);
  const candidates = SKILLS.map((skill) => skill.id).filter((id) => !granted.has(id));
  draft.skills.trained = candidates.slice(0, additional);

  draft.wealthBudgetCp = startingWealthCp(draft.level);
  fillSpells(draft, classData, context.deity, context);
  if (classData.name.toLowerCase() === "runesmith") {
    draft.runesmith.repertoire = runes
      .filter((rune) => rune.level <= draft.level)
      .slice(0, 4)
      .map((rune) => rune.id);
  }
  context = contextForDraft(draft);
  chooseEquipment(draft, context);
  return draft;
}

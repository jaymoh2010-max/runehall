import {
  computeCharacter,
  emptyCharacterDraft,
  baseAbilityScores,
  casterInfo,
  divineFontInfo,
  flattenPreparedByRank,
  flexibleBoosts,
  isPreparedCasterClass,
  isSpellbookClass,
  ordinarySpellSlotsFor,
  preparedEntries,
  skillRankCap,
} from "../shared/rules";
import { newId } from "./util";
import { featGrant, featGrantChoiceKey } from "../shared/effects";
import { featAllowedByHeritageGrant, heritageFeatGrant } from "../shared/heritage";
import {
  ABILITIES,
  SKILLS,
  type AbilityKey,
  type CharacterCompanion,
  type CharacterContext,
  type CharacterDraft,
  type ContentMode,
  type PathbuilderImportReport,
  type Spell,
  type SpellTradition,
} from "../shared/types";
import {
  ancestries,
  backgrounds,
  classes,
  deities,
  equipment,
  feats,
  heritages,
  spells,
  contextForDraft,
} from "./compendium";

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {};
}

function arr<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nameKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function nameMap<T extends { id: string; name: string }>(items: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    const key = nameKey(item.name);
    if (!map.has(key)) map.set(key, item);
  }
  return map;
}

function lookup<T>(map: Map<string, T>, raw: unknown): T | null {
  const name = text(raw);
  if (!name) return null;
  return map.get(nameKey(name)) ?? map.get(nameKey(name.replace(/\s*\([^)]*\)\s*$/, ""))) ?? null;
}

function lookupEquipment<T extends { id: string; name: string }>(
  map: Map<string, T>,
  raw: unknown
): T | null {
  return (
    lookup(map, raw) ??
    lookup(map, `${text(raw)} Armor`) ??
    lookup(map, `${text(raw)} Weapon`) ??
    null
  );
}

const ABILITY_NAMES: Record<string, AbilityKey> = {
  str: "str",
  strength: "str",
  dex: "dex",
  dexterity: "dex",
  con: "con",
  constitution: "con",
  int: "int",
  intelligence: "int",
  wis: "wis",
  wisdom: "wis",
  cha: "cha",
  charisma: "cha",
};

function abilityKey(value: unknown): AbilityKey | null {
  return ABILITY_NAMES[text(value).toLowerCase()] ?? null;
}

function abilityList(value: unknown): AbilityKey[] {
  return arr(value)
    .map(abilityKey)
    .filter((key): key is AbilityKey => Boolean(key));
}

function assignFlexPicks(
  picks: AbilityKey[],
  groups: { from: AbilityKey[] }[]
): (AbilityKey | null)[] {
  const remaining = [...picks];
  return groups.map((group) => {
    const index = remaining.findIndex((ability) => group.from.includes(ability));
    if (index < 0) return null;
    return remaining.splice(index, 1)[0];
  });
}

function tradition(value: unknown): SpellTradition | null {
  const raw = text(value).toLowerCase();
  return raw === "arcane" || raw === "divine" || raw === "occult" || raw === "primal" ? raw : null;
}

export type PathbuilderReport = PathbuilderImportReport;

export interface PathbuilderImportOptions {
  contentMode?: ContentMode;
  includeLegacy?: boolean;
}

export interface PathbuilderImportResult {
  draft: CharacterDraft;
  report: PathbuilderReport;
}

/**
 * Convert a Pathbuilder 2e export's `build` object into a Runehall draft.
 * Mapping is best-effort: names are matched against the local compendium, and
 * anything that cannot be resolved is reported instead of guessed silently.
 */
export function importPathbuilder(
  build: Obj,
  options: PathbuilderImportOptions = {}
): PathbuilderImportResult {
  const matched: Record<string, number> = {};
  const unmatched: string[] = [];
  const warnings: string[] = [];
  const match = (kind: string) => {
    matched[kind] = (matched[kind] ?? 0) + 1;
  };

  const draft = emptyCharacterDraft(text(build.name, 120) || "Imported Hero");
  draft.contentMode = options.contentMode ?? "expanded";
  draft.includeLegacy = Boolean(options.includeLegacy);
  draft.level = Math.max(1, Math.min(20, Math.round(num(build.level, 1))));

  const ancestry = lookup(nameMap(ancestries), build.ancestry);
  if (ancestry) {
    draft.ancestryId = ancestry.id;
    match("ancestry");
  } else if (text(build.ancestry)) {
    unmatched.push(`Ancestry: ${text(build.ancestry)}`);
  }

  const heritage = lookup(nameMap(heritages), build.heritage);
  if (heritage) {
    draft.heritageId = heritage.id;
    match("heritage");
  } else if (text(build.heritage)) {
    unmatched.push(`Heritage: ${text(build.heritage)}`);
  }

  const background = lookup(nameMap(backgrounds), build.background);
  if (background) {
    draft.backgroundId = background.id;
    match("background");
    const backgroundProficiencies = obj(build.proficiencies);
    const backgroundSkillPicks = background.skillChoices.flatMap((group) =>
      group.options
        .filter((option) => num(backgroundProficiencies[option], 0) > 0)
        .slice(0, group.count)
    );
    if (backgroundSkillPicks.length) {
      draft.skills.background = backgroundSkillPicks;
      match("background skill");
    }
    const backgroundLoreNames = arr<unknown[]>(build.lores)
      .map((entry) => text(Array.isArray(entry) ? entry[0] : entry, 80))
      .filter(Boolean);
    for (const group of background.loreChoices) {
      const candidates = group.options.length ? group.options : backgroundLoreNames;
      const picks = candidates
        .filter((name) => backgroundLoreNames.some((lore) => nameKey(lore) === nameKey(name)))
        .slice(0, group.count);
      if (picks.length) {
        draft.skills.backgroundLore = [...new Set([...draft.skills.backgroundLore, ...picks])];
        match("background lore");
      }
    }
    const backgroundFeatNames = arr<unknown[]>(build.feats)
      .map((entry) => (Array.isArray(entry) ? text(entry[0], 120) : ""))
      .filter(Boolean);
    for (const group of background.featChoices) {
      const picked = group.options.find((option) =>
        backgroundFeatNames.some((name) => nameKey(name) === nameKey(option.name))
      );
      if (picked) {
        draft.backgroundFeat = picked.id;
        match("background feat");
        break;
      }
    }
  } else if (text(build.background)) {
    unmatched.push(`Background: ${text(build.background)}`);
  }

  const classData = lookup(nameMap(classes), build.class);
  if (classData) {
    draft.classId = classData.id;
    match("class");
  } else if (text(build.class)) {
    unmatched.push(`Class: ${text(build.class)}`);
  }
  const dualClass = text(build.dualClass);
  if (dualClass) {
    warnings.push(
      `Dual-class (${dualClass}) is not supported; only ${classData?.name ?? "the primary class"} was imported.`
    );
  }
  if (classData?.choiceGroups.length) {
    const specialNames = new Set(
      arr<string>(build.specials)
        .map((value) => nameKey(text(value, 120)))
        .filter(Boolean)
    );
    const featNames = new Set(
      arr<unknown[]>(build.feats)
        .map((entry) => (Array.isArray(entry) ? nameKey(text(entry[0], 120)) : ""))
        .filter(Boolean)
    );
    const missing: string[] = [];
    for (const group of classData.choiceGroups) {
      const names =
        group.tag === "champion-cause" ? specialNames : new Set([...specialNames, ...featNames]);
      let matches = group.options.filter((option) => names.has(nameKey(option.name)));
      if (!matches.length) {
        matches = group.options.filter((option) => {
          const key = nameKey(option.name);
          return [...names].some((chosen) => chosen.includes(key) || key.includes(chosen));
        });
      }
      if (matches.length >= group.count) {
        draft.classChoices[group.key] = matches.slice(0, group.count).map((option) => option.id);
        match("class choice");
      } else {
        missing.push(group.prompt);
      }
    }
    if (missing.length) {
      warnings.push(
        `Pathbuilder did not identify these class choices: ${missing.join("; ")}. Review the Class and Feats steps.`
      );
    }
  }

  const deity = lookup(nameMap(deities), build.deity);
  if (deity) {
    draft.deityId = deity.id;
    match("deity");
  } else if (text(build.deity) && text(build.deity).toLowerCase() !== "not set") {
    unmatched.push(`Deity: ${text(build.deity)}`);
  }

  const abilities = obj(build.abilities);
  const breakdown = obj(abilities.breakdown);
  const classBoost = abilityList(breakdown.classBoosts)[0] ?? null;
  draft.keyAbility =
    classBoost && classData?.keyAbility.includes(classBoost)
      ? classBoost
      : (classData?.keyAbility[0] ?? null);

  if (ancestry) {
    draft.boosts.ancestry = assignFlexPicks(
      abilityList(breakdown.ancestryFree),
      flexibleBoosts(ancestry)
    );
  }
  if (background) {
    const groups = background.boosts.filter((entry) => !entry.fixed);
    const fixed = new Set(
      background.boosts.filter((entry) => entry.fixed).flatMap((entry) => entry.from)
    );
    draft.boosts.background = assignFlexPicks(
      abilityList(breakdown.backgroundBoosts).filter((ability) => !fixed.has(ability)),
      groups
    );
  }

  const levelBoosts = obj(breakdown.mapLevelledBoosts);
  const levelOne = abilityList(levelBoosts["1"]);
  draft.boosts.free = [
    levelOne[0] ?? null,
    levelOne[1] ?? null,
    levelOne[2] ?? null,
    levelOne[3] ?? null,
  ];
  for (const milestone of [5, 10, 15, 20]) {
    draft.boosts.levels[String(milestone)] = abilityList(levelBoosts[String(milestone)]);
  }
  const extraBoostLevels = Object.keys(levelBoosts).filter(
    (level) => !["1", "5", "10", "15", "20"].includes(level)
  );
  if (extraBoostLevels.length) {
    warnings.push(
      `Pathbuilder applied extra ability boosts at level(s) ${extraBoostLevels.join(", ")}; review the final scores.`
    );
  }

  draft.details.gender = text(build.gender, 80);
  draft.details.age = text(build.age, 40);
  draft.details.languages = arr<string>(build.languages)
    .map((language) => text(language, 40))
    .filter(Boolean);

  const money = obj(build.money);
  draft.currency.gp =
    Math.max(0, Math.round(num(money.gp))) + Math.max(0, Math.round(num(money.pp))) * 10;
  draft.currency.sp = Math.max(0, Math.round(num(money.sp)));
  draft.currency.cp = Math.max(0, Math.round(num(money.cp)));
  // Imported wealth is play history, not a fresh level-1 starting budget.
  draft.wealthBudgetCp = null;

  const featMap = nameMap(feats);
  let lastParent: { id: string; slotKey?: string } | null = null;
  for (const entry of arr<unknown[]>(build.feats)) {
    if (!Array.isArray(entry)) continue;
    const name = text(entry[0], 160);
    const category = text(entry[2], 40);
    if (!name || category === "Heritage") continue;
    const choiceType = text(entry[5], 40);
    const feat = lookup(featMap, name);
    if (!feat) {
      unmatched.push(`Feat: ${name}`);
      continue;
    }
    if (feat.id === draft.backgroundFeat) {
      match("background feat");
      lastParent = feat;
      continue;
    }
    const level = Math.max(1, Math.min(20, Math.round(num(entry[3], feat.level || 1))));
    const heritageGrant = heritageFeatGrant(heritage);
    const grantCategory =
      heritageGrant?.category === "general"
        ? "General Feat"
        : heritageGrant?.category === "class"
          ? "Class Feat"
          : heritageGrant?.category === "ancestry"
            ? "Ancestry Feat"
            : heritageGrant?.category === "skill"
              ? "Skill Feat"
              : null;
    const grantedByHeritage =
      heritage &&
      heritageGrant &&
      category === grantCategory &&
      featAllowedByHeritageGrant(feat, heritageGrant, classData?.name) &&
      level <= heritageGrant.level;
    if (grantedByHeritage && heritage) {
      draft.featChoices[heritage.id] = [feat.id];
      match("heritage feat");
      lastParent = feat;
      continue;
    }
    if (choiceType === "childChoice" && lastParent && featGrant(lastParent.id)) {
      const choiceKey = lastParent.slotKey
        ? featGrantChoiceKey(lastParent.id, lastParent.slotKey)
        : lastParent.id;
      draft.featChoices[choiceKey] = [feat.id];
      match("feat");
      continue;
    }
    if (category === "Other Feat" && entry[4] === "Runehall Free Archetype") {
      draft.feats.freeArchetype[String(level)] = feat.id;
      lastParent = { id: feat.id, slotKey: `freeArchetype:${level}` };
      match("feat");
      continue;
    }
    const slot =
      category === "Ancestry Feat"
        ? "ancestry"
        : category === "Class Feat"
          ? "class"
          : category === "Skill Feat"
            ? "skill"
            : category === "General Feat"
              ? "general"
              : null;
    if (!slot) {
      if (category === "Awarded Feat") {
        warnings.push(
          `Skipped awarded feat ${feat.name}; it is usually granted automatically by a class or background.`
        );
      } else {
        draft.feats.extras.push(feat.id);
        match("feat");
      }
      lastParent = feat;
      continue;
    }
    const bucket = draft.feats[slot];
    const key = String(level);
    if (bucket[key]) draft.feats.extras.push(feat.id);
    else bucket[key] = feat.id;
    match("feat");
    lastParent = feat;
  }

  for (const entry of arr<unknown[]>(build.lores)) {
    const name = text(Array.isArray(entry) ? entry[0] : entry, 80);
    if (!name) continue;
    draft.skills.lore.push(name);
    match("lore");
  }

  const proficiencies = obj(build.proficiencies);
  const skillRanks: Record<string, number> = {};
  for (const skill of SKILLS) {
    const value = num(proficiencies[skill.id], NaN);
    if (Number.isFinite(value)) {
      skillRanks[skill.id] = Math.max(0, Math.min(4, Math.round(value / 2)));
    }
  }
  draft.skills.trained = Object.entries(skillRanks)
    .filter(([, rank]) => rank >= 1)
    .map(([id]) => id);
  const increaseLevels = (classData?.skillIncreaseLevels ?? [])
    .filter((level) => level <= draft.level)
    .sort((a, b) => a - b);
  const pending = Object.entries(skillRanks)
    .filter(([, rank]) => rank > 1)
    .map(([id, rank]) => ({ id, current: 1, target: rank }));
  const levelsCap = classData?.skillIncreaseLevels ?? [];
  const earlyExpert = levelsCap.includes(2);
  const increases: Record<string, string> = {};
  // Assign increases chronologically and backtrack when an early slot cannot
  // legally advance the skill a greedy pass picked (for example a level-5 slot
  // cannot raise a skill from expert to master).
  const solve = (index: number): boolean => {
    if (pending.every((entry) => entry.current >= entry.target)) return true;
    if (index >= increaseLevels.length) return false;
    const level = increaseLevels[index];
    const cap = skillRankCap(level, earlyExpert);
    for (const entry of pending) {
      if (entry.current >= entry.target || entry.current + 1 > cap) continue;
      entry.current += 1;
      increases[String(level)] = entry.id;
      if (solve(index + 1)) return true;
      entry.current -= 1;
      delete increases[String(level)];
    }
    return false;
  };
  if (solve(0)) {
    draft.skills.increases = increases;
  } else {
    // Keep a partial best-effort reconstruction for the builder warning path.
    const fallback = Object.entries(skillRanks)
      .filter(([, rank]) => rank > 1)
      .map(([id, rank]) => ({ id, remaining: rank - 1 }));
    for (const level of increaseLevels) {
      const candidate = fallback.find((entry) => entry.remaining > 0);
      if (!candidate) break;
      increases[String(level)] = candidate.id;
      candidate.remaining -= 1;
    }
    draft.skills.increases = increases;
    warnings.push(
      "Some Pathbuilder skill ranks could not be reconstructed from the available skill increases; review the Skills step."
    );
  }

  const equipmentMap = nameMap(equipment);
  const findRune = (rawName: string) => {
    const direct = lookupEquipment(equipmentMap, rawName);
    if (direct) return direct;
    return lookupEquipment(
      equipmentMap,
      rawName.replace(/^Reinforcing\s*\(/i, "Reinforcing Rune (")
    );
  };
  const runeIdsFor = (names: string[]) => {
    const ids: string[] = [];
    for (const name of names) {
      if (!name) continue;
      const rune = findRune(name);
      if (rune) ids.push(rune.id);
      else unmatched.push(`Rune: ${name}`);
    }
    return [...new Set(ids)];
  };
  const strikingRune = (value: string) => {
    const raw = value.toLowerCase();
    if (!raw) return null;
    if (raw.includes("major")) return "Striking (Major)";
    if (raw.includes("greater")) return "Striking (Greater)";
    return "Striking";
  };
  const resilientRune = (value: string) => {
    const raw = value.toLowerCase();
    if (!raw) return null;
    if (raw.includes("major")) return "Resilient (Major)";
    if (raw.includes("greater")) return "Resilient (Greater)";
    return "Resilient";
  };
  const addEquipment = (
    rawName: unknown,
    quantity: unknown,
    equipped: boolean,
    invested: boolean,
    runeNames: string[] = []
  ) => {
    const name = text(rawName, 160);
    if (!name) return;
    const item = lookupEquipment(equipmentMap, name);
    if (!item) {
      unmatched.push(`Equipment: ${name}`);
      return;
    }
    const runes = runeIdsFor(runeNames);
    const existing = draft.equipment.find((entry) => entry.itemId === item.id);
    if (existing) {
      existing.quantity += Math.max(1, Math.round(num(quantity, 1)));
      existing.equipped = existing.equipped || equipped;
      existing.invested = existing.invested || invested;
      if (runes.length) existing.runes = [...new Set([...(existing.runes ?? []), ...runes])];
    } else {
      draft.equipment.push({
        itemId: item.id,
        quantity: Math.max(1, Math.round(num(quantity, 1))),
        equipped,
        invested,
        ...(runes.length ? { runes } : {}),
      });
    }
    match("equipment");
  };
  for (const entry of arr<unknown[]>(build.equipment)) {
    if (!Array.isArray(entry)) continue;
    const invested = entry.some((value) => text(value, 20).toLowerCase() === "invested");
    const equipped = entry.some((value) => text(value, 20).toLowerCase() === "equipped");
    addEquipment(entry[0], entry[1], equipped, invested);
  }
  for (const weapon of arr<Obj>(build.weapons)) {
    const runeNames: string[] = [];
    const potency = Math.max(0, Math.min(3, Math.round(num(weapon.pot))));
    if (potency) runeNames.push(`Weapon Potency (+${potency})`);
    const striking = strikingRune(text(weapon.str));
    if (striking) runeNames.push(striking);
    for (const rune of arr(weapon.runes)) runeNames.push(text(rune));
    addEquipment(
      weapon.name,
      weapon.qty,
      typeof weapon.equipped === "boolean" ? weapon.equipped : true,
      typeof weapon.invested === "boolean" ? weapon.invested : true,
      runeNames
    );
  }
  for (const armor of arr<Obj>(build.armor)) {
    const isShield = text(armor.prof).toLowerCase() === "shield";
    const runeNames: string[] = [];
    const potency = Math.max(0, Math.min(3, Math.round(num(armor.pot))));
    if (potency && !isShield) runeNames.push(`Armor Potency (+${potency})`);
    const resilient = resilientRune(text(armor.res));
    if (resilient) runeNames.push(resilient);
    for (const rune of arr(armor.runes)) runeNames.push(text(rune));
    addEquipment(
      armor.name,
      armor.qty,
      Boolean(armor.worn),
      typeof armor.invested === "boolean" ? armor.invested : true,
      runeNames
    );
  }

  const spellMap = nameMap(spells);
  const spellSets = {
    cantrips: new Set<string>(draft.spells.cantrips),
    known: new Set<string>(draft.spells.known),
    focus: new Set<string>(draft.spells.focus),
    multiclassCantrips: new Set<string>(draft.spells.multiclassCantrips),
    multiclassSpells: new Set<string>(draft.spells.multiclassSpells),
    innate: new Set<string>(draft.spells.innate),
  };
  const addSpell = (rawName: unknown, target: Set<string>) => {
    const name = text(rawName, 160);
    if (!name) return null;
    const spell = lookup(spellMap, name);
    if (!spell) {
      unmatched.push(`Spell: ${name}`);
      return null;
    }
    target.add(spell.id);
    match("spell");
    return spell.id;
  };
  const preparedByRank: Record<string, string[]> = {};
  const knownRanks: Record<string, number[]> = {};
  const signature = new Set<string>();
  const rituals = new Set<string>();
  let preparedCasters = 0;
  let multiplePreparedCasters = false;
  for (const caster of arr<Obj>(build.spellCasters)) {
    const casterTradition = tradition(caster.magicTradition);
    const isPrepared = text(caster.spellcastingType).toLowerCase() === "prepared";
    const casterName = text(caster.name);
    const isFontCaster = /font/i.test(casterName);
    const isPrimaryCaster =
      !classData || isFontCaster || casterName.toLowerCase() === classData.name.toLowerCase();
    if (isPrepared && casterTradition) {
      if (
        preparedCasters > 0 &&
        !isFontCaster &&
        casterName.toLowerCase() !== (classData?.name.toLowerCase() ?? "")
      ) {
        multiplePreparedCasters = true;
      }
      preparedCasters += 1;
    }
    if (!draft.spells.tradition && casterTradition) draft.spells.tradition = casterTradition;
    if (
      !isPrimaryCaster &&
      !/innate|ancestry|heritage/i.test(casterName) &&
      casterTradition &&
      !draft.spells.multiclassTradition
    ) {
      draft.spells.multiclassTradition = casterTradition;
    }

    const groups = arr<Obj>(caster.spells);
    for (const group of groups) {
      const rank = Math.max(0, Math.round(num(group.spellLevel, 0)));
      const isInnateCaster = /innate|ancestry|heritage/i.test(casterName);
      for (const name of arr(group.list)) {
        if (!casterTradition) {
          addSpell(name, spellSets.focus);
        } else if (rank === 0) {
          addSpell(
            name,
            isPrimaryCaster
              ? spellSets.cantrips
              : isInnateCaster
                ? spellSets.innate
                : spellSets.multiclassCantrips
          );
        } else {
          const id = addSpell(
            name,
            isPrimaryCaster
              ? spellSets.known
              : isInnateCaster
                ? spellSets.innate
                : spellSets.multiclassSpells
          );
          if (id && isPrimaryCaster && !isPrepared) {
            knownRanks[id] = [...new Set([...(knownRanks[id] ?? []), rank])].sort(
              (left, right) => left - right
            );
          }
        }
      }
    }
    if (!isPrepared && isPrimaryCaster) {
      for (const name of [
        ...arr<unknown>(caster.signature),
        ...arr<unknown>(caster.signatureSpells),
      ]) {
        const id = addSpell(name, spellSets.known);
        if (id) signature.add(id);
      }
    }
    if (!isPrepared || !casterTradition || !isPrimaryCaster) continue;

    const perDay = arr(caster.perDay).map((value) => Math.max(0, Math.round(num(value, 0))));
    const rawPrepared = arr<unknown>(caster.prepared);
    const preparedGroups: Obj[] = [];
    const rankForName = (name: string) => {
      const group = groups.find((entry) => arr(entry.list).some((item) => text(item) === name));
      return group ? Math.max(0, Math.round(num(group.spellLevel, 0))) : 0;
    };
    if (rawPrepared.length) {
      for (const entry of rawPrepared) {
        if (typeof entry === "string") {
          preparedGroups.push({ spellLevel: rankForName(entry), list: [entry] });
        } else if (Array.isArray(entry)) {
          for (const item of entry) {
            if (typeof item === "string") {
              preparedGroups.push({ spellLevel: rankForName(item), list: [item] });
            }
          }
        } else if (entry && typeof entry === "object") {
          const item = entry as Obj;
          const list = arr(item.list).length ? arr(item.list) : arr(item.spells);
          if (list.length) {
            preparedGroups.push({
              spellLevel: item.spellLevel ?? item.rank ?? 0,
              list,
            });
          } else if (typeof item.name === "string") {
            preparedGroups.push({
              spellLevel: item.rank ?? rankForName(item.name),
              list: [item.name],
            });
          }
        }
      }
    }
    const fallbackToList = preparedGroups.length === 0;
    const sourceGroups = fallbackToList ? groups : preparedGroups;
    for (const group of sourceGroups) {
      const rank = Math.max(0, Math.round(num(group.spellLevel, 0)));
      if (rank < 1) continue;
      const key = String(rank);
      // Divine font slots are additional to ordinary prepared slots, so their
      // per-day array must not cap what is already prepared in the shared rank.
      const limit = isFontCaster
        ? Number.POSITIVE_INFINITY
        : (perDay[rank] ?? Number.POSITIVE_INFINITY);
      for (const name of arr(group.list)) {
        const id = addSpell(name, spellSets.known);
        if (!id) continue;
        const spellName = text(name).trim().toLowerCase();
        if (
          isFontCaster &&
          !draft.spells.fontChoice &&
          (spellName === "heal" || spellName === "harm")
        ) {
          draft.spells.fontChoice = spellName;
        }
        const current = preparedByRank[key] ?? [];
        if (limit !== Number.POSITIVE_INFINITY && current.length >= limit) {
          warnings.push(
            `Pathbuilder lists more rank ${rank} prepared spells for ${casterName} than its per-day slots; extras were kept in the spellbook only.`
          );
          continue;
        }
        preparedByRank[key] = [...current, id];
      }
    }
    if (fallbackToList) {
      warnings.push(
        `Pathbuilder exported ${casterName} as a spell list at each spell level; prepared slots were filled from each rank's list up to its per-day count. Review the Spells step.`
      );
    }

    if (classData && casterName.toLowerCase() === classData.name.toLowerCase() && !isFontCaster) {
      const ordinarySlots = ordinarySpellSlotsFor(
        draft.level,
        casterInfo(classData).progression,
        classData.name
      );
      if (ordinarySlots) {
        const length = Math.max(ordinarySlots.length, perDay.length - 1);
        const differs = Array.from(
          { length },
          (_, index) => (ordinarySlots[index] ?? 0) !== (perDay[index + 1] ?? 0)
        ).some(Boolean);
        if (differs) {
          warnings.push(
            `Pathbuilder lists per-day slots ${JSON.stringify(perDay)} for ${casterName}, but Runehall derives ${JSON.stringify(ordinarySlots)} ordinary slots (index 0 is cantrips; divine font is separate); bonus or archetype slots may need review.`
          );
        }
      }
    }
  }
  if (multiplePreparedCasters) {
    warnings.push(
      "Pathbuilder lists more than one prepared caster; only the primary class and Cleric Font entries were mapped to prepared slots."
    );
  }
  for (const entry of Object.values(obj(build.focus))) {
    for (const caster of Object.values(obj(entry))) {
      for (const name of arr(obj(caster).focusCantrips)) addSpell(name, spellSets.focus);
      for (const name of arr(obj(caster).focusSpells)) addSpell(name, spellSets.focus);
    }
  }
  draft.spells.cantrips = [...spellSets.cantrips];
  draft.spells.preparedCantrips = isPreparedCasterClass(classData?.name)
    ? [...spellSets.cantrips]
    : null;
  if (isSpellbookClass(classData)) {
    draft.spells.spellbook = [...spellSets.known];
    draft.spells.known = [];
  } else {
    draft.spells.known = [...spellSets.known];
  }
  for (const name of arr<unknown>(build.rituals)) {
    addSpell(name, rituals);
  }
  draft.spells.knownRanks = knownRanks;
  draft.spells.signature = [...signature].filter((id) => spellSets.known.has(id));
  draft.spells.rituals = [...rituals];
  draft.spells.preparedByRank = preparedByRank;
  draft.spells.prepared = flattenPreparedByRank(preparedByRank);
  draft.spells.focus = [...spellSets.focus];
  draft.spells.multiclassCantrips = [...spellSets.multiclassCantrips];
  draft.spells.multiclassSpells = [...spellSets.multiclassSpells];
  draft.spells.innate = [...spellSets.innate];
  if (preparedCasters) {
    warnings.push(
      "Prepared casters import their prepared list; add any missing spellbook spells in the Spells step."
    );
  }

  const companionKind = (value: unknown): CharacterCompanion["kind"] => {
    const raw = text(value).toLowerCase();
    if (raw.includes("familiar")) return "familiar";
    if (raw.includes("eidolon")) return "eidolon";
    if (raw.includes("summon")) return "summon";
    return "animal";
  };
  const importCompanion = (raw: Obj, fallbackKind: CharacterCompanion["kind"]) => {
    const name =
      text(raw.name, 120) ||
      text(raw.type, 120) ||
      (fallbackKind === "familiar" ? "Familiar" : "Companion");
    const abilities = arr(raw.abilities)
      .map((ability) => text(ability, 80))
      .filter(Boolean);
    const equipmentNames = arr(raw.equipment)
      .map((item) => (Array.isArray(item) ? text(item[0], 80) : text(item, 80)))
      .filter(Boolean);
    const details = [
      text(raw.type, 80),
      ...abilities,
      equipmentNames.length ? `Equipment: ${equipmentNames.join(", ")}` : "",
    ].filter(Boolean);
    draft.companions.push({
      id: newId("comp"),
      name,
      kind: fallbackKind === "familiar" ? "familiar" : companionKind(raw.type),
      level: Math.max(0, Math.min(20, Math.round(num(raw.level, draft.level)))),
      hpCurrent: null,
      hpMax: null,
      ac: null,
      monsterId: null,
      notes: details.join(" · "),
    });
    match("companion");
  };
  for (const familiar of arr<Obj>(build.familiars)) importCompanion(familiar, "familiar");
  for (const pet of arr<Obj>(build.pets)) importCompanion(pet, "animal");
  if (draft.companions.length) {
    warnings.push(
      "Pets and familiars were imported as companions; their HP, AC, and statblocks still need review."
    );
  }

  const context = contextForDraft(draft);
  const computed = baseAbilityScores(draft, context);
  const expected = abilities;
  for (const ability of ABILITIES) {
    const wanted = num(expected[ability], NaN);
    if (Number.isFinite(wanted) && computed[ability] !== wanted) {
      warnings.push(
        `${ability.toUpperCase()} imports as ${computed[ability]} but Pathbuilder shows ${wanted}; review the ability boosts.`
      );
    }
  }

  return { draft, report: { matched, unmatched, warnings } };
}

// ---------------------------------------------------------------------------
// Pathbuilder 2e export
// ---------------------------------------------------------------------------

function abilityTitle(value: AbilityKey): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function featCategoryLabel(category: string): string {
  switch (category) {
    case "ancestry":
      return "Ancestry Feat";
    case "class":
      return "Class Feat";
    case "skill":
      return "Skill Feat";
    case "general":
      return "General Feat";
    default:
      return "Other Feat";
  }
}

function spellMapFor(context: CharacterContext): Map<string, Spell> {
  const map = new Map<string, Spell>(spells.map((spell) => [spell.id, spell]));
  for (const spell of Object.values(context.spells)) map.set(spell.id, spell);
  return map;
}

function addSpellName(
  groups: Map<number, string[]>,
  rank: number,
  name: string,
  seen?: Map<number, Set<string>>
): void {
  if (!name || rank < 0) return;
  const names = groups.get(rank) ?? [];
  const keys = seen?.get(rank) ?? new Set<string>();
  const key = name.trim().toLowerCase();
  if (!key || keys.has(key)) return;
  keys.add(key);
  seen?.set(rank, keys);
  names.push(name);
  groups.set(rank, names);
}

function spellGroups(
  groups: Map<number, string[]>,
  fallbackRank = 1
): { spellLevel: number; list: string[] }[] {
  return [...groups.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([rank, list]) => ({
      spellLevel: Number.isFinite(rank) ? Math.max(0, rank) : fallbackRank,
      list,
    }))
    .sort((left, right) => left.spellLevel - right.spellLevel);
}

function preparedGroupsFromRows(
  rows: { id: string; rank: number }[],
  spellLookup: Map<string, Spell>
): { spellLevel: number; list: string[] }[] {
  const groups = new Map<number, string[]>();
  for (const row of rows) {
    const spell = spellLookup.get(row.id);
    if (!spell || row.rank < 1) continue;
    const list = groups.get(row.rank) ?? [];
    list.push(spell.name);
    groups.set(row.rank, list);
  }
  return spellGroups(groups, 1);
}

/**
 * Convert a Runehall draft into a Pathbuilder 2e `{ success, build }` export
 * payload. This is the inverse of importPathbuilder for the fields Pathbuilder
 * can carry (identity, build choices, skills, feats, gear, spells, and money).
 * Unsupported Runehall-only state (companions, play state, homebrew text, and
 * free-archetype slots) stays in the Runehall JSON export.
 */
export function exportPathbuilder(
  draft: CharacterDraft,
  context: CharacterContext
): { success: true; build: Obj } {
  const derived = computeCharacter(draft, context);
  const ancestry = context.ancestry ?? null;
  const heritage = context.heritage ?? null;
  const background = context.background ?? null;
  const classData = context.classData ?? null;
  const featById = new Map(feats.map((feat) => [feat.id, feat]));
  const findFeat = (id: string) => context.feats[id] ?? featById.get(id) ?? null;
  const spellLookup = spellMapFor(context);
  const equipmentById = new Map(equipment.map((item) => [item.id, item]));
  for (const item of Object.values(context.equipment)) equipmentById.set(item.id, item);

  const build: Obj = {
    name: draft.name,
    level: Math.max(1, Math.min(20, Math.round(draft.level))),
    ancestry: ancestry?.name ?? "",
    heritage: heritage?.name ?? "",
    background: background?.name ?? "",
    class: classData?.name ?? "",
    deity: context.deity?.name ?? "Not set",
    keyability: draft.keyAbility ?? "",
    age: draft.details.age ?? "",
    gender: draft.details.gender ?? "",
    languages: [...draft.details.languages],
  };

  const scores = baseAbilityScores(draft, context);
  const fixedBackgroundBoosts = (background?.boosts ?? [])
    .filter((entry) => entry.fixed)
    .flatMap((entry) => entry.from);
  const levelBoosts: Record<string, string[]> = {
    "1": draft.boosts.free.filter((pick): pick is AbilityKey => Boolean(pick)).map(abilityTitle),
  };
  for (const milestone of [5, 10, 15, 20]) {
    const picks = (draft.boosts.levels[String(milestone)] ?? []).filter(
      (pick): pick is AbilityKey => Boolean(pick)
    );
    if (picks.length) levelBoosts[String(milestone)] = picks.map(abilityTitle);
  }
  build.abilities = {
    ...scores,
    breakdown: {
      ancestryFree: draft.boosts.ancestry
        .filter((pick): pick is AbilityKey => Boolean(pick))
        .map(abilityTitle),
      ancestryBoosts: [],
      ancestryFlaws: [],
      backgroundBoosts: [
        ...new Set([
          ...fixedBackgroundBoosts,
          ...draft.boosts.background.filter((pick): pick is AbilityKey => Boolean(pick)),
        ]),
      ].map(abilityTitle),
      classBoosts: draft.keyAbility ? [abilityTitle(draft.keyAbility)] : [],
      mapLevelledBoosts: levelBoosts,
    },
  };

  const proficiencies: Record<string, number> = {
    perception: Math.max(0, Math.min(4, derived.prof.perception)) * 2,
    fortitude: Math.max(0, Math.min(4, derived.prof.fortitude)) * 2,
    reflex: Math.max(0, Math.min(4, derived.prof.reflex)) * 2,
    will: Math.max(0, Math.min(4, derived.prof.will)) * 2,
  };
  for (const skill of derived.skills) {
    if (skill.rank > 0) proficiencies[skill.id] = Math.max(0, Math.min(4, skill.rank)) * 2;
  }
  build.proficiencies = proficiencies;

  const loreNames: string[] = [];
  const seenLore = new Set<string>();
  for (const raw of [...draft.skills.lore, ...draft.skills.backgroundLore]) {
    const name = String(raw || "").trim();
    const key = nameKey(name);
    if (!name || seenLore.has(key)) continue;
    seenLore.add(key);
    loreNames.push(name);
  }
  build.lores = loreNames.map((name) => [name, 2]);

  const specials: string[] = [];
  const seenSpecials = new Set<string>();
  for (const group of classData?.choiceGroups ?? []) {
    for (const id of draft.classChoices[group.key] ?? []) {
      const option = group.options.find((entry) => entry.id === id);
      if (!option) continue;
      const key = nameKey(option.name);
      if (!key || seenSpecials.has(key)) continue;
      seenSpecials.add(key);
      specials.push(option.name);
    }
  }
  build.specials = specials;

  const featEntries: unknown[][] = [];
  const emitFeat = (
    featId: string,
    category: string,
    level: number,
    slotKey: string,
    choiceType?: "childChoice"
  ) => {
    const feat = findFeat(featId);
    if (!feat) return;
    const entryLevel = Math.max(1, Math.min(20, Math.round(level || feat.level || 1)));
    const entry: unknown[] = [feat.name, null, category, entryLevel];
    if (choiceType) {
      entry.push(null, "childChoice", null);
      featEntries.push(entry);
      return;
    }
    if (slotKey.startsWith("freeArchetype:")) entry.push("Runehall Free Archetype");
    featEntries.push(entry);
    const grant = featGrant(feat.id);
    if (!grant) return;
    const choice =
      draft.featChoices[featGrantChoiceKey(feat.id, slotKey)]?.[0] ??
      draft.featChoices[feat.id]?.[0] ??
      null;
    if (!choice) return;
    const child = findFeat(choice);
    if (!child || child.id === feat.id) return;
    emitFeat(
      child.id,
      featCategoryLabel(child.category),
      Math.min(child.level || grant.level, grant.level),
      "",
      "childChoice"
    );
  };

  if (draft.backgroundFeat) {
    emitFeat(draft.backgroundFeat, "Background Feat", 1, "background");
  }
  const heritageGrant = heritageFeatGrant(heritage);
  const heritageFeatId = heritage?.id ? draft.featChoices[heritage.id]?.[0] : null;
  if (heritage && heritageGrant && heritageFeatId) {
    const heritageFeat = findFeat(heritageFeatId);
    if (heritageFeat && featAllowedByHeritageGrant(heritageFeat, heritageGrant, classData?.name)) {
      emitFeat(
        heritageFeat.id,
        featCategoryLabel(heritageGrant.category),
        Math.min(heritageFeat.level || heritageGrant.level, heritageGrant.level),
        `heritage:${heritage.id}`
      );
    }
  }

  for (const bucket of ["ancestry", "class", "skill", "general"] as const) {
    const entries = Object.entries(draft.feats[bucket])
      .map(([level, featId]) => [Number(level), featId] as const)
      .filter(
        (entry): entry is readonly [number, string] =>
          Number.isFinite(entry[0]) && entry[0] >= 1 && Boolean(entry[1])
      )
      .sort((left, right) => left[0] - right[0]);
    for (const [level, featId] of entries) {
      const category =
        bucket === "ancestry"
          ? "Ancestry Feat"
          : bucket === "class"
            ? "Class Feat"
            : bucket === "skill"
              ? "Skill Feat"
              : "General Feat";
      emitFeat(featId, category, level, `${bucket}:${level}`);
    }
  }
  draft.feats.extras.forEach((featId, index) => {
    const feat = findFeat(featId);
    if (!feat) return;
    emitFeat(feat.id, "Other Feat", feat.level || draft.level, `extras:${index}`);
  });
  for (const [level, featId] of Object.entries(draft.feats.freeArchetype).sort(
    (left, right) => Number(left[0]) - Number(right[0])
  )) {
    const feat = findFeat(featId);
    if (!feat) continue;
    emitFeat(
      feat.id,
      "Other Feat",
      Number(level) || feat.level || draft.level,
      `freeArchetype:${level}`
    );
  }
  build.feats = featEntries;

  const runeName = (runeId: string) => equipmentById.get(runeId)?.name ?? "";
  const weaponEntries: Obj[] = [];
  const armorEntries: Obj[] = [];
  const gearEntries: unknown[][] = [];
  for (const entry of draft.equipment) {
    if (entry.itemId.startsWith("custom:")) continue;
    const item = equipmentById.get(entry.itemId);
    if (!item) continue;
    const runeNames = (entry.runes ?? []).map(runeName).filter(Boolean);
    const quantity = Math.max(1, Math.round(entry.quantity || 1));
    if (item.type === "weapon") {
      let potency = 0;
      let striking = "";
      const remaining: string[] = [];
      for (const name of runeNames) {
        const potencyMatch = /^Weapon Potency \(\+(\d+)\)$/i.exec(name);
        if (potencyMatch) {
          potency = Math.max(potency, Math.min(3, Number(potencyMatch[1]) || 0));
          continue;
        }
        const strikingMatch = /^Striking(?: \((Greater|Major)\))?$/i.exec(name);
        if (strikingMatch) {
          const grade = (strikingMatch[1] ?? "").toLowerCase();
          striking = grade === "major" ? "major" : grade === "greater" ? "greater" : "striking";
          continue;
        }
        remaining.push(name);
      }
      weaponEntries.push({
        name: item.name,
        qty: quantity,
        pot: potency,
        str: striking,
        runes: remaining,
        equipped: Boolean(entry.equipped),
        invested: Boolean(entry.invested),
      });
      continue;
    }
    if (item.type === "armor" || item.type === "shield") {
      let potency = 0;
      let resilient = "";
      const remaining: string[] = [];
      for (const name of runeNames) {
        const potencyMatch = /^Armor Potency \(\+(\d+)\)$/i.exec(name);
        if (potencyMatch) {
          potency = Math.max(potency, Math.min(3, Number(potencyMatch[1]) || 0));
          continue;
        }
        const resilientMatch = /^Resilient(?: \((Greater|Major)\))?$/i.exec(name);
        if (resilientMatch) {
          const grade = (resilientMatch[1] ?? "").toLowerCase();
          resilient = grade === "major" ? "major" : grade === "greater" ? "greater" : "resilient";
          continue;
        }
        remaining.push(name);
      }
      armorEntries.push({
        name: item.name,
        qty: quantity,
        pot: potency,
        res: resilient,
        prof: item.type === "shield" ? "shield" : (item.armor?.category ?? ""),
        worn: Boolean(entry.equipped),
        invested: Boolean(entry.invested),
        runes: remaining,
      });
      continue;
    }
    const tags: string[] = [];
    if (entry.invested) tags.push("Invested");
    if (entry.equipped) tags.push("Equipped");
    gearEntries.push([item.name, quantity, ...tags]);
  }
  build.equipment = gearEntries;
  build.weapons = weaponEntries;
  build.armor = armorEntries;
  build.money = {
    pp: 0,
    gp: Math.max(0, Math.round(draft.currency.gp)),
    sp: Math.max(0, Math.round(draft.currency.sp)),
    cp: Math.max(0, Math.round(draft.currency.cp)),
  };

  build.spellCasters = [];
  const spellCasters = build.spellCasters as Obj[];
  const primaryTradition = draft.spells.tradition ?? null;
  const caster = casterInfo(classData);
  const preparedCaster = isPreparedCasterClass(classData?.name);
  const primaryCasting =
    Boolean(classData) && (caster.progression === "full" || caster.progression === "bounded");

  if (primaryCasting && classData) {
    const tradition = primaryTradition ?? caster.tradition;
    const groups = new Map<number, string[]>();
    const seen = new Map<number, Set<string>>();
    const pushSpell = (rank: number, id: string) => {
      const spell = spellLookup.get(id);
      if (spell) addSpellName(groups, rank, spell.name, seen);
    };

    let ordinaryPrepared: { id: string; rank: number }[] = [];
    let fontPrepared: { id: string; rank: number }[] = [];
    if (preparedCaster) {
      if (classData.name.toLowerCase() === "cleric" && divineFontInfo(draft.level, "cleric")) {
        const rows = preparedEntries(draft, context).filter((row) => row.rank >= 1);
        ordinaryPrepared = rows
          .filter((row) => !row.font)
          .map((row) => ({ id: row.id, rank: row.rank }));
        fontPrepared = rows
          .filter((row) => row.font)
          .map((row) => ({ id: row.id, rank: row.rank }));
      } else {
        const byRank = draft.spells.preparedByRank ?? {};
        const ranks = Object.keys(byRank)
          .map(Number)
          .filter((rank) => Number.isInteger(rank) && rank >= 1 && rank <= 10)
          .sort((left, right) => left - right);
        if (ranks.length) {
          ordinaryPrepared = ranks.flatMap((rank) =>
            (byRank[String(rank)] ?? []).map((id) => ({ id, rank }))
          );
        } else {
          ordinaryPrepared = draft.spells.prepared.flatMap((id) => {
            const spell = spellLookup.get(id);
            return spell && spell.rank >= 1 ? [{ id, rank: spell.rank }] : [];
          });
        }
      }
    }

    for (const id of draft.spells.cantrips) pushSpell(0, id);
    if (preparedCaster) {
      const sourceIds =
        isSpellbookClass(classData) && draft.spells.spellbook.length
          ? draft.spells.spellbook
          : draft.spells.known;
      for (const id of sourceIds) {
        const spell = spellLookup.get(id);
        if (spell && spell.rank > 0) pushSpell(spell.rank, id);
      }
      const prepared = preparedGroupsFromRows(ordinaryPrepared, spellLookup);
      const perDay: number[] = [0];
      const ordinarySlots =
        ordinarySpellSlotsFor(draft.level, caster.progression, classData.name) ?? [];
      ordinarySlots.forEach((count, index) => {
        perDay[index + 1] = Math.max(0, Math.round(count));
      });
      for (const group of prepared) {
        perDay[group.spellLevel] = Math.max(perDay[group.spellLevel] ?? 0, group.list.length);
      }
      const primaryCaster: Obj = {
        name: classData.name,
        magicTradition: tradition ?? "",
        spellcastingType: "prepared",
        spells: spellGroups(groups, 1),
        perDay,
      };
      if (prepared.length) primaryCaster.prepared = prepared;
      spellCasters.push(primaryCaster);

      if (fontPrepared.length) {
        const fontGroups = preparedGroupsFromRows(fontPrepared, spellLookup);
        const fontPerDay: number[] = [0];
        for (const group of fontGroups) {
          fontPerDay[group.spellLevel] = Math.max(
            fontPerDay[group.spellLevel] ?? 0,
            group.list.length
          );
        }
        spellCasters.push({
          name: `${classData.name} Font`,
          magicTradition: tradition ?? "",
          spellcastingType: "prepared",
          spells: fontGroups,
          prepared: fontGroups,
          perDay: fontPerDay,
        });
      }
    } else {
      for (const id of draft.spells.known) {
        const spell = spellLookup.get(id);
        if (!spell || spell.rank <= 0) continue;
        const ranks = draft.spells.knownRanks[id]?.length
          ? draft.spells.knownRanks[id]
          : [spell.rank];
        for (const rank of ranks) {
          if (rank > 0) pushSpell(rank, id);
        }
      }
      const signatureSpells = [
        ...new Set(
          draft.spells.signature
            .map((id) => spellLookup.get(id)?.name)
            .filter((name): name is string => Boolean(name))
        ),
      ];
      const primaryCaster: Obj = {
        name: classData.name,
        magicTradition: tradition ?? "",
        spellcastingType: "spontaneous",
        spells: spellGroups(groups, 1),
      };
      if (signatureSpells.length) primaryCaster.signatureSpells = signatureSpells;
      spellCasters.push(primaryCaster);
    }
  }

  if (
    draft.spells.multiclassCantrips.length ||
    draft.spells.multiclassSpells.length ||
    draft.spells.multiclassTradition
  ) {
    const tradition = draft.spells.multiclassTradition ?? draft.spells.tradition ?? "arcane";
    const groups = new Map<number, string[]>();
    const seen = new Map<number, Set<string>>();
    for (const id of draft.spells.multiclassCantrips) {
      const spell = spellLookup.get(id);
      if (spell) addSpellName(groups, 0, spell.name, seen);
    }
    for (const id of draft.spells.multiclassSpells) {
      const spell = spellLookup.get(id);
      if (spell && spell.rank > 0) addSpellName(groups, spell.rank, spell.name, seen);
    }
    spellCasters.push({
      name: "Spellcasting Archetype",
      magicTradition: tradition,
      spellcastingType: "spontaneous",
      spells: spellGroups(groups, 1),
    });
  }

  if (draft.spells.innate.length) {
    const tradition = draft.spells.tradition ?? "arcane";
    const groups = new Map<number, string[]>();
    const seen = new Map<number, Set<string>>();
    for (const id of draft.spells.innate) {
      const spell = spellLookup.get(id);
      if (!spell) continue;
      addSpellName(groups, spell.rank, spell.name, seen);
    }
    spellCasters.push({
      name: "Innate Spells",
      magicTradition: tradition,
      spellcastingType: "spontaneous",
      spells: spellGroups(groups, 1),
    });
  }

  const focusCantrips: string[] = [];
  const focusSpells: string[] = [];
  const seenFocus = new Set<string>();
  for (const id of draft.spells.focus) {
    if (seenFocus.has(id)) continue;
    seenFocus.add(id);
    const spell = spellLookup.get(id);
    if (!spell) continue;
    if (spell.rank === 0) focusCantrips.push(spell.name);
    else focusSpells.push(spell.name);
  }
  build.focus =
    focusCantrips.length || focusSpells.length
      ? {
          [primaryTradition ?? caster.tradition ?? "focus"]: {
            Focus: { focusCantrips, focusSpells },
          },
        }
      : {};

  const rituals: string[] = [];
  const seenRituals = new Set<string>();
  for (const id of draft.spells.rituals) {
    const name = spellLookup.get(id)?.name;
    if (!name || seenRituals.has(name.toLowerCase())) continue;
    seenRituals.add(name.toLowerCase());
    rituals.push(name);
  }
  build.rituals = rituals;

  return { success: true, build };
}

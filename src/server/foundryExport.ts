import {
  ABILITIES,
  PROFICIENCY_NAMES,
  SKILL_BY_ID,
  type AbilityKey,
  type CharacterContext,
  type CharacterDraft,
  type CharacterEquipment,
  type Equipment,
  type Feat,
  type SaveKey,
} from "../shared/types";
import { computeCharacter } from "../shared/rules";

export interface FoundryExportOptions {
  characterId?: string | null;
  exportedAt?: string;
}

function profLabel(rank: number): string {
  return (
    PROFICIENCY_NAMES[Math.max(0, Math.min(4, Math.round(rank)))] ?? "Untrained"
  ).toLowerCase();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function biographyHtml(draft: CharacterDraft): string {
  const sections: [string, string][] = [
    ["Appearance", draft.details.appearance],
    ["Personality", draft.details.personality],
    ["Beliefs", draft.details.beliefs],
    ["Notes", draft.details.notes],
  ];
  return sections
    .filter(([, value]) => value.trim())
    .map(
      ([label, value]) =>
        `<p><strong>${label}:</strong> ${escapeHtml(value).replace(/\n/g, "<br>")}</p>`
    )
    .join("");
}

function foundryEquipmentType(item: Equipment): string {
  switch (item.type) {
    case "weapon":
    case "armor":
    case "shield":
    case "consumable":
    case "treasure":
    case "backpack":
      return item.type;
    case "ammo":
      return "consumable";
    case "kit":
      return "backpack";
    default:
      return "equipment";
  }
}

function equipmentEquipped(
  item: Equipment,
  entry: CharacterEquipment
): { carryType: string; handsHeld: number; invested: boolean } {
  const carryType = entry.equipped
    ? item.armor
      ? "worn"
      : item.type === "shield"
        ? "held"
        : "held"
    : "stowed";
  const handsHeld =
    entry.equipped && item.weapon
      ? Math.max(1, Math.min(2, Math.round(item.weapon.hands || 1)))
      : 0;
  return { carryType, handsHeld, invested: Boolean(entry.invested) };
}

function spellIdsFor(draft: CharacterDraft): string[] {
  const ids = new Set<string>();
  const add = (values: Iterable<string>) => {
    for (const id of values) if (id) ids.add(id);
  };
  add(draft.spells.cantrips);
  add(draft.spells.known);
  add(draft.spells.spellbook);
  add(draft.spells.learned);
  add(draft.spells.prepared);
  for (const list of Object.values(draft.spells.preparedByRank ?? {})) add(list);
  add(draft.spells.studiousPrepared);
  add(draft.spells.focus);
  add(draft.spells.rituals);
  add(draft.spells.innate);
  add(draft.spells.multiclassCantrips);
  add(draft.spells.multiclassSpells);
  return [...ids];
}

function featItem(feat: Feat, index: number) {
  return {
    name: feat.name,
    type: "feat",
    img: null,
    system: {
      category: feat.category,
      level: { value: feat.level },
      description: { value: feat.description },
      traits: { value: feat.traits },
      prerequisites: { value: feat.prerequisites },
      actionType: { value: feat.actionType ?? "" },
      actions: { value: feat.actions ?? null },
      rarity: { value: feat.rarity },
    },
    flags: {
      runehall: {
        sourceId: feat.id,
        order: index,
      },
    },
  };
}

/**
 * Build a Foundry VTT PF2e actor JSON document. The actor carries the derived
 * PF2e numbers, embedded identity/feat/spell/equipment items, and a small
 * `flags.runehall` envelope for provenance and Runehall-only state that Foundry
 * has no native field for.
 */
export function exportFoundryActor(
  draft: CharacterDraft,
  context: CharacterContext,
  options: FoundryExportOptions = {}
): Record<string, unknown> {
  const derived = computeCharacter(draft, context);
  const ancestry = context.ancestry ?? null;
  const heritage = context.heritage ?? null;
  const background = context.background ?? null;
  const classData = context.classData ?? null;
  const items: Record<string, unknown>[] = [];
  const addItem = (
    type: string,
    name: string,
    system: Record<string, unknown>,
    flags: Record<string, unknown> = {}
  ) => {
    items.push({
      name,
      type,
      img: null,
      system,
      flags: { runehall: flags },
    });
  };

  if (ancestry) {
    addItem(
      "ancestry",
      ancestry.name,
      {
        description: { value: ancestry.description },
        traits: { value: ancestry.traits },
        hp: { value: ancestry.hp },
        speed: { value: ancestry.speed },
        size: { value: ancestry.size },
      },
      { sourceId: ancestry.id }
    );
  }
  if (heritage) {
    addItem(
      "heritage",
      heritage.name,
      {
        description: { value: heritage.description },
        traits: { value: heritage.traits },
      },
      { sourceId: heritage.id }
    );
  }
  if (background) {
    addItem(
      "background",
      background.name,
      {
        description: { value: background.description },
        traits: { value: background.traits },
      },
      { sourceId: background.id }
    );
  }
  if (classData) {
    addItem(
      "class",
      classData.name,
      {
        description: { value: classData.description },
        traits: { value: classData.traits },
        hp: { value: classData.hp },
        keyAbility: { value: classData.keyAbility },
      },
      { sourceId: classData.id }
    );
  }

  const featById = new Map<string, Feat>();
  for (const feat of derived.selectedFeats) featById.set(feat.id, feat);
  for (const granted of derived.grantedFeats) {
    if (!granted.id) continue;
    const feat = context.feats[granted.id];
    if (feat) featById.set(feat.id, feat);
  }
  [...featById.values()].forEach((feat, index) => {
    items.push(featItem(feat, index));
  });

  const spellById = new Map<string, NonNullable<CharacterContext["spells"][string]>>();
  for (const id of spellIdsFor(draft)) {
    const spell = context.spells[id];
    if (spell) spellById.set(spell.id, spell);
  }
  [...spellById.values()]
    .sort((left, right) => left.rank - right.rank || left.name.localeCompare(right.name))
    .forEach((spell, index) => {
      addItem(
        "spell",
        spell.name,
        {
          level: { value: spell.rank },
          description: { value: spell.description },
          traits: { value: spell.traits },
          traditions: { value: spell.traditions },
          rarity: { value: spell.rarity },
          ritual: { value: Boolean(spell.ritual) },
          actionType: { value: spell.actionType },
          actions: { value: spell.actions },
        },
        { sourceId: spell.id, order: index, ritual: Boolean(spell.ritual) }
      );
    });

  draft.equipment.forEach((entry, index) => {
    const item = context.equipment[entry.itemId];
    if (!item) return;
    const custom = entry.itemId.startsWith("custom:") || item.type === "custom";
    const type = foundryEquipmentType(item);
    const equipped = equipmentEquipped(item, entry);
    const runeNames = (entry.runes ?? [])
      .map((runeId) => context.equipment[runeId]?.name ?? runeId)
      .filter(Boolean);
    addItem(
      type,
      item.name,
      {
        description: { value: item.description },
        traits: { value: item.traits },
        level: { value: item.level },
        rarity: { value: item.rarity },
        price: {
          value: {
            gp: item.price.gp,
            sp: item.price.sp,
            cp: item.price.cp,
          },
        },
        quantity: Math.max(1, Math.round(entry.quantity || 1)),
        bulk: { value: item.bulk },
        equipped,
        ...(type === "consumable"
          ? {
              category: {
                value: item.type === "ammo" ? "ammo" : (item.consumable?.category ?? ""),
              },
              uses: {
                value: entry.usesMax ?? item.consumable?.uses ?? 0,
                max: entry.usesMax ?? item.consumable?.uses ?? 0,
              },
            }
          : {}),
        ...(type === "weapon"
          ? {
              category: { value: item.weapon?.category ?? "simple" },
              group: { value: item.weapon?.group ?? "" },
              damage: {
                dice: item.weapon?.damage.dice ?? 1,
                die: item.weapon?.damage.die ?? "d4",
                type: item.weapon?.damage.type ?? "untyped",
              },
            }
          : {}),
        ...(type === "armor"
          ? {
              armorCategory: { value: item.armor?.category ?? "light" },
              acBonus: { value: item.armor?.acBonus ?? 0 },
              dexCap: { value: item.armor?.dexCap ?? 0 },
              checkPenalty: { value: item.armor?.checkPenalty ?? 0 },
              speedPenalty: { value: item.armor?.speedPenalty ?? 0 },
              strength: { value: item.armor?.strength ?? 0 },
            }
          : {}),
        ...(type === "shield"
          ? {
              acBonus: { value: item.shield?.acBonus ?? 0 },
              hardness: { value: item.shield?.hardness ?? 0 },
              hp: { value: item.shield?.hp ?? 0 },
            }
          : {}),
      },
      {
        sourceId: item.id,
        order: index,
        custom,
        runeIds: entry.runes ?? [],
        runeNames,
        usesUsed: entry.usesUsed ?? 0,
        usesMax: entry.usesMax ?? null,
      }
    );
  });

  for (const customItem of draft.customItems) {
    if (draft.equipment.some((entry) => entry.itemId === customItem.id)) continue;
    addItem(
      "equipment",
      customItem.name,
      {
        description: { value: customItem.description },
        traits: { value: ["custom"] },
        level: { value: 0 },
        quantity: 1,
      },
      { sourceId: customItem.id, custom: true }
    );
  }

  const systemAbilities = Object.fromEntries(
    ABILITIES.map((ability) => [
      ability,
      {
        mod: derived.abilityMods[ability],
      },
    ])
  ) as Record<AbilityKey, { mod: number }>;
  const saveLabels: SaveKey[] = ["fortitude", "reflex", "will"];
  const saves = Object.fromEntries(
    saveLabels.map((save) => [
      save,
      {
        value: profLabel(derived.prof[save]),
        mod: derived.saves[save],
      },
    ])
  );
  const skills = Object.fromEntries(
    derived.skills.map((skill) => [
      skill.id,
      {
        value: profLabel(skill.rank),
        rank: skill.rank,
        ability: skill.ability,
        armor: SKILL_BY_ID[skill.id as keyof typeof SKILL_BY_ID]?.armorPenalty ?? false,
        mod: skill.mod,
      },
    ])
  );

  const exportedAt = options.exportedAt ?? new Date().toISOString();
  const image = draft.portraitUrl || "icons/svg/mystery-man.svg";
  return {
    name: draft.name,
    type: "character",
    img: image,
    system: {
      abilities: systemAbilities,
      attributes: {
        hp: {
          value: derived.currentHp,
          max: derived.maxHp,
          temp: draft.play.tempHp,
          details: derived.notes.join(" "),
        },
        ac: {
          value: derived.ac,
          details: "",
        },
        speed: {
          value: derived.speed,
          otherSpeeds: derived.otherSpeeds.map((entry) => ({
            type: entry.type,
            value: entry.value,
          })),
        },
        perception: {
          value: profLabel(derived.prof.perception),
          mod: derived.perception,
          dc: derived.perception + 10,
        },
        initiative: {
          statistic: "perception",
          total: derived.initiative,
        },
        classDC: {
          value: profLabel(derived.prof.classDc),
          primary: "key",
          mod: derived.classDc - 10,
          dc: derived.classDc,
        },
        shield: {
          value: derived.shield ? 1 : 0,
          raised: Boolean(draft.play.shieldRaised),
        },
      },
      saves,
      skills,
      details: {
        level: { value: draft.level },
        ancestry: ancestry?.name ?? "",
        heritage: heritage?.name ?? "",
        background: background?.name ?? "",
        class: classData?.name ?? "",
        deity: { value: context.deity?.name ?? "" },
        size: { value: draft.ancestrySize ?? ancestry?.size ?? "med" },
        languages: { value: derived.languages },
        biography: { value: biographyHtml(draft) },
        age: { value: draft.details.age },
        gender: { value: [draft.details.gender, draft.details.pronouns].filter(Boolean).join(" ") },
        height: { value: draft.details.height },
        weight: { value: draft.details.weight },
      },
      build: {
        attributes: {
          ancestry: { name: ancestry?.name ?? null, uuid: null },
          heritage: { name: heritage?.name ?? null, uuid: null },
          background: { name: background?.name ?? null, uuid: null },
          class: { name: classData?.name ?? null, uuid: null },
          deity: { name: context.deity?.name ?? null, uuid: null },
        },
      },
      inventory: {
        coins: {
          pp: 0,
          gp: draft.currency.gp,
          sp: draft.currency.sp,
          cp: draft.currency.cp,
        },
      },
      spellcasting: {
        tradition: draft.spells.tradition,
        focusPoints: {
          value: draft.play.focusPoints,
          max: derived.focusPointsMax,
        },
      },
    },
    items,
    effects: [],
    prototypeToken: {
      name: draft.name,
      displayName: 50,
      actorLink: true,
      img: image,
      width: 1,
      height: 1,
      disposition: 1,
    },
    flags: {
      runehall: {
        format: "runehall-foundry-actor",
        version: 1,
        exportedAt,
        characterId: options.characterId ?? null,
        sourceName: "Runehall",
        abilities: derived.abilities,
        saves: derived.saves,
        companions: draft.companions,
        details: draft.details,
        currency: draft.currency,
        spellcasting: {
          tradition: draft.spells.tradition,
          cantrips: draft.spells.cantrips,
          known: draft.spells.known,
          spellbook: draft.spells.spellbook,
          prepared: draft.spells.prepared,
          preparedByRank: draft.spells.preparedByRank,
          preparedCantrips: draft.spells.preparedCantrips,
          focus: draft.spells.focus,
          innate: draft.spells.innate,
          rituals: draft.spells.rituals,
          multiclassCantrips: draft.spells.multiclassCantrips,
          multiclassSpells: draft.spells.multiclassSpells,
          fontChoice: draft.spells.fontChoice,
        },
        play: {
          hp: draft.play.hp,
          tempHp: draft.play.tempHp,
          heroPoints: draft.play.heroPoints,
          focusPoints: draft.play.focusPoints,
          conditions: draft.play.conditions,
          shieldRaised: draft.play.shieldRaised,
        },
      },
    },
  };
}

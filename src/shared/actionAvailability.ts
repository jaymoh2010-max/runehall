import type { ActionRef, CharacterContext, CharacterDraft, DerivedCharacter, Feat } from "./types";

/**
 * Core actions every character can use. The PF2e source packs keep these in
 * dedicated `basic`, `skill`, `exploration`, and `downtime` folders.
 */
const UNIVERSAL_PACKS = new Set(["basic", "skill", "exploration", "downtime"]);

/**
 * Class actions that are baseline class features but are not described by the
 * class entry the sheet receives. The rest of a class's actions are granted by
 * selected feats or by class features that include their name in the rules
 * text, which the grant-text check below already catches.
 */
const CLASS_BASELINE_ACTIONS: Record<string, ReadonlySet<string>> = {
  alchemist: new Set(["quick alchemy"]),
  exemplar: new Set(["shift immanence"]),
  investigator: new Set(["pursue a lead"]),
  necromancer: new Set(["command a thrall"]),
  thaumaturge: new Set(["glimpse vulnerability"]),
};

/**
 * Class actions gained at a level and gated by a class choice, where the rules
 * text says "gain X as a class feat" instead of naming an action.
 */
const CLASS_LEVEL_ACTIONS: Record<
  string,
  ReadonlyArray<{ name: string; level: number; choice?: string }>
> = {
  cleric: [{ name: "reactive strike", level: 9, choice: "battle creed" }],
};

/**
 * Ancestry actions granted by a specific heritage rather than by the ancestry
 * itself. Their names appear in the heritage rules text, so a character with
 * that heritage picks them up through the normal grant-text check. Members of
 * the ancestry without the heritage must not see them.
 */
const HERITAGE_ACTION_NAMES = new Set([
  "anadi venom",
  "automaton aim",
  "barbed quills",
  "bounce away",
  "call on ancient blood",
  "call to axis",
  "dampening harmonics",
  "dazzle seeker",
  "echoing call",
  "energy emanation",
  "envenom",
  "gremlin lice",
  "hilarious insult",
  "inscribe shadow pamor",
  "invigorating fear",
  "invoke celestial privilege",
  "jinx",
  "lantern beam",
  "lantern strobe",
  "raise neck",
  "raise slabs",
  "rearrange bones",
  "resist elf magic",
  "shielding wave",
  "stridulating song",
  "tactical retreat",
  "tail toxin",
  "tap the past",
  "threatening approach",
  "toxic skin",
  "trench digging",
  "unluck",
  "venom draw",
  "wicked thorns",
  "witticism",
]);

/** Ancestry actions that are actually ancestry feats. */
const ANCESTRY_FEAT_ACTION_NAMES = new Set(["rampaging ferocity", "soaring flight"]);

export type ActionAvailabilityReason =
  | "universal"
  | "class"
  | "ancestry"
  | "heritage"
  | "archetype"
  | "granted"
  | "spell"
  | "equipment"
  | "familiar"
  | "mythic"
  | "not-available";

export interface ActionAvailability {
  available: boolean;
  reason: ActionAvailabilityReason;
}

interface ActionGrantIndex {
  level: number;
  classSlug: string;
  /** Normalized names of the selected class choice options. */
  classChoiceNames: Set<string>;
  ancestrySlug: string;
  heritageSlug: string;
  /** Normalized names of selected and granted feats. */
  featNames: Set<string>;
  /** Normalized names of class features currently on the character. */
  featureNames: Set<string>;
  /** Normalized names of spells the character knows or has prepared. */
  spellNames: Set<string>;
  /** Normalized rules text from features, feats, ancestry, heritage, and background. */
  grantText: string;
  /** Normalized rules text of class features currently on the character. */
  featureText: string;
  /** Normalized item names and descriptions from the character's inventory. */
  equipmentText: string;
  hasFamiliar: boolean;
  mythic: boolean;
}

function normalizeActionText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function featEntries(derived: DerivedCharacter, context: CharacterContext): Feat[] {
  const byId = new Map<string, Feat>();
  for (const feat of Object.values(context.feats)) byId.set(feat.id, feat);
  for (const feat of derived.selectedFeats) byId.set(feat.id, feat);
  return [...byId.values()];
}

function buildGrantIndex(
  draft: CharacterDraft,
  derived: DerivedCharacter,
  context: CharacterContext
): ActionGrantIndex {
  const feats = featEntries(derived, context);
  const featNames = new Set<string>();
  const featureNames = new Set<string>();
  const featureTexts: string[] = [];
  const spellNames = new Set<string>();
  const texts: string[] = [];

  for (const feat of feats) {
    featNames.add(normalizeActionText(feat.name));
    texts.push(`${feat.name} ${feat.description}`);
  }
  for (const granted of derived.grantedFeats) {
    featNames.add(normalizeActionText(granted.name));
  }
  for (const feature of derived.features) {
    featureNames.add(normalizeActionText(feature.name));
    const text = `${feature.name} ${feature.description}`;
    featureTexts.push(text);
    texts.push(text);
  }
  for (const origin of [context.ancestry, context.heritage, context.background]) {
    if (!origin) continue;
    texts.push(`${origin.name} ${origin.description}`);
  }

  for (const spell of Object.values(context.spells)) {
    spellNames.add(normalizeActionText(spell.name));
  }
  for (const granted of derived.grantedSpells) {
    spellNames.add(normalizeActionText(granted.name));
  }

  const classChoiceNames = new Set<string>();
  for (const group of context.classData?.choiceGroups ?? []) {
    for (const optionId of draft.classChoices[group.key] ?? []) {
      const option = group.options.find((entry) => entry.id === optionId);
      if (option) classChoiceNames.add(normalizeActionText(option.name));
    }
  }

  const equipmentTexts: string[] = [];
  for (const entry of draft.equipment) {
    const item = context.equipment[entry.itemId];
    if (!item) continue;
    equipmentTexts.push(`${item.name} ${item.description}`);
  }
  for (const item of draft.customItems) {
    equipmentTexts.push(`${item.name} ${item.description}`);
  }

  return {
    level: draft.level,
    classSlug: slugify(context.classData?.name),
    classChoiceNames,
    ancestrySlug: slugify(context.ancestry?.name),
    heritageSlug: slugify(context.heritage?.name),
    featNames,
    featureNames,
    spellNames,
    grantText: normalizeActionText(texts.join(" \n ")),
    featureText: normalizeActionText(featureTexts.join(" \n ")),
    equipmentText: normalizeActionText(equipmentTexts.join(" \n ")),
    hasFamiliar: draft.companions.some((companion) => companion.kind === "familiar"),
    mythic:
      derived.features.some((feature) => feature.traits.includes("mythic")) ||
      feats.some((feat) => feat.traits.includes("mythic")),
  };
}

/**
 * True when owning rules text explicitly introduces the action. Matches the
 * published wording ("You gain the X action"), activity/reaction headings, and
 * transcendence headers without treating an incidental mention as a grant.
 */
function textGrantsAction(grantText: string, normalizedName: string): boolean {
  if (!normalizedName) return false;
  const padded = ` ${grantText} `;
  const patterns = [
    ` gain the ${normalizedName} `,
    ` gains the ${normalizedName} `,
    ` grant you the ${normalizedName} `,
    ` grants you the ${normalizedName} `,
    ` grant the ${normalizedName} `,
    ` grants the ${normalizedName} `,
    ` can use the ${normalizedName} `,
    ` can use ${normalizedName} `,
    ` can also use the ${normalizedName} `,
    ` can also use ${normalizedName} `,
    ` transcendence ${normalizedName} `,
  ];
  // Multi-word names are specific enough for the published "X action" wording.
  // Single words such as "Reload" or "Influence" also appear in prose that is
  // not granting the action, so those rely on names and "gain the X" phrasing.
  if (normalizedName.includes(" ")) {
    patterns.push(
      ` ${normalizedName} action `,
      ` ${normalizedName} activity `,
      ` ${normalizedName} reaction `,
      ` ${normalizedName} free action `
    );
  }
  return patterns.some((pattern) => padded.includes(pattern));
}

function featureMentionsAction(featureText: string, normalizedName: string): boolean {
  if (!normalizedName) return false;
  return ` ${featureText} `.includes(` ${normalizedName} `);
}

function classNameMatchesClassGroup(index: ActionGrantIndex, group: string): boolean {
  return Boolean(index.classSlug) && index.classSlug === group;
}

function classBaselineAction(index: ActionGrantIndex, action: ActionRef): boolean {
  const normalizedName = normalizeActionText(action.name);
  if (CLASS_BASELINE_ACTIONS[index.classSlug]?.has(normalizedName)) return true;
  const levelAction = CLASS_LEVEL_ACTIONS[index.classSlug]?.find(
    (entry) =>
      entry.name === normalizedName &&
      index.level >= entry.level &&
      (!entry.choice || index.classChoiceNames.has(entry.choice))
  );
  if (levelAction) return true;
  if (!classNameMatchesClassGroup(index, action.group)) return false;
  if (index.classSlug === "commander" && action.traits.includes("tactic")) return true;
  if (
    index.classSlug === "summoner" &&
    (action.traits.includes("eidolon") || normalizedName === "sever conduit")
  ) {
    return true;
  }
  return false;
}

function ancestryBaselineAction(index: ActionGrantIndex, action: ActionRef): boolean {
  if (!index.ancestrySlug || action.group !== index.ancestrySlug) return false;
  const normalizedName = normalizeActionText(action.name);
  return (
    !HERITAGE_ACTION_NAMES.has(normalizedName) && !ANCESTRY_FEAT_ACTION_NAMES.has(normalizedName)
  );
}

function actionNameMatchesFeat(index: ActionGrantIndex, actionName: string): boolean {
  const normalizedName = normalizeActionText(actionName);
  if (index.featNames.has(normalizedName) || index.featureNames.has(normalizedName)) {
    return true;
  }
  return false;
}

function spellActionAvailable(index: ActionGrantIndex, actionName: string): boolean {
  const normalizedName = normalizeActionText(actionName);
  if (index.spellNames.has(normalizedName)) return true;
  // Actions such as "Dragon Breath (Dragon Form)" take their base name from a
  // spell; a parenthetical variant is still the same spell. Strip from the raw
  // name because normalizeActionText removes parentheses.
  const baseName = normalizeActionText(actionName.replace(/\([^)]*\)\s*$/, ""));
  return Boolean(baseName) && baseName !== normalizedName && index.spellNames.has(baseName);
}

function availabilityForIndex(action: ActionRef, index: ActionGrantIndex): ActionAvailability {
  if (UNIVERSAL_PACKS.has(action.pack)) {
    return { available: true, reason: "universal" };
  }

  const normalizedName = normalizeActionText(action.name);

  const featureClassesAction =
    action.pack === "class" &&
    action.group === index.classSlug &&
    featureMentionsAction(index.featureText, normalizedName);

  if (
    actionNameMatchesFeat(index, action.name) ||
    textGrantsAction(index.grantText, normalizedName) ||
    featureClassesAction
  ) {
    return { available: true, reason: "granted" };
  }

  if (action.pack === "class" && classBaselineAction(index, action)) {
    return { available: true, reason: "class" };
  }

  if (action.pack === "ancestry" && ancestryBaselineAction(index, action)) {
    return { available: true, reason: "ancestry" };
  }

  if (action.pack === "heritage" && index.heritageSlug === action.group) {
    return { available: true, reason: "heritage" };
  }

  if (
    action.pack === "archetype" &&
    action.group &&
    action.group !== "shared" &&
    [...index.featNames].some((featName) =>
      ` ${featName} `.includes(` ${normalizeActionText(action.group.replace(/-/g, " "))} `)
    )
  ) {
    return { available: true, reason: "archetype" };
  }

  if (action.pack === "equipment" && index.equipmentText.includes(normalizedName)) {
    return { available: true, reason: "equipment" };
  }

  if (
    (action.pack === "spells" || action.pack === "impossible-spells") &&
    spellActionAvailable(index, action.name)
  ) {
    return { available: true, reason: "spell" };
  }

  if (action.pack === "familiar" && index.hasFamiliar) {
    return { available: true, reason: "familiar" };
  }

  if (action.pack === "mythic" && index.mythic) {
    return { available: true, reason: "mythic" };
  }

  return { available: false, reason: "not-available" };
}

export function actionAvailability(
  action: ActionRef,
  draft: CharacterDraft,
  derived: DerivedCharacter,
  context: CharacterContext
): ActionAvailability {
  return availabilityForIndex(action, buildGrantIndex(draft, derived, context));
}

/** Filter the compendium action list down to what the character can use. */
export function filterAvailableActions(
  actions: readonly ActionRef[],
  draft: CharacterDraft,
  derived: DerivedCharacter,
  context: CharacterContext
): ActionRef[] {
  const index = buildGrantIndex(draft, derived, context);
  return actions.filter((action) => availabilityForIndex(action, index).available);
}

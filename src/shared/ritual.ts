import type { RitualData } from "./types";

/**
 * Ritual descriptions usually name the primary check's skill in the form
 * "Primary Check Arcana (expert)". Structured compendium ritual data carries
 * the same text without the label. The sheet uses it to preselect a skill; the
 * GM still sets the final DC and adjudicates secondary casters.
 */
const RITUAL_SKILLS = [
  "acrobatics",
  "arcana",
  "athletics",
  "crafting",
  "deception",
  "diplomacy",
  "intimidation",
  "medicine",
  "nature",
  "occultism",
  "performance",
  "religion",
  "society",
  "stealth",
  "survival",
  "thievery",
] as const;

const RITUAL_SKILL_SET = new Set<string>(RITUAL_SKILLS);

/** Perception can be a ritual primary check in newer rituals. */
const RITUAL_CHECK_SET = new Set<string>([...RITUAL_SKILLS, "perception"]);

/** Generic words that can precede "Lore" without naming a custom skill. */
const LORE_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "any",
  "one",
  "specific",
  "appropriate",
  "chosen",
  "related",
  "relevant",
]);

export interface RitualPrimaryCheck {
  /** The primary-check text as printed, without the "Primary Check" label. */
  text: string;
  /** Known skills mentioned by the check, in printed order. */
  skills: string[];
  /** Proficiency named in parentheses, if any. */
  proficiency: string | null;
  /** True when this came from structured compendium data. */
  structured: boolean;
}

function primaryText(description: string): string | null {
  const text = String(description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(/Primary Check\s+([^.;]+)/i);
  return match ? match[1].trim() : null;
}

function skillsIn(text: string): string[] {
  const found: Array<{ index: number; skill: string }> = [];
  for (const skill of RITUAL_CHECK_SET) {
    const match = new RegExp(`\\b${skill}\\b`, "i").exec(text);
    if (match) found.push({ index: match.index, skill });
  }
  // Lore checks name a custom Lore skill, for example "Cooking Lore". Require
  // a capitalized proper name so generic phrases like "a Lore skill" or "any
  // Lore" do not become fake skills.
  for (const match of text.matchAll(/\b([A-Z][A-Za-z'’-]*(?:\s+[A-Z][A-Za-z'’-]*)?)\s+Lore\b/g)) {
    const name = `${match[1]!.trim().toLowerCase()} lore`;
    if (LORE_STOPWORDS.has(name.split(/\s+/)[0]!)) continue;
    if (!found.some((entry) => entry.skill === name)) {
      found.push({ index: match.index ?? 0, skill: name });
    }
  }
  return found
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.skill)
    .filter((skill, index, all) => all.indexOf(skill) === index);
}

function proficiencyIn(text: string): string | null {
  const match = text.match(/\((trained|expert|master|legendary|mythic)\b/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Resolve a ritual's primary check from structured data first, then from the
 * prose fallback used by older or incomplete entries.
 */
export function ritualPrimaryCheckInfo(
  description: string,
  data?: Pick<RitualData, "primaryCheck"> | null
): RitualPrimaryCheck | null {
  const structuredText = String(data?.primaryCheck ?? "").trim();
  const text = structuredText || primaryText(description);
  if (!text) return null;
  // Generated descriptions sometimes contain prose after "Primary Check"
  // (for example "Primary Check to cast..."). Only treat a known skill as a
  // usable automation hint.
  const skills = skillsIn(text).filter(
    (skill) => RITUAL_CHECK_SET.has(skill) || skill.endsWith(" lore")
  );
  if (!skills.length) return null;
  return {
    text,
    skills,
    proficiency: proficiencyIn(text),
    structured: Boolean(structuredText),
  };
}

export function ritualPrimarySkillNames(
  description: string,
  data?: Pick<RitualData, "primaryCheck"> | null
): string[] {
  return ritualPrimaryCheckInfo(description, data)?.skills ?? [];
}

export function ritualPrimarySkillName(
  description: string,
  data?: Pick<RitualData, "primaryCheck"> | null
): string | null {
  return ritualPrimarySkillNames(description, data)[0] ?? null;
}

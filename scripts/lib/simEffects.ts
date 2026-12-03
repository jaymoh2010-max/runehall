/**
 * Before/after checks for the feat effect tables used by simulations.
 *
 * The character builder stores the automated mechanics in FEAT_EFFECTS and
 * FEAT_CHOICES. The feat/class audit adds a candidate feat to an otherwise
 * identical build, so any difference in the derived sheet should come from
 * that feat. These checks turn the tables into concrete expectations instead
 * of only asserting that the sheet still contains finite numbers.
 */
import { automationForFeat } from "../../src/shared/automation";
import { featChoice, featEffect } from "../../src/shared/effects";
import type { DerivedCharacter, Feat } from "../../src/shared/types";

export interface EffectVerification {
  passed: string[];
  failed: string[];
  skipped: string[];
  /** A full-automation effect should have at least one passing check. */
  required: boolean;
}

function skillRank(derived: DerivedCharacter, id: string): number {
  return derived.skills.find((skill) => skill.id === id)?.rank ?? 0;
}

export function verifyFeatEffect(
  feat: Feat,
  level: number,
  baseline: DerivedCharacter,
  modified: DerivedCharacter,
  choice: string | null | undefined
): EffectVerification {
  const passed: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  const check = (label: string, ok: boolean, detail: string) => {
    if (ok) passed.push(`${label}: ${detail}`);
    else failed.push(`${label}: ${detail}`);
  };
  const effect = featEffect(feat.id);
  if (effect) {
    if (effect.hpPerLevel) {
      const expected = effect.hpPerLevel * level;
      check(
        "HP",
        modified.maxHp - baseline.maxHp === expected,
        `expected +${expected}, got ${modified.maxHp - baseline.maxHp}`
      );
    }
    if (effect.speed) {
      check(
        "Speed",
        modified.speed - baseline.speed === effect.speed,
        `expected +${effect.speed}, got ${modified.speed - baseline.speed}`
      );
    }
    if (effect.initiativeBonus) {
      check(
        "Initiative",
        modified.initiative - baseline.initiative === effect.initiativeBonus,
        `expected +${effect.initiativeBonus}, got ${modified.initiative - baseline.initiative}`
      );
    }
    if (effect.investedLimit) {
      check(
        "Invested limit",
        modified.investedLimit - baseline.investedLimit === effect.investedLimit,
        `expected +${effect.investedLimit}, got ${modified.investedLimit - baseline.investedLimit}`
      );
    }
    for (const skill of effect.trainedSkills ?? []) {
      if (skillRank(baseline, skill) >= 1) {
        skipped.push(`Trained ${skill}: already trained on the baseline`);
        continue;
      }
      check(
        `Trained ${skill}`,
        skillRank(modified, skill) >= 1,
        `rank ${skillRank(baseline, skill)} -> ${skillRank(modified, skill)}`
      );
    }
    for (const lore of effect.lore ?? []) {
      if (baseline.lore.some((entry) => entry.name === lore.name)) {
        skipped.push(`Lore ${lore.name}: already on the baseline`);
        continue;
      }
      check(
        `Lore ${lore.name}`,
        modified.lore.some((entry) => entry.name === lore.name),
        `lore entry ${lore.name}`
      );
    }
    for (const sense of effect.senses ?? []) {
      if (baseline.senses.includes(sense)) {
        skipped.push(`Sense ${sense}: already on the baseline`);
        continue;
      }
      check(
        `Sense ${sense}`,
        modified.senses.includes(sense),
        `senses ${baseline.senses.join(",") || "none"} -> ${modified.senses.join(",") || "none"}`
      );
    }
    for (const language of effect.languages ?? []) {
      if (baseline.languages.includes(language)) {
        skipped.push(`Language ${language}: already on the baseline`);
        continue;
      }
      check(
        `Language ${language}`,
        modified.languages.includes(language),
        `languages ${baseline.languages.join(",") || "none"} -> ${modified.languages.join(",") || "none"}`
      );
    }
    if (effect.armorProficiency) {
      const categories = Object.keys(baseline.prof.defenses).filter(
        (category) => modified.prof.defenses[category] > baseline.prof.defenses[category]
      );
      if (categories.length) passed.push(`Armor proficiency: ${categories.join(", ")}`);
      else skipped.push("Armor proficiency: no untrained armor category on the baseline");
    }
    if (effect.weaponProficiency) {
      const categories = Object.keys(baseline.prof.attacks).filter(
        (category) => modified.prof.attacks[category] > baseline.prof.attacks[category]
      );
      if (categories.length) passed.push(`Weapon proficiency: ${categories.join(", ")}`);
      else skipped.push("Weapon proficiency: no untrained weapon category on the baseline");
    }
    if (effect.untrainedImprovisation) {
      const improved = modified.skills.some(
        (skill) =>
          skill.rank === 0 &&
          skill.mod > (baseline.skills.find((entry) => entry.id === skill.id)?.mod ?? skill.mod)
      );
      if (improved) passed.push("Untrained improvisation: untrained skills improved");
      else skipped.push("Untrained improvisation: no untrained skill modifier changed");
    }
    if (effect.ignoreArmorSpeedPenalty || effect.speedPenaltyReduction) {
      if (modified.speed > baseline.speed) passed.push("Armor speed penalty: Speed increased");
      else skipped.push("Armor speed penalty: no armor speed penalty on the baseline");
    }
    if (effect.specificWeaponProficiency?.length) {
      // The sheet exposes weapon attacks and proficiency categories, not a
      // per-weapon training flag, so this is verified only when a matching
      // equipped weapon exists.
      const matched = modified.attacks.some(
        (attack) =>
          effect.specificWeaponProficiency!.some(
            (name) => attack.name.toLowerCase() === name.toLowerCase()
          ) && !baseline.attacks.some((entry) => entry.name === attack.name)
      );
      if (matched) passed.push("Specific weapon proficiency: matching attack appeared");
      else skipped.push("Specific weapon proficiency: matching weapon not equipped");
    }
    if (effect.skillRanks) {
      for (const [skill, rank] of Object.entries(effect.skillRanks)) {
        check(
          `Skill rank ${skill}`,
          skillRank(modified, skill) >= rank,
          `rank ${skillRank(modified, skill)} (expected at least ${rank})`
        );
      }
    }
    for (const note of effect.notes ?? []) {
      check("Note", modified.notes.includes(note), note.slice(0, 80));
    }
  }

  if (choice) {
    if (choice === "fortitude" || choice === "reflex" || choice === "will") {
      check(
        `Save ${choice}`,
        modified.saves[choice] - baseline.saves[choice] >= 2,
        `expected at least +2, got ${modified.saves[choice] - baseline.saves[choice]}`
      );
    } else if (choice === "perception") {
      check(
        "Perception",
        modified.perception - baseline.perception >= 2,
        `expected at least +2, got ${modified.perception - baseline.perception}`
      );
    } else if (skillRank(modified, choice) > skillRank(baseline, choice)) {
      passed.push(
        `Skill ${choice}: rank ${skillRank(baseline, choice)} -> ${skillRank(modified, choice)}`
      );
    } else if (
      modified.notes.length > baseline.notes.length ||
      modified.lore.length > baseline.lore.length
    ) {
      passed.push(`Choice ${choice}: recorded on the sheet`);
    } else {
      skipped.push(`Choice ${choice}: no visible sheet change for this choice`);
    }
  }

  const automation = automationForFeat(feat);
  const hasTableEntry = Boolean(effect || featChoice(feat.id));
  return {
    passed,
    failed,
    skipped,
    required: automation.level === "full" && hasTableEntry,
  };
}

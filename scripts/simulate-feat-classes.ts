#!/usr/bin/env node
/**
 * Exhaustive class-feat compatibility audit.
 *
 * For every remaster class at level 20 and every remaster class feat, this
 * checks whether the feat is class-accessible, whether its prerequisites are
 * known and met, whether it fits a legal class feat slot, and whether the
 * derived sheet actually changes as the feat's automation table promises.
 *
 * Usage:
 *   npm run simulate:feats
 *   npm run simulate:feats -- --report feat-class-report.json
 *   npm run simulate:feats -- --class Fighter --feat Shield\ Block
 *   npm run simulate:feats -- --legacy
 */
import fs from "node:fs";
import path from "node:path";
import { buildSimulatedCharacter } from "./simulate-characters";
import { featChoice, featChoiceOptions, featEffect } from "../src/shared/effects";
import {
  computeCharacter,
  featClassAccess,
  featPrerequisiteStatus,
  featSlotsFor,
  grantedTrainedSkills,
} from "../src/shared/rules";
import { validateFormula } from "../src/shared/dice";
import { contextForDraft } from "../src/server/compendium";
import { activeGrantChoiceGroups } from "../src/shared/classGrantChoices";
import { selectedClassGrants } from "../src/shared/classGrants";
import { isDedicationFeat } from "./lib/simFilters";
import { verifyFeatEffect, type EffectVerification } from "./lib/simEffects";
import {
  SKILLS,
  SKILL_BY_ID,
  type CharacterContext,
  type CharacterDraft,
  type ClassData,
  type Deity,
  type Feat,
  type SkillId,
} from "../src/shared/types";

const projectRoot = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const includeLegacy = args.includes("--legacy");
const classIndex = args.indexOf("--class");
const classFilter = classIndex >= 0 ? args[classIndex + 1]?.toLowerCase() : null;
const featIndex = args.indexOf("--feat");
const featFilter = featIndex >= 0 ? args[featIndex + 1]?.toLowerCase() : null;
const reportIndex = args.indexOf("--report");
const reportPath =
  reportIndex >= 0 && args[reportIndex + 1] ? path.resolve(args[reportIndex + 1]) : null;

const read = <T>(file: string): T[] =>
  JSON.parse(fs.readFileSync(path.join(projectRoot, "data", "compendium", file), "utf8")) as T[];

const classes = read<ClassData>("classes.json").filter((entry) => entry.remaster);
const allFeats = read<Feat>("feats.json");
const feats = allFeats.filter(
  (entry) => (includeLegacy || entry.remaster) && entry.category === "class"
);
const selectedClasses = classFilter
  ? classes.filter((entry) => entry.name.toLowerCase() === classFilter)
  : classes;
const selectedFeats = featFilter
  ? feats.filter((entry) => entry.name.toLowerCase() === featFilter)
  : feats;

interface Failure {
  className: string;
  featName: string;
  featId: string;
  kind: "baseline" | "validation" | "computation" | "missing" | "effect";
  reason: string;
}

interface ClassStats {
  tested: number;
  classSkipped: number;
  levelSkipped: number;
  prerequisiteSkipped: number;
  prerequisiteUnknown: number;
  dedicationSkipped: number;
  slotSkipped: number;
  effectPassed: number;
  effectFailed: number;
  effectSkipped: number;
  warnings: number;
  failures: number;
}

const emptyStats = (): ClassStats => ({
  tested: 0,
  classSkipped: 0,
  levelSkipped: 0,
  prerequisiteSkipped: 0,
  prerequisiteUnknown: 0,
  dedicationSkipped: 0,
  slotSkipped: 0,
  effectPassed: 0,
  effectFailed: 0,
  effectSkipped: 0,
  warnings: 0,
  failures: 0,
});

const report = {
  startedAt: new Date().toISOString(),
  finishedAt: "",
  classes: selectedClasses.map((entry) => entry.name),
  classFeatCount: selectedFeats.length,
  combinations: 0,
  tested: 0,
  classSkipped: 0,
  levelSkipped: 0,
  prerequisiteSkipped: 0,
  prerequisiteUnknown: 0,
  dedicationSkipped: 0,
  slotSkipped: 0,
  effectPassed: 0,
  effectFailed: 0,
  effectSkipped: 0,
  effectSamples: { total: 0, tested: 0, skipped: 0, failed: 0, skippedNames: [] as string[] },
  warnings: 0,
  warningGroups: {} as Record<string, number>,
  failures: [] as Failure[],
  perClass: {} as Record<string, ClassStats>,
};

function warningMessages(derived: ReturnType<typeof computeCharacter>): string[] {
  return derived.validation
    .filter((issue) => issue.severity === "warning")
    .map((issue) => issue.message);
}

function numericIssues(derived: ReturnType<typeof computeCharacter>, featName: string): string[] {
  const issues: string[] = [];
  const check = (label: string, value: number | null) => {
    if (value !== null && !Number.isFinite(value)) {
      issues.push(`${featName}: ${label} is not finite (${value})`);
    }
  };
  check("HP", derived.maxHp);
  check("AC", derived.ac);
  check("Speed", derived.speed);
  check("Perception", derived.perception);
  check("Class DC", derived.classDc);
  check("Spell DC", derived.spellDc);
  check("Spell attack", derived.spellAttack);
  for (const [key, value] of Object.entries(derived.abilities)) check(`ability ${key}`, value);
  for (const [key, value] of Object.entries(derived.saves)) check(`save ${key}`, value);
  for (const skill of derived.skills) check(`skill ${skill.name}`, skill.mod);
  for (const lore of derived.lore) check(`lore ${lore.name}`, lore.mod);
  for (const attack of derived.attacks) {
    check(`attack ${attack.name}`, attack.attackBonus);
    if (attack.damageFormula !== "0" && !validateFormula(attack.damageFormula).ok) {
      issues.push(`${featName}: invalid damage formula ${attack.damageFormula}`);
    }
  }
  return issues;
}

function fillChoice(draft: CharacterDraft, context: CharacterContext, feat: Feat): void {
  const choice = featChoice(feat.id);
  if (!choice) return;
  if (choice.kind === "text") {
    draft.featChoices[feat.id] = [
      (choice.placeholder ?? "").replace(/^e\.g\.\s*/i, "").trim() || "Adventuring Lore",
    ];
    return;
  }
  const options = featChoiceOptions(choice, draft, context);
  if (options.length) draft.featChoices[feat.id] = [options[0].id];
}

/** Fill class-grant groups activated by the candidate feat. */
function fillGrantChoices(
  draft: CharacterDraft,
  classData: ClassData,
  deity: Deity | null | undefined
): void {
  const featIds = selectedClassGrants(draft, classData, deity).feats.map((feat) => feat.id);
  for (const group of activeGrantChoiceGroups(draft, classData, deity, featIds)) {
    if (!group.options.length) continue;
    const existing = (draft.grantChoices[group.key] ?? []).filter((id) =>
      group.options.some((option) => option.id === id)
    );
    if (existing.length >= group.count) {
      draft.grantChoices[group.key] = existing.slice(0, group.count);
      continue;
    }
    const remaining = group.options.filter((option) => !existing.includes(option.id));
    draft.grantChoices[group.key] = [
      ...existing,
      ...remaining.slice(0, group.count - existing.length).map((option) => option.id),
    ].slice(0, group.count);
  }
}

/**
 * Keep the chosen-skill count stable when the candidate feat fixes a skill
 * that was previously chosen manually. Only newly fixed skills are replaced,
 * so existing feat prerequisites such as "trained in Deception" stay intact.
 */
function rebalanceSkills(
  draft: CharacterDraft,
  context: CharacterContext,
  baselineFixed: Set<string>
): void {
  const fixed = grantedTrainedSkills(draft, context);
  const newlyFixed = new Set([...fixed].filter((skill) => !baselineFixed.has(skill)));
  if (!newlyFixed.size) return;
  const selected = draft.skills.trained.filter((skill) => SKILL_BY_ID[skill as SkillId]);
  const needed = selected.length;
  const cleaned = selected.filter((skill) => !newlyFixed.has(skill));
  if (cleaned.length === needed) return;
  const pool = SKILLS.map((skill) => skill.id).filter(
    (skill) => !fixed.has(skill) && !cleaned.includes(skill)
  );
  while (cleaned.length < needed && pool.length) cleaned.push(pool.shift()!);
  draft.skills.trained = cleaned;
}

function fail(failure: Failure, stats: ClassStats): void {
  report.failures.push(failure);
  stats.failures++;
}

function runClass(classData: ClassData, index: number): void {
  const className = classData.name;
  const stats = emptyStats();
  report.perClass[className] = stats;

  let build: ReturnType<typeof buildSimulatedCharacter>;
  try {
    build = buildSimulatedCharacter({
      seed: 120_000 + index,
      className,
      level: 20,
      legacy: includeLegacy,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(
      {
        className,
        featName: "(baseline)",
        featId: "",
        kind: "baseline",
        reason: `Could not build the level-20 baseline: ${message}`,
      },
      stats
    );
    return;
  }

  const baselineDraft = build.draft;
  const baselineContext = contextForDraft(baselineDraft);
  const baseline = computeCharacter(baselineDraft, baselineContext);
  const baselineFixed = grantedTrainedSkills(baselineDraft, baselineContext);
  const baselineErrors = baseline.validation.filter((issue) => issue.severity === "error");
  if (baselineErrors.length) {
    fail(
      {
        className,
        featName: "(baseline)",
        featId: "",
        kind: "baseline",
        reason: `Baseline has validation errors: ${baselineErrors
          .map((issue) => issue.message)
          .slice(0, 3)
          .join("; ")}`,
      },
      stats
    );
    return;
  }

  for (const message of warningMessages(baseline)) {
    report.warnings++;
    stats.warnings++;
    report.warningGroups[message] = (report.warningGroups[message] ?? 0) + 1;
  }

  const classSlots = featSlotsFor(classData, baselineDraft.level).filter(
    (slot) => slot.category === "class" && !slot.freeArchetype
  );
  const hasBaselineDedication = baseline.selectedFeats.some((feat) => isDedicationFeat(feat));

  for (const feat of selectedFeats) {
    report.combinations += 1;
    if (feat.level > baselineDraft.level) {
      report.levelSkipped++;
      stats.levelSkipped++;
      continue;
    }
    const access = featClassAccess(feat, baselineContext);
    if (!access.allowed) {
      report.classSkipped++;
      stats.classSkipped++;
      continue;
    }
    if (isDedicationFeat(feat) && hasBaselineDedication) {
      report.dedicationSkipped++;
      stats.dedicationSkipped++;
      continue;
    }
    const prerequisite = featPrerequisiteStatus(feat, baselineDraft, baselineContext, baseline);
    if (prerequisite.status === "unmet") {
      report.prerequisiteSkipped++;
      stats.prerequisiteSkipped++;
      continue;
    }
    if (prerequisite.status === "unknown") {
      report.prerequisiteUnknown++;
      stats.prerequisiteUnknown++;
      continue;
    }
    const candidateSlots = [...classSlots]
      .filter((entry) => entry.level >= feat.level)
      .sort((a, b) => b.level - a.level);
    if (!candidateSlots.length) {
      report.slotSkipped++;
      stats.slotSkipped++;
      continue;
    }

    let candidateBuild: {
      draft: CharacterDraft;
      context: CharacterContext;
      derived: ReturnType<typeof computeCharacter>;
    } | null = null;
    let lastComputationError: string | null = null;
    let lastValidationErrors: string[] = [];
    for (const slot of candidateSlots) {
      const attempt: CharacterDraft = structuredClone(baselineDraft);
      attempt.feats.class[String(slot.level)] = feat.id;
      let attemptContext = contextForDraft(attempt);
      fillChoice(attempt, attemptContext, feat);
      fillGrantChoices(attempt, classData, attemptContext.deity);
      attemptContext = contextForDraft(attempt);
      rebalanceSkills(attempt, attemptContext, baselineFixed);
      let attemptDerived: ReturnType<typeof computeCharacter>;
      try {
        attemptDerived = computeCharacter(attempt, attemptContext);
      } catch (error) {
        lastComputationError = error instanceof Error ? error.message : String(error);
        continue;
      }
      const attemptErrors = attemptDerived.validation.filter((issue) => issue.severity === "error");
      if (attemptErrors.length) {
        lastValidationErrors = attemptErrors.map((issue) => issue.message);
        continue;
      }
      candidateBuild = { draft: attempt, context: attemptContext, derived: attemptDerived };
      break;
    }
    if (!candidateBuild) {
      const prerequisiteNames = new Set(
        feat.prerequisites.map((text) => text.trim().toLowerCase())
      );
      const blockedBySelectedPrerequisite = baseline.selectedFeats.some((selected) =>
        prerequisiteNames.has(selected.name.trim().toLowerCase())
      );
      const missingPrerequisite = lastValidationErrors.some((message) =>
        /prerequisites are not met/i.test(message)
      );
      if (blockedBySelectedPrerequisite && missingPrerequisite) {
        // The only legal slot is already occupied by a feat this candidate
        // depends on. Moving it would invalidate the baseline, so report the
        // slot conflict instead of pretending the feat was covered.
        report.slotSkipped++;
        stats.slotSkipped++;
        continue;
      }
      fail(
        {
          className,
          featName: feat.name,
          featId: feat.id,
          kind: lastComputationError ? "computation" : "validation",
          reason: lastComputationError
            ? `Sheet computation threw: ${lastComputationError}`
            : lastValidationErrors.slice(0, 3).join("; ") ||
              "No legal class feat slot produced a valid sheet.",
        },
        stats
      );
      continue;
    }
    const { draft, context, derived } = candidateBuild;

    for (const message of warningMessages(derived)) {
      report.warnings++;
      stats.warnings++;
      report.warningGroups[message] = (report.warningGroups[message] ?? 0) + 1;
    }
    if (!derived.selectedFeats.some((entry) => entry.id === feat.id)) {
      fail(
        {
          className,
          featName: feat.name,
          featId: feat.id,
          kind: "missing",
          reason: "The selected feat is missing from the derived character sheet.",
        },
        stats
      );
      continue;
    }
    const issues = numericIssues(derived, feat.name);
    for (const note of featEffect(feat.id)?.notes ?? []) {
      if (!derived.notes.includes(note)) {
        issues.push(`${feat.name}: automation note is missing from the sheet.`);
      }
    }
    if (issues.length) {
      fail(
        {
          className,
          featName: feat.name,
          featId: feat.id,
          kind: "validation",
          reason: issues.slice(0, 3).join("; "),
        },
        stats
      );
      continue;
    }

    // Effect check: add the candidate without displacing another baseline feat.
    const alreadySelected = baseline.selectedFeats.some((entry) => entry.id === feat.id);
    if (alreadySelected) {
      report.effectSkipped++;
      stats.effectSkipped++;
    } else {
      const effectDraft: CharacterDraft = structuredClone(baselineDraft);
      effectDraft.feats.extras.push(feat.id);
      let effectContext = contextForDraft(effectDraft);
      fillChoice(effectDraft, effectContext, feat);
      fillGrantChoices(effectDraft, classData, effectContext.deity);
      effectContext = contextForDraft(effectDraft);
      let effectDerived: ReturnType<typeof computeCharacter>;
      try {
        effectDerived = computeCharacter(effectDraft, effectContext);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        fail(
          {
            className,
            featName: feat.name,
            featId: feat.id,
            kind: "effect",
            reason: `Effect check threw: ${message}`,
          },
          stats
        );
        continue;
      }
      const choice = effectDraft.featChoices[feat.id]?.[0] ?? null;
      const verification = verifyFeatEffect(
        feat,
        effectDraft.level,
        baseline,
        effectDerived,
        choice
      );
      report.effectPassed += verification.passed.length;
      report.effectFailed += verification.failed.length;
      report.effectSkipped += verification.skipped.length;
      stats.effectPassed += verification.passed.length;
      stats.effectFailed += verification.failed.length;
      stats.effectSkipped += verification.skipped.length;
      if (verification.failed.length) {
        fail(
          {
            className,
            featName: feat.name,
            featId: feat.id,
            kind: "effect",
            reason: verification.failed.slice(0, 3).join("; "),
          },
          stats
        );
        continue;
      }
      if (verification.required && !verification.passed.length && !verification.skipped.length) {
        fail(
          {
            className,
            featName: feat.name,
            featId: feat.id,
            kind: "effect",
            reason: `Fully automated feat produced no observable sheet change${
              verification.skipped.length ? ` (${verification.skipped.join("; ")})` : ""
            }.`,
          },
          stats
        );
        continue;
      }
    }

    report.tested += 1;
    stats.tested += 1;
  }

  console.log(
    `${className.padEnd(16)} tested ${String(stats.tested).padStart(4)} · class-skip ${String(
      stats.classSkipped
    ).padStart(
      4
    )} · prereq-skip ${String(stats.prerequisiteSkipped).padStart(4)} · unknown ${String(
      stats.prerequisiteUnknown
    ).padStart(
      3
    )} · slot-skip ${String(stats.slotSkipped).padStart(3)} · effects ${stats.effectPassed}/${
      stats.effectFailed
    } · warnings ${stats.warnings} · failures ${stats.failures}`
  );
}

function runEffectSamples(): void {
  const effectFeats = allFeats.filter(
    (feat) =>
      (includeLegacy || feat.remaster) && Boolean(featEffect(feat.id) || featChoice(feat.id))
  );
  report.effectSamples.total = effectFeats.length;
  const baselineSpecs: Array<{
    className: string;
    ancestryName?: string;
    heritageName?: string;
  }> = [
    { className: "Fighter", ancestryName: "Human", heritageName: "Skilled Human" },
    { className: "Fighter", ancestryName: "Elf", heritageName: "Aquatic Elf" },
    { className: "Wizard" },
    { className: "Inventor" },
    { className: "Cleric" },
    { className: "Rogue" },
  ];
  const baselines = baselineSpecs
    .map((spec, index) => {
      try {
        const build = buildSimulatedCharacter({
          seed: 130_000 + index,
          className: spec.className,
          level: 20,
          ancestryName: spec.ancestryName,
          heritageName: spec.heritageName,
        });
        const context = contextForDraft(build.draft);
        return {
          className: spec.className,
          draft: build.draft,
          context,
          derived: computeCharacter(build.draft, context),
        };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  for (const feat of effectFeats) {
    let tested = false;
    let failedSample: {
      className: string;
      verification: EffectVerification;
      choice: string | null;
    } | null = null;
    for (const baseline of baselines) {
      if (feat.category === "class" && !featClassAccess(feat, baseline.context).allowed) continue;
      if (baseline.derived.selectedFeats.some((entry) => entry.id === feat.id)) continue;
      const prerequisite = featPrerequisiteStatus(
        feat,
        baseline.draft,
        baseline.context,
        baseline.derived
      );
      if (prerequisite.status === "unmet") continue;

      const draft: CharacterDraft = structuredClone(baseline.draft);
      draft.feats.extras.push(feat.id);
      let context = contextForDraft(draft);
      fillChoice(draft, context, feat);
      fillGrantChoices(draft, classDataFor(context), context.deity);
      context = contextForDraft(draft);
      let derived: ReturnType<typeof computeCharacter>;
      try {
        derived = computeCharacter(draft, context);
      } catch {
        continue;
      }
      let choice = draft.featChoices[feat.id]?.[0] ?? null;
      let verification = verifyFeatEffect(feat, draft.level, baseline.derived, derived, choice);
      const choiceDefinition = featChoice(feat.id);
      if (
        choiceDefinition &&
        choiceDefinition.kind !== "text" &&
        (verification.failed.length || !verification.passed.length)
      ) {
        for (const option of featChoiceOptions(choiceDefinition, draft, context)) {
          if (option.id === choice) continue;
          const alternative = structuredClone(draft);
          alternative.featChoices[feat.id] = [option.id];
          const alternativeContext = contextForDraft(alternative);
          const alternativeDerived = computeCharacter(alternative, alternativeContext);
          const alternativeCheck = verifyFeatEffect(
            feat,
            alternative.level,
            baseline.derived,
            alternativeDerived,
            option.id
          );
          if (!alternativeCheck.failed.length && alternativeCheck.passed.length) {
            choice = option.id;
            verification = alternativeCheck;
            break;
          }
        }
      }

      const unobservable =
        verification.required && !verification.passed.length && !verification.skipped.length;
      if (verification.failed.length || unobservable) {
        // Another baseline may not already have an identical bonus (for
        // example, a level-7+ Fighter already has +2 circumstance to initiative).
        failedSample ??= { className: baseline.className, verification, choice };
        continue;
      }
      report.effectSamples.tested++;
      report.effectPassed += verification.passed.length;
      report.effectSkipped += verification.skipped.length;
      tested = true;
      break;
    }
    if (!tested) {
      if (failedSample) {
        const { className, verification, choice } = failedSample;
        report.effectSamples.tested++;
        report.effectFailed += verification.failed.length;
        report.effectSkipped += verification.skipped.length;
        report.effectSamples.failed++;
        report.failures.push({
          className: `(effect sample: ${className})`,
          featName: feat.name,
          featId: feat.id,
          kind: "effect",
          reason: verification.failed.length
            ? verification.failed.slice(0, 3).join("; ")
            : `Fully automated feat produced no observable sheet change (choice ${choice ?? "none"}).`,
        });
      } else {
        report.effectSamples.skipped++;
        report.effectSamples.skippedNames.push(feat.name);
      }
    }
  }
}

function classDataFor(context: CharacterContext): ClassData {
  if (!context.classData) throw new Error("Effect sample baseline has no class");
  return context.classData;
}

const started = Date.now();
for (let index = 0; index < selectedClasses.length; index += 1) {
  runClass(selectedClasses[index], index);
}
runEffectSamples();
report.finishedAt = new Date().toISOString();

console.log(
  `\nClass-feat combinations: ${report.combinations}; tested ${report.tested}; class-skipped ${report.classSkipped}; level-skipped ${report.levelSkipped}; prerequisite-skipped ${report.prerequisiteSkipped}; prerequisite-unknown ${report.prerequisiteUnknown}; dedication-skipped ${report.dedicationSkipped}; slot-skipped ${report.slotSkipped}; failures ${report.failures.length}.`
);
console.log(
  `Effect checks: ${report.effectPassed} passed; ${report.effectFailed} failed; ${report.effectSkipped} skipped. Warnings: ${report.warnings} in ${Object.keys(report.warningGroups).length} groups.`
);
console.log(
  `Automated effect samples: ${report.effectSamples.tested}/${report.effectSamples.total} tested; ${report.effectSamples.skipped} skipped; ${report.effectSamples.failed} failed.`
);
console.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)}s.`);
if (report.warnings) {
  console.log("\nWarnings:");
  for (const [message, count] of Object.entries(report.warningGroups)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)) {
    console.log(`  ${count}x ${message}`);
  }
}
if (report.failures.length) {
  console.log("\nFailures:");
  for (const failure of report.failures.slice(0, 30)) {
    console.log(
      `  ${failure.className} · ${failure.featName} [${failure.kind}]: ${failure.reason}`
    );
  }
}

if (reportPath) {
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Report written to ${reportPath}`);
}
if (report.failures.length) process.exitCode = 1;

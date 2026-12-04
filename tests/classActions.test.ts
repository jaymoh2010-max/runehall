import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contextForDraft } from "../src/server/compendium";
import { classActionsFor } from "../src/shared/classActions";
import { computeCharacter, emptyCharacterDraft } from "../src/shared/rules";
import type { CharacterDraft, ClassData } from "../src/shared/types";

const classes = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "classes.json"), "utf8")
) as ClassData[];

function build(className: string, level: number) {
  const classData = classes.find((entry) => entry.name === className)!;
  const draft = emptyCharacterDraft(`Test ${className}`);
  draft.classId = classData.id;
  draft.level = level;
  draft.keyAbility = classData.keyAbility[0] ?? "str";
  return { classData, draft };
}

function actionsFor(draft: CharacterDraft) {
  const context = contextForDraft(draft);
  const derived = computeCharacter(draft, context);
  return classActionsFor(draft, derived, context.classData);
}

function implementGroup(classData: ClassData) {
  return classData.choiceGroups.find((group) =>
    group.options.some((option) => option.name === "Wand")
  )!;
}

describe("rollable class actions", () => {
  it("scales Fling Magic from the remastered wand implement", () => {
    const { classData, draft } = build("Thaumaturge", 9);
    const group = implementGroup(classData);
    const wand = group.options.find((option) => option.name === "Wand")!;
    draft.classChoices[group.key] = [wand.id];

    const fling = actionsFor(draft).find((action) => action.name === "Fling Magic");
    expect(fling).toBeTruthy();
    expect(fling!.summary).toContain("120 ft.");
    expect(fling!.damage.map((entry) => entry.formula)).toEqual(["7d4", "7d6", "7d4+9"]);
  });

  it("does not grant Fling Magic without the wand implement", () => {
    const { classData, draft } = build("Thaumaturge", 9);
    const group = implementGroup(classData);
    const amulet = group.options.find((option) => option.name === "Amulet")!;
    draft.classChoices[group.key] = [amulet.id];

    expect(actionsFor(draft).some((action) => action.name === "Fling Magic")).toBe(false);
  });

  it("scales Explode by inventor level", () => {
    const levelOne = actionsFor(build("Inventor", 1).draft).find(
      (action) => action.name === "Explode"
    );
    const levelFour = actionsFor(build("Inventor", 4).draft).find(
      (action) => action.name === "Explode"
    );

    expect(levelOne!.damage[0].formula).toBe("2d6");
    expect(levelFour!.damage[0].formula).toBe("4d6");
  });

  it("adds Extract Element and an attackable Elemental Blast for kineticists", () => {
    const { classData, draft } = build("Kineticist", 5);
    const gateGroup = classData.choiceGroups.find((group) =>
      group.options.some((option) => option.name === "Fire Gate")
    )!;
    const fire = gateGroup.options.find((option) => option.name === "Fire Gate")!;
    draft.classChoices[gateGroup.key] = [fire.id];

    const actions = actionsFor(draft);
    const extract = actions.find((action) => action.name === "Extract Element");
    const blast = actions.find((action) => action.name === "Elemental Blast");

    expect(extract!.damage[0]).toMatchObject({ formula: "3d4", type: "untyped" });
    expect(blast!.attack).toBeTruthy();
    expect(blast!.damage).toEqual(
      expect.arrayContaining([expect.objectContaining({ formula: "2d6", type: "fire" })])
    );
  });
});

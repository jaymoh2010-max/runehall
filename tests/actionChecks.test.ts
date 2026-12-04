import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { actionSkillChecks } from "../src/shared/actionChecks";
import { SKILLS, type ActionRef } from "../src/shared/types";

const actions = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "actions.json"), "utf8")
) as ActionRef[];
const actionByName = new Map(actions.map((action) => [action.name, action]));

function checksFor(name: string) {
  return actionSkillChecks(actionByName.get(name)!).map((check) => check.skill);
}

describe("action skill checks", () => {
  it("maps core skill actions to their printed skills", () => {
    expect(checksFor("Long Jump")).toEqual(["athletics"]);
    expect(checksFor("Balance")).toEqual(["acrobatics"]);
    expect(checksFor("Demoralize")).toEqual(["intimidation"]);
    expect(checksFor("Pick a Lock")).toEqual(["thievery"]);
    expect(checksFor("Track")).toEqual(["survival"]);
    expect(checksFor("Overdrive")).toEqual(["crafting"]);
    expect(actionSkillChecks(actionByName.get("Wind Them Up")!)[0].modifier).toBe(-5);
  });

  it("offers each option for actions that allow a choice", () => {
    expect(checksFor("Escape")).toEqual(["acrobatics", "athletics"]);
    expect(checksFor("Subsist")).toEqual(["society", "survival"]);
    expect(checksFor("Grim Swagger")).toEqual(["deception", "intimidation"]);
    expect(checksFor("Board")).toEqual(["acrobatics", "athletics"]);
    expect(checksFor("Devour Ambient Magic")).toEqual(["arcana", "nature"]);
  });

  it("uses Perception for Perception-based actions", () => {
    expect(checksFor("Seek")).toEqual(["perception"]);
    expect(checksFor("Sense Motive")).toEqual(["perception"]);
    expect(actionSkillChecks(actionByName.get("Seek")!)[0].name).toBe("Perception");
  });

  it("does not guess when the player must choose an open-ended skill", () => {
    for (const name of [
      "Recall Knowledge",
      "Decipher Writing",
      "Identify Magic",
      "Learn a Spell",
      "Earn Income",
    ]) {
      expect(checksFor(name), name).toEqual([]);
    }
  });

  it("does not treat negated or incidental text as a check", () => {
    for (const name of ["Stride", "Quick Alchemy", "Quick Tincture", "Pursue a Lead"]) {
      expect(checksFor(name), name).toEqual([]);
    }
  });

  it("only returns valid, deduplicated skills", () => {
    const valid = new Set<string>([...SKILLS.map((entry) => entry.id), "perception"]);
    for (const action of actions) {
      const checks = actionSkillChecks(action);
      const ids = checks.map((check) => check.skill);
      expect(ids.length, action.name).toBeLessThanOrEqual(2);
      expect(new Set(ids).size, action.name).toBe(ids.length);
      for (const check of checks) {
        expect(valid.has(check.skill), `${action.name}: ${check.skill}`).toBe(true);
        expect(check.name.length, action.name).toBeGreaterThan(0);
      }
    }
  });
});

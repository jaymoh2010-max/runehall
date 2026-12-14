import { describe, expect, it } from "vitest";
import { firstRunComplete, firstRunSteps } from "../src/client/firstRun";

describe("first-run checklist", () => {
  it("marks a fresh campaign incomplete", () => {
    const steps = firstRunSteps({
      playerCount: 0,
      characterCount: 0,
      scenes: [{ name: "The First Step", imageUrl: null }],
      journalCount: 0,
      sessionSummaryCount: 0,
    });
    expect(steps).toHaveLength(4);
    expect(steps.every((step) => !step.done)).toBe(true);
    expect(firstRunComplete(steps)).toBe(false);
  });

  it("completes invite, character, mapped scene, and journal steps", () => {
    const steps = firstRunSteps({
      playerCount: 2,
      characterCount: 1,
      scenes: [{ name: "The First Step", imageUrl: "/uploads/map.png" }],
      journalCount: 0,
      sessionSummaryCount: 1,
    });
    expect(steps.map((step) => step.done)).toEqual([true, true, true, true]);
    expect(firstRunComplete(steps)).toBe(true);
  });

  it("counts an extra named scene even without an uploaded map", () => {
    const steps = firstRunSteps({
      playerCount: 1,
      characterCount: 1,
      scenes: [
        { name: "The First Step", imageUrl: null },
        { name: "Gloomwater Cavern", imageUrl: null },
      ],
      journalCount: 1,
      sessionSummaryCount: 0,
    });
    expect(steps.find((step) => step.id === "table")?.done).toBe(true);
    expect(steps.find((step) => step.id === "journal")?.done).toBe(true);
  });
});

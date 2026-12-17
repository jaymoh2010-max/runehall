import { describe, expect, it } from "vitest";
import { normalizeCharacterDraft } from "../src/shared/rules";

describe("companion workspace draft normalization", () => {
  it("keeps companion commands and clamps hp, level, and ac", () => {
    const draft = normalizeCharacterDraft({
      name: "Hero",
      companions: [
        {
          id: "comp_wolf",
          name: "Wolf",
          kind: "animal",
          level: 99,
          hpMax: 30,
          hpCurrent: 45,
          ac: 17,
          monsterId: "mon:wolf",
          commands: "Strike\nDefend\nFetch",
          notes: "Manual advancement",
        },
        { hpMax: 8, hpCurrent: 2, kind: "bogus", level: 1, commands: 123 },
      ],
    });
    expect(draft.companions).toHaveLength(1);
    expect(draft.companions[0]).toMatchObject({
      id: "comp_wolf",
      name: "Wolf",
      kind: "animal",
      level: 20,
      hpMax: 30,
      hpCurrent: 30,
      ac: 17,
      monsterId: "mon:wolf",
      commands: "Strike\nDefend\nFetch",
      notes: "Manual advancement",
    });
  });
});

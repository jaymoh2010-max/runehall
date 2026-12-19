import { describe, expect, it } from "vitest";
import { actionCostGlyphs } from "../src/shared/actionCost";
import {
  tokenFootprintCells,
  tokenVisibleInFog,
} from "../src/client/components/table/tokenFogVisibility";
import {
  addFlatModifier,
  adjustDcLabel,
  conditionLabels,
  formatActionCost,
  monsterConditionPenalties,
} from "../src/client/components/table/monsterActionText";
import {
  MAX_QUEUED_ROLL_REVEALS,
  dieKeptFlags,
  enqueueRollReveal,
  formatRollLabel,
} from "../src/client/components/table/rollHelpers";
import { defaultSecretRolls } from "../src/client/components/table/tokenPanelDefaults";
import {
  TOKEN_SIZE_MAX,
  TOKEN_SIZE_MIN,
  tokenSizeFromPointer,
} from "../src/client/components/table/tokenResize";
import type { DiceTerm, Scene, Token } from "../src/shared/types";

const scene = (overrides: Partial<Scene> = {}): Scene =>
  ({
    id: "scene-1",
    campaignId: "campaign-1",
    name: "Crypt",
    imageUrl: null,
    thumbnailUrl: null,
    width: 700,
    height: 700,
    gridSize: 70,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogEnabled: true,
    revealed: [],
    templates: [],
    walls: [],
    losEnabled: false,
    wallCollision: false,
    ambientLight: "bright",
    visionScope: "shared",
    props: [],
    drawings: [],
    propCollision: false,
    visible: true,
    sortOrder: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }) as Scene;

const token = (overrides: Partial<Token> = {}): Token =>
  ({
    id: "token-1",
    sceneId: "scene-1",
    name: "Goblin",
    imageUrl: null,
    characterId: null,
    ownerId: null,
    x: 35,
    y: 35,
    size: 1,
    visionRadius: 60,
    lightRadius: 0,
    lightColor: "#ffffff",
    visionMode: "normal",
    color: "#b06767",
    hpCurrent: 10,
    hpMax: 10,
    ac: 15,
    conditions: [],
    turnEffects: {
      fastHealing: 0,
      fastHealingActive: true,
      fastHealingNote: "",
      regeneration: 0,
      regenerationActive: true,
      regenerationNote: "",
      regenerationDeactivatedBy: [],
      persistentDamage: [],
    },
    hidden: false,
    locked: false,
    sortOrder: 0,
    ...overrides,
  }) as Token;

describe("fog token interaction", () => {
  it("allows every token when fog is disabled", () => {
    expect(tokenVisibleInFog(scene({ fogEnabled: false }), token())).toBe(true);
  });

  it("hides a token whose footprint is unrevealed", () => {
    expect(tokenVisibleInFog(scene(), token())).toBe(false);
    expect(tokenVisibleInFog(scene({ revealed: ["0,0"] }), token())).toBe(true);
  });

  it("checks every cell of a large token footprint", () => {
    const large = token({ x: 105, y: 105, size: 2 });
    expect(tokenFootprintCells(scene(), large)).toEqual([
      "0,0",
      "0,1",
      "0,2",
      "1,0",
      "1,1",
      "1,2",
      "2,0",
      "2,1",
      "2,2",
    ]);
    expect(tokenVisibleInFog(scene({ revealed: ["1,1"] }), large)).toBe(true);
    expect(tokenVisibleInFog(scene({ revealed: ["2,2"] }), large)).toBe(true);
    expect(tokenVisibleInFog(scene({ revealed: ["5,5"] }), large)).toBe(false);
  });

  it("accounts for grid offsets", () => {
    const snapped = token({ x: 65, y: 65 });
    const offset = scene({ gridOffsetX: 30, gridOffsetY: 30 });
    expect(tokenFootprintCells(offset, snapped)).toEqual(["0,0"]);
    expect(tokenVisibleInFog(offset, snapped)).toBe(false);
    expect(tokenVisibleInFog(scene({ gridOffsetX: 30, revealed: ["0,0"] }), snapped)).toBe(true);
  });
});

describe("action cost icons", () => {
  it("turns action counts, ranges, reactions, and free actions into icon parts", () => {
    expect(actionCostGlyphs("2 actions")).toEqual([{ kind: "actions", count: 2 }]);
    expect(actionCostGlyphs("1 to 3 actions")).toEqual([
      { kind: "actions", count: 1 },
      { kind: "joiner", text: "–" },
      { kind: "actions", count: 3 },
    ]);
    expect(actionCostGlyphs("1 or 2 actions")[1]).toEqual({ kind: "joiner", text: "/" });
    expect(actionCostGlyphs("Reaction")).toEqual([{ kind: "reaction" }]);
    expect(actionCostGlyphs("Free action")).toEqual([{ kind: "free" }]);
    expect(actionCostGlyphs("Reaction or 1 action")).toEqual([
      { kind: "reaction" },
      { kind: "joiner", text: "/" },
      { kind: "actions", count: 1 },
    ]);
  });

  it("leaves durations, passives, and unusual counts as text only", () => {
    expect(actionCostGlyphs("1 minute")).toEqual([]);
    expect(actionCostGlyphs("Passive")).toEqual([]);
    expect(actionCostGlyphs("Ability")).toEqual([]);
    expect(actionCostGlyphs("4 actions")).toEqual([]);
  });
});

describe("monster action cost text", () => {
  it("formats numeric, ranged, and glyph action counts", () => {
    expect(formatActionCost(1)).toBe("1 action");
    expect(formatActionCost(2)).toBe("2 actions");
    expect(formatActionCost("3")).toBe("3 actions");
    expect(formatActionCost("1 to 3")).toBe("1 to 3 actions");
    expect(formatActionCost("1 or 2")).toBe("1 or 2 actions");
    expect(formatActionCost("1-3")).toBe("1 to 3 actions");
    expect(formatActionCost("◆")).toBe("1 action");
    expect(formatActionCost("◆◆")).toBe("2 actions");
    expect(formatActionCost("◆ or ◆◆")).toBe("1 or 2 actions");
    expect(formatActionCost("2 actions")).toBe("2 actions");
    expect(formatActionCost("1 or 2 actions")).toBe("1 or 2 actions");
  });

  it("keeps durations readable and handles action types", () => {
    expect(formatActionCost("1 minute")).toBe("1 minute");
    expect(formatActionCost("10 minutes")).toBe("10 minutes");
    expect(formatActionCost("reaction")).toBe("Reaction");
    expect(formatActionCost("Reaction or 1")).toBe("Reaction or 1 action");
    expect(formatActionCost("passive")).toBe("Passive");
    expect(formatActionCost(null, "reaction")).toBe("Reaction");
    expect(formatActionCost(null, "free")).toBe("Free action");
    expect(formatActionCost(null, "passive")).toBe("Passive");
    expect(formatActionCost(null, null)).toBe("Ability");
  });
});

describe("monster condition modifiers", () => {
  it("applies frightened/sickened to attacks, saves, Perception, and DCs", () => {
    const penalties = monsterConditionPenalties(
      [
        { name: "Frightened", value: 2 },
        { name: "Sickened", value: 1 },
      ],
      5
    );
    expect(penalties.attack).toBe(-2);
    expect(penalties.meleeAttack).toBe(-2);
    expect(penalties.rangedAttack).toBe(-2);
    expect(penalties.perception).toBe(-2);
    expect(penalties.saves).toEqual({ fortitude: -2, reflex: -2, will: -2 });
    expect(penalties.spellAttack).toBe(-2);
    expect(penalties.dc).toBe(-2);
    expect(penalties.labels).toEqual(["Frightened 2", "Sickened 1"]);
  });

  it("applies clumsy, drained, stupefied, prone, and enfeebled", () => {
    const penalties = monsterConditionPenalties(
      [
        { name: "Clumsy", value: 2 },
        { name: "Drained", value: 1 },
        { name: "Stupefied", value: 3 },
        { name: "Prone" },
        { name: "Enfeebled", value: 2 },
      ],
      5
    );
    expect(penalties.saves).toEqual({ fortitude: -1, reflex: -2, will: -3 });
    expect(penalties.attack).toBe(-2);
    expect(penalties.meleeAttack).toBe(-4);
    expect(penalties.rangedAttack).toBe(-4);
    expect(penalties.perception).toBe(-3);
    expect(penalties.spellAttack).toBe(-5);
    expect(penalties.dc).toBe(-3);
    expect(penalties.damage).toBe(-2);
  });

  it("handles imported conditions with values in the name", () => {
    expect(conditionLabels([{ name: "Frightened 2" }, { name: "Sickened", value: 1 }])).toEqual([
      "Frightened 2",
      "Sickened 1",
    ]);
  });

  it("threads flat modifiers into formulas and DC labels", () => {
    expect(addFlatModifier("1d20+9", -2)).toBe("1d20+9-2");
    expect(addFlatModifier("1d6+3", 0)).toBe("1d6+3");
    expect(adjustDcLabel("DC 21 basic Fortitude", -2)).toBe("DC 19 basic Fortitude");
    expect(adjustDcLabel("No save", -2)).toBe("No save");
  });
});

describe("roll presentation helpers", () => {
  it("only appends fortune/misfortune when it changed the formula", () => {
    expect(formatRollLabel("Check", "1d20+5", "advantage")).toBe("Check (fortune)");
    expect(formatRollLabel("Check", "1d20+5", "disadvantage")).toBe("Check (misfortune)");
    expect(formatRollLabel("Check", "2d20kh1+5", "advantage")).toBe("Check");
    expect(formatRollLabel("Damage", "2d6", "disadvantage")).toBe("Damage");
    expect(formatRollLabel("Check", "1d20+5", "normal")).toBe("Check");
  });

  it("marks dropped dice, including duplicate values", () => {
    const term: DiceTerm = {
      type: "dice",
      count: 2,
      sides: 20,
      results: [12, 12],
      kept: [12],
      subtotal: 12,
    };
    expect(dieKeptFlags(term)).toEqual([true, false]);
    expect(dieKeptFlags({ ...term, results: [12, 7], kept: [7], subtotal: 7 })).toEqual([
      false,
      true,
    ]);
  });

  it("caps the reveal queue and ignores duplicates", () => {
    const first = { id: "a" };
    const second = { id: "b" };
    const third = { id: "c" };
    const fourth = { id: "d" };
    const queue = enqueueRollReveal(enqueueRollReveal([], first), first);
    expect(queue).toEqual([first]);
    const full = enqueueRollReveal(enqueueRollReveal(enqueueRollReveal([], first), second), third);
    expect(full).toHaveLength(MAX_QUEUED_ROLL_REVEALS);
    expect(enqueueRollReveal(full, fourth)).toEqual(full);
  });
});

describe("token panel defaults", () => {
  it("defaults GM, hidden-token, and GM-only-scene rolls to secret", () => {
    expect(defaultSecretRolls(false, false)).toBe(false);
    expect(defaultSecretRolls(false, false, true)).toBe(true);
    expect(defaultSecretRolls(true, false)).toBe(true);
    expect(defaultSecretRolls(false, true)).toBe(true);
    expect(defaultSecretRolls(true, true)).toBe(true);
  });
});

describe("token resize", () => {
  const center = { x: 210, y: 210 };
  const resize = (x: number, y: number) =>
    tokenSizeFromPointer({ pointer: { x, y }, center, gridSize: 70 });

  it("maps the dragged corner to a whole-cell footprint", () => {
    expect(resize(245, 245)).toBe(1);
    expect(resize(280, 245)).toBe(2);
    expect(resize(315, 315)).toBe(3);
    expect(resize(385, 350)).toBe(5);
  });

  it("clamps to the server-supported range", () => {
    expect(resize(210, 210)).toBe(TOKEN_SIZE_MIN);
    expect(resize(10_000, 10_000)).toBe(TOKEN_SIZE_MAX);
    expect(tokenSizeFromPointer({ pointer: { x: 210, y: 210 }, center, gridSize: 0 })).toBe(
      TOKEN_SIZE_MIN
    );
  });
});

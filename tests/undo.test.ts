import { beforeEach, describe, expect, it } from "vitest";
import {
  characterUndoSnapshot,
  clearUndo,
  loadUndo,
  saveUndo,
  type UndoSnapshot,
} from "../src/server/undo";
import type { CharacterRow } from "../src/server/db";

function characterRow(overrides: Partial<CharacterRow> = {}): CharacterRow {
  return {
    id: "char_1",
    user_id: "user_1",
    campaign_id: "campaign_1",
    name: "Hero",
    data: JSON.stringify({ name: "Hero", level: 1 }),
    summary: JSON.stringify({ level: 1 }),
    revision: 3,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

describe("session-local undo slot", () => {
  beforeEach(() => {
    clearUndo("campaign_1");
    clearUndo("campaign_2");
  });

  it("keeps one snapshot per campaign and clears it", () => {
    const snapshot: UndoSnapshot = {
      kind: "scene-activate",
      label: "scene switch",
      fromSceneId: "scene_a",
      toSceneId: "scene_b",
    };
    saveUndo("campaign_1", snapshot);
    expect(loadUndo("campaign_1")).toEqual(snapshot);
    expect(loadUndo("campaign_2")).toBeNull();
    clearUndo("campaign_1");
    expect(loadUndo("campaign_1")).toBeNull();
  });

  it("captures only rows whose revision changed", () => {
    const changed = characterRow({ id: "char_changed", revision: 2 });
    const unchanged = characterRow({ id: "char_unchanged", revision: 5 });
    const snapshot = characterUndoSnapshot(
      [changed, unchanged],
      new Map([
        [changed.id, 3],
        [unchanged.id, 5],
      ]),
      "level grant"
    );
    expect(snapshot?.kind).toBe("characters");
    expect(snapshot?.rows).toHaveLength(1);
    expect(snapshot?.rows[0]).toMatchObject({
      id: "char_changed",
      afterRevision: 3,
    });
  });

  it("does not offer undo when nothing changed", () => {
    const row = characterRow();
    expect(characterUndoSnapshot([row], new Map([[row.id, row.revision]]), "party long rest")).toBe(
      null
    );
  });
});

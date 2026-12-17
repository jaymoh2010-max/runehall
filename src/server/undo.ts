import type { FastifyInstance } from "fastify";
import type { AoeTemplate } from "../shared/templates";
import type { SceneDrawing } from "../shared/types";
import type { CharacterRow, TokenRow } from "./db";

/**
 * One-step, session-local undo for common GM mistakes.
 *
 * Snapshots live in memory only. They are intentionally not a persistent audit
 * log: a server restart clears them, and the next tracked action replaces the
 * previous slot. No schema change is required.
 */

export interface CharacterUndoSnapshot {
  id: string;
  name: string;
  data: string;
  summary: string | null;
  afterRevision: number;
}

export interface TokenMoveRow {
  id: string;
  x: number;
  y: number;
  mountedOnId: string | null;
  hidden: boolean;
}

export interface TokenEffectUndoSnapshot {
  before: TokenRow;
  after: {
    hp_current: number | null;
    conditions: string;
    turn_effects: string;
    updated_at: number;
  };
}

export type UndoSnapshot =
  | {
      kind: "scene-activate";
      label: string;
      fromSceneId: string;
      toSceneId: string;
    }
  | {
      kind: "token-move";
      label: string;
      sceneId: string;
      before: TokenMoveRow[];
      after: TokenMoveRow[];
      createdAt: number;
    }
  | {
      kind: "token-delete";
      label: string;
      sceneId: string;
      tokens: TokenRow[];
      riders: { id: string; mountedOnId: string | null }[];
      initiative: {
        before: string;
        beforeTurnIndex: number;
        after: string;
        afterTurnIndex: number;
      } | null;
    }
  | {
      kind: "drawings";
      label: string;
      sceneId: string;
      drawings: SceneDrawing[];
    }
  | {
      kind: "templates";
      label: string;
      sceneId: string;
      templates: AoeTemplate[];
    }
  | {
      kind: "characters";
      label: string;
      rows: CharacterUndoSnapshot[];
    }
  | {
      kind: "table-effect";
      label: string;
      characters: CharacterUndoSnapshot[];
      tokens: TokenEffectUndoSnapshot[];
    };

const snapshots = new Map<string, UndoSnapshot>();

export function saveUndo(campaignId: string, snapshot: UndoSnapshot): void {
  snapshots.set(campaignId, snapshot);
}

export function loadUndo(campaignId: string): UndoSnapshot | null {
  return snapshots.get(campaignId) ?? null;
}

export function clearUndo(campaignId: string): void {
  snapshots.delete(campaignId);
}

export function clearUndoOffer(app: FastifyInstance, campaignId: string): void {
  snapshots.delete(campaignId);
  app.broadcastCampaign(campaignId, "campaign:undo-available", { label: null }, "gm");
}

export function offerUndo(app: FastifyInstance, campaignId: string, snapshot: UndoSnapshot): void {
  snapshots.set(campaignId, snapshot);
  app.broadcastCampaign(campaignId, "campaign:undo-available", { label: snapshot.label }, "gm");
}

/** Build a character snapshot from rows captured before an action. */
export function characterUndoSnapshot(
  before: CharacterRow[],
  afterRevisions: Map<string, number>,
  label: string
): Extract<UndoSnapshot, { kind: "characters" }> | null {
  const rows: CharacterUndoSnapshot[] = [];
  for (const row of before) {
    const afterRevision = afterRevisions.get(row.id);
    if (afterRevision === undefined || afterRevision === row.revision) continue;
    rows.push({
      id: row.id,
      name: row.name,
      data: row.data,
      summary: row.summary,
      afterRevision,
    });
  }
  return rows.length ? { kind: "characters", label, rows } : null;
}

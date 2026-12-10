import { db } from "./db";
import type { AoeTemplate } from "../shared/templates";
import type { PendingStartChoice } from "../shared/types";

export type TurnUndoKind = "turn" | "round";

export interface TurnUndoTokenSnapshot {
  id: string;
  hpMax: number | null;
  hpCurrent: number | null;
  ac: number | null;
  conditions: string;
  turnEffects: string;
}

export interface TurnUndoCharacterSnapshot {
  id: string;
  tokenId: string;
  data: string;
}

/** A one-step snapshot taken immediately before End turn/End round automation. */
export interface TurnUndoSnapshot {
  createdAt: number;
  kind: TurnUndoKind;
  /** Combatant name for a turn, or "round N" for an end-round advance. */
  label: string;
  round: number;
  turnIndex: number;
  /** Pending start-of-turn choices before the advance, keyed by entry id. */
  pendingStart: Record<string, PendingStartChoice | null>;
  tokens: TurnUndoTokenSnapshot[];
  characters: TurnUndoCharacterSnapshot[];
  /** Area templates that would expire during the round advance. */
  templates: { sceneId: string; templates: AoeTemplate[] }[];
}

export function saveTurnUndo(campaignId: string, snapshot: TurnUndoSnapshot): void {
  db.prepare(
    `INSERT INTO turn_undo (campaign_id, snapshot, created_at) VALUES (?, ?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET
       snapshot = excluded.snapshot,
       created_at = excluded.created_at`
  ).run(campaignId, JSON.stringify(snapshot), snapshot.createdAt);
}

export function loadTurnUndo(campaignId: string): TurnUndoSnapshot | null {
  const row = db.prepare("SELECT snapshot FROM turn_undo WHERE campaign_id = ?").get(campaignId) as
    { snapshot: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.snapshot) as Partial<TurnUndoSnapshot> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (!Number.isFinite(parsed.round) || !Number.isFinite(parsed.turnIndex)) return null;
    if (!Array.isArray(parsed.tokens) || !Array.isArray(parsed.characters)) return null;
    if (!Array.isArray(parsed.templates)) return null;
    if (!parsed.pendingStart || typeof parsed.pendingStart !== "object") return null;
    return {
      createdAt: Number(parsed.createdAt) || 0,
      kind: parsed.kind === "round" ? "round" : "turn",
      label: typeof parsed.label === "string" ? parsed.label : "",
      round: Number(parsed.round),
      turnIndex: Number(parsed.turnIndex),
      pendingStart: parsed.pendingStart as Record<string, PendingStartChoice | null>,
      tokens: parsed.tokens,
      characters: parsed.characters,
      templates: parsed.templates,
    };
  } catch {
    return null;
  }
}

export function clearTurnUndo(campaignId: string): void {
  db.prepare("DELETE FROM turn_undo WHERE campaign_id = ?").run(campaignId);
}

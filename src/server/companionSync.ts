import { contextForCharacter } from "./campaignContext";
import { monsters } from "./compendium";
import { db, type CharacterRow, type TokenRow } from "./db";
import { characterSummary, normalizeCharacterDraft } from "../shared/rules";
import type { CharacterCompanion, CharacterDraft, CharacterSummary } from "../shared/types";
import { now, parseJson } from "./util";

export interface CompanionTokenStats {
  hpMax: number | null;
  hpCurrent: number | null;
  ac: number | null;
  /** Token footprint in grid squares per side, from the linked statblock. */
  size: number;
}

/**
 * Table stats for a companion token. Roster values win; a linked bestiary
 * statblock fills in anything the player left blank, including its size, so
 * a Large summon or mount does not land as a 1x1 token with no HP.
 */
export function companionTokenStats(
  companion: Pick<CharacterCompanion, "hpMax" | "hpCurrent" | "ac" | "monsterId">
): CompanionTokenStats {
  const monster = companion.monsterId
    ? (monsters.find((entry) => entry.id === companion.monsterId) ?? null)
    : null;
  const hpMax = companion.hpMax ?? (monster && monster.hp > 0 ? monster.hp : null);
  const hpCurrent =
    companion.hpCurrent === null
      ? hpMax
      : hpMax === null
        ? companion.hpCurrent
        : Math.min(companion.hpCurrent, hpMax);
  return {
    hpMax,
    hpCurrent,
    ac: companion.ac ?? monster?.ac ?? null,
    size: Math.max(1, Math.min(6, Math.round(monster?.sizeCells ?? 1))),
  };
}

export interface CompanionSheetUpdate {
  /** The owner's character row before the write-back, for undo snapshots. */
  before: CharacterRow;
  character: CharacterRow;
  draft: CharacterDraft;
  summary: CharacterSummary;
  /** Other tokens of the same companion whose HP was brought into step. */
  siblings: TokenRow[];
}

/**
 * Companion tokens (animal companions, familiars, eidolons, summons) mirror a
 * roster entry on their owner's sheet. Sheet saves push the roster HP onto the
 * tokens, so table damage or healing must be written back to the roster or the
 * next unrelated sheet save would silently undo it.
 *
 * Returns null when the token is not a companion, the roster entry is gone,
 * or the roster already matches the token.
 */
export function writeCompanionHpFromToken(
  campaignId: string,
  token: TokenRow,
  options: { updateSiblings?: boolean } = {}
): CompanionSheetUpdate | null {
  if (!token.companion_id || !token.owner_id) return null;
  const rows = db
    .prepare("SELECT * FROM characters WHERE campaign_id = ? AND user_id = ?")
    .all(campaignId, token.owner_id) as CharacterRow[];
  for (const row of rows) {
    const raw = parseJson<{ companions?: unknown }>(row.data, {});
    if (
      !Array.isArray(raw.companions) ||
      !raw.companions.some(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          (entry as { id?: unknown }).id === token.companion_id
      )
    ) {
      continue;
    }
    let draft: CharacterDraft;
    try {
      draft = normalizeCharacterDraft(raw, row.name);
    } catch {
      return null;
    }
    const index = draft.companions.findIndex((entry) => entry.id === token.companion_id);
    if (index < 0) return null;
    const companion = draft.companions[index]!;
    const max = companionTokenStats(companion).hpMax ?? token.hp_max;
    const hp =
      token.hp_current === null
        ? null
        : Math.max(
            0,
            max === null
              ? Math.round(token.hp_current)
              : Math.min(max, Math.round(token.hp_current))
          );
    // A blank roster HP means "at full"; leave it blank while the token is full.
    if (hp === companion.hpCurrent || (companion.hpCurrent === null && hp === max)) return null;
    const companions = [...draft.companions];
    companions[index] = { ...companion, hpCurrent: hp };
    const nextDraft: CharacterDraft = { ...draft, companions };
    const summary = characterSummary(nextDraft, contextForCharacter(row, nextDraft));
    const ts = now();
    db.prepare(
      "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(nextDraft), JSON.stringify(summary), ts, row.id);
    // App-side callers follow up with syncCharacterDraft, which already brings
    // every token of this companion into step and broadcasts it.
    const siblings =
      options.updateSiblings === false
        ? []
        : (db
            .prepare(
              `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
         WHERE s.campaign_id = ? AND t.owner_id = ? AND t.companion_id = ? AND t.id != ?`
            )
            .all(campaignId, token.owner_id, token.companion_id, token.id) as TokenRow[]);
    const updatedSiblings: TokenRow[] = [];
    for (const sibling of siblings) {
      if (sibling.hp_current === hp) continue;
      db.prepare("UPDATE tokens SET hp_current = ?, updated_at = ? WHERE id = ?").run(
        hp,
        ts,
        sibling.id
      );
      const refreshed = db.prepare("SELECT * FROM tokens WHERE id = ?").get(sibling.id) as
        TokenRow | undefined;
      if (refreshed) updatedSiblings.push(refreshed);
    }
    const character = db.prepare("SELECT * FROM characters WHERE id = ?").get(row.id) as
      CharacterRow | undefined;
    return {
      before: row,
      character: character ?? row,
      draft: nextDraft,
      summary,
      siblings: updatedSiblings,
    };
  }
  return null;
}

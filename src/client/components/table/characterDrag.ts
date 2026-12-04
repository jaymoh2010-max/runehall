import type { CharacterRecord, Token } from "../../../shared/types";

export const CHARACTER_DRAG_TYPE = "application/x-runehall-character";

export interface CharacterDragPayload {
  characterId: string;
}

/** The shared token shape used by party placement and drag-to-map. */
export function characterTokenPayload(
  character: CharacterRecord,
  x: number,
  y: number
): Partial<Token> {
  return {
    name: character.name,
    characterId: character.id,
    ownerId: character.userId,
    imageUrl: character.summary?.portraitUrl ?? null,
    x,
    y,
    size: 1,
    color: "#c8a96b",
    hpCurrent: character.summary?.currentHp ?? character.summary?.hp ?? null,
    hpMax: character.summary?.hp ?? null,
    ac: character.summary?.ac ?? null,
    conditions: [],
    hidden: false,
    locked: false,
  };
}

import type { Token } from "./types";

/**
 * Creature defenses belong to the GM. Linked character tokens keep their
 * stats because party HP/AC is part of the shared character sheet; the same
 * applies to companions, familiars, eidolons, and summons linked to a sheet,
 * and to temporary necromancer thralls.
 */
export function canSeeCreatureStats(
  token: Pick<Token, "characterId" | "thrall" | "companionId" | "summoned">,
  isGm: boolean
): boolean {
  return isGm || Boolean(token.characterId || token.companionId || token.thrall || token.summoned);
}

/**
 * Prepare a token payload for a player socket: GM notes are always removed,
 * and creature defenses are stripped unless the token belongs to the party.
 */
export function redactTokenForPlayers(token: Token): Token {
  const shared: Token = { ...token };
  delete shared.gmNotes;
  if (canSeeCreatureStats(token, false)) return shared;
  return { ...shared, hpCurrent: null, hpMax: null, ac: null };
}

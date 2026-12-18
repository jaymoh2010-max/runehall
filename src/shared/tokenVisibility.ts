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

/** Strip creature defenses before a token payload reaches a player socket. */
export function redactTokenForPlayers(token: Token): Token {
  if (canSeeCreatureStats(token, false)) return token;
  return { ...token, hpCurrent: null, hpMax: null, ac: null };
}

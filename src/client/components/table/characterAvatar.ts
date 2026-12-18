import type { CharacterRecord, Token } from "../../../shared/types";

/**
 * Resolve the avatar shown for a party character. Prefer the character's sheet
 * portrait, but fall back to the linked scene token's art so a custom token
 * image (or a character whose portrait lives only on its token) still appears
 * in the party rail, matching the map.
 */
export function characterPartyAvatarUrl(
  character: Pick<CharacterRecord, "summary" | "data">,
  activeToken: Pick<Token, "imageUrl"> | null | undefined
): string | null {
  const portrait = character.summary?.portraitUrl ?? character.data?.portraitUrl ?? null;
  if (portrait?.trim()) return portrait;
  const tokenImage = activeToken?.imageUrl ?? null;
  return tokenImage?.trim() ? tokenImage : null;
}

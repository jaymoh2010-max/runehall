import { describe, expect, it } from "vitest";
import { characterPartyAvatarUrl } from "../src/client/components/table/characterAvatar";
import type { CharacterRecord, Token } from "../src/shared/types";

const character = (
  overrides: Partial<Pick<CharacterRecord, "summary" | "data">> = {}
): Pick<CharacterRecord, "summary" | "data"> => ({
  summary: null,
  data: { portraitUrl: null } as CharacterRecord["data"],
  ...overrides,
});

const token = (imageUrl: string | null): Pick<Token, "imageUrl"> => ({ imageUrl });

describe("party rail character avatars", () => {
  it("uses the sheet portrait when one is available", () => {
    const hero = character({
      summary: { portraitUrl: "/portraits/elf-mage.webp" } as CharacterRecord["summary"],
      data: { portraitUrl: "/portraits/elf-mage.webp" } as CharacterRecord["data"],
    });
    expect(characterPartyAvatarUrl(hero, token("/uploads/token-art.png"))).toBe(
      "/portraits/elf-mage.webp"
    );
  });

  it("falls back to the active scene token image when the character has no portrait", () => {
    const hero = character({
      summary: { portraitUrl: null } as CharacterRecord["summary"],
    });
    expect(characterPartyAvatarUrl(hero, token("/uploads/q-character.png"))).toBe(
      "/uploads/q-character.png"
    );
  });

  it("falls back to the draft portrait when the stored summary predates portraits", () => {
    const hero = character({
      summary: {} as CharacterRecord["summary"],
      data: { portraitUrl: "/portraits/orc-warrior.webp" } as CharacterRecord["data"],
    });
    expect(characterPartyAvatarUrl(hero, token("/uploads/token-art.png"))).toBe(
      "/portraits/orc-warrior.webp"
    );
  });

  it("returns null when neither a portrait nor a token image exists", () => {
    expect(characterPartyAvatarUrl(character(), token(null))).toBeNull();
    expect(characterPartyAvatarUrl(character(), token("   "))).toBeNull();
    expect(characterPartyAvatarUrl(character(), null)).toBeNull();
  });
});

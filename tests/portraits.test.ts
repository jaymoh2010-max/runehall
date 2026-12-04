import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN_PORTRAITS, builtinPortraitUrl } from "../src/shared/portraits";

describe("built-in portraits", () => {
  it("has unique, licensed portrait files", () => {
    expect(new Set(BUILTIN_PORTRAITS.map((portrait) => portrait.id)).size).toBe(
      BUILTIN_PORTRAITS.length
    );
    expect(BUILTIN_PORTRAITS.length).toBe(32);
    for (const portrait of BUILTIN_PORTRAITS) {
      expect(portrait.url.startsWith("/portraits/"), portrait.id).toBe(true);
      expect(fs.existsSync(`public${portrait.url}`), portrait.url).toBe(true);
      expect(portrait.name, portrait.id).toBeTruthy();
      expect(portrait.credit, portrait.id).toBeTruthy();
      expect(portrait.license, portrait.id).toMatch(/^(Free use \(WarheadDnC\)|CC BY-SA 4\.0)$/);
      expect(portrait.sourceUrl, portrait.id).toMatch(/^https:\/\//);
      expect(portrait.tags.length, portrait.id).toBeGreaterThan(0);
    }
  });

  it("covers nine ancestries and four roles", () => {
    const ancestries = new Set(BUILTIN_PORTRAITS.map((portrait) => portrait.ancestry));
    expect(ancestries).toEqual(
      new Set(["Human", "Elf", "Dwarf", "Gnome", "Goblin", "Halfling", "Leshy", "Orc", "Tiefling"])
    );
    expect(new Set(BUILTIN_PORTRAITS.map((portrait) => portrait.role))).toEqual(
      new Set(["martial", "arcane", "divine", "skill"])
    );
    for (const ancestry of ["Human", "Elf", "Orc"]) {
      expect(
        BUILTIN_PORTRAITS.filter((portrait) => portrait.ancestry === ancestry).length,
        ancestry
      ).toBeGreaterThanOrEqual(6);
    }
  });

  it("resolves portrait URLs", () => {
    expect(builtinPortraitUrl("elf-blade")).toBe("/portraits/elf-blade.webp");
    expect(builtinPortraitUrl("orc-shaman")).toBe("/portraits/orc-shaman.webp");
    expect(builtinPortraitUrl("missing")).toBeNull();
  });

  it("keeps legacy portrait files available for imported characters", () => {
    const legacy = [
      ...Array.from({ length: 25 }, (_, index) => `hewitt-${String(index + 1).padStart(2, "0")}`),
      ...Array.from({ length: 10 }, (_, index) => `flare-${String(index + 1).padStart(2, "0")}`),
    ];
    for (const id of legacy) {
      expect(fs.existsSync(`public/portraits/${id}.webp`), id).toBe(true);
    }
  });
});

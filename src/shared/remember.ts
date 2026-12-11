import { automationForEquipment, automationForFeat, type AutomationLevel } from "./automation";
import type { CharacterContext, CharacterDraft, DerivedCharacter } from "./types";

export type RememberSource = "Feat" | "Item" | "Spell" | "Note";

export interface RememberItem {
  id: string;
  source: RememberSource;
  name: string;
  detail: string;
  href?: string;
  /** Automation level when the item is a feat or piece of equipment. */
  level?: AutomationLevel;
}

function spellDetail(rank: number, actions: string, range: string, duration: string): string {
  const rankLabel = rank > 0 ? `Rank ${rank}` : "Cantrip";
  return [rankLabel, actions || "—", range || "range —", duration || "duration —"].join(" · ");
}

/**
 * Build the sheet's "Remember" rail from the options the character actually
 * selected. The rail is deliberately conservative: it includes feats and items
 * whose mechanics are not fully applied, focus/innate/ritual spells (whose
 * effects are always table-tracked), and the curated manual notes produced by
 * the rules engine.
 */
export function rememberItems(
  draft: CharacterDraft,
  derived: DerivedCharacter,
  context: CharacterContext
): RememberItem[] {
  const items: RememberItem[] = [];
  const seen = new Set<string>();
  const add = (item: RememberItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  for (const feat of derived.selectedFeats) {
    const info = automationForFeat(feat);
    if (info.level === "full" || info.level === "unknown") continue;
    add({
      id: `feat:${feat.id}`,
      source: "Feat",
      name: feat.name,
      detail: info.reason,
      href: `/library/feat/${encodeURIComponent(feat.id)}`,
      level: info.level,
    });
  }

  for (const entry of draft.equipment) {
    if (!entry.equipped && !entry.invested) continue;
    const item = context.equipment[entry.itemId];
    if (!item) continue;
    const info = automationForEquipment(item);
    if (info.level === "full") continue;
    add({
      id: `item:${item.id}`,
      source: "Item",
      name: item.name,
      detail: info.reason,
      href: `/library/equipment/${encodeURIComponent(item.id)}`,
      level: info.level,
    });
  }

  const spellIds = new Set([
    ...draft.spells.focus,
    ...draft.spells.innate,
    ...draft.spells.rituals,
  ]);
  for (const id of spellIds) {
    const spell = context.spells[id];
    if (!spell) continue;
    add({
      id: `spell:${id}`,
      source: "Spell",
      name: spell.name,
      detail: spellDetail(spell.rank, spell.actions, spell.range, spell.duration),
      href: `/library/spell/${encodeURIComponent(id)}`,
    });
  }

  for (const note of derived.notes ?? []) {
    add({
      id: `note:${note}`,
      source: "Note",
      name: "Table reminder",
      detail: note,
    });
  }

  return items;
}

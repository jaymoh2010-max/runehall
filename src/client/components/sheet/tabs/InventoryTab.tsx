import { Link } from "react-router-dom";
import { Minus, Package, Plus, Search } from "lucide-react";
import type {
  CharacterContext,
  CharacterCustomItem,
  CharacterDraft,
  CharacterEquipment,
  CharacterRecord,
  DerivedCharacter,
  Equipment,
  Spell,
} from "../../../../shared/types";
import { currencyToCp } from "../../../../shared/inventory";
import {
  flexibleWandRank,
  isSpellScroll,
  scrollSpellRank,
  specificWandSpell,
  staffSpells,
  wandSpellRank,
} from "../../../../shared/itemSpellcasting";
import { itemUseInfo } from "../../../../shared/itemActivation";
import { runeUsageForTarget } from "../../../../shared/runes";
import { formatCp } from "../../../api";
import { Input } from "../../ui";
import {
  COIN_LABELS,
  parsePurseCoin,
  type ItemCategoryId,
  type ItemSubcategory,
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORIES,
  ITEM_LEVEL_FILTERS,
  equipmentTypeLabel,
} from "../sheetParts";
import type { Dispatch, SetStateAction } from "react";

/* The Inventory tab of the character sheet, split out of CharacterSheetView.tsx. */

export interface InventoryTabProps {
  activateInventoryItem: (item: Equipment) => Promise<void>;
  buyItem: (item: Equipment, mode: "buy" | "grant") => Promise<void>;
  canEdit: boolean;
  cancelPurseEdit: () => void;
  castWandSpell: (
    item: Equipment,
    rank: number,
    spell: Spell,
    options?: { flexible?: boolean }
  ) => Promise<void>;
  changeItemQuantity: (itemId: string, nextQuantity: number) => Promise<void>;
  character: CharacterRecord;
  context: CharacterContext;
  customItemsById: Map<string, CharacterCustomItem>;
  derived: DerivedCharacter;
  draft: CharacterDraft;
  dropItemStack: (itemId: string, quantity: number, name: string) => Promise<void>;
  inventoryGroups: { id: ItemCategoryId; label: string; entries: CharacterEquipment[] }[];
  itemBusy: string | null;
  itemCategory: ItemCategoryId;
  itemError: string;
  itemFiltersActive: boolean;
  itemLevelFilter: string;
  itemLimit: number;
  itemLoading: boolean;
  itemMagicOnly: boolean;
  itemQuantities: Record<string, string>;
  itemQuery: string;
  itemResults: Equipment[];
  itemSubcategories: ItemSubcategory[];
  itemSubcategory: string;
  itemTotal: number;
  openAfflictionPicker: (query?: string) => void;
  openGive: (entry: CharacterEquipment) => Promise<void>;
  purseDraft: { gp: string; sp: string; cp: string };
  purseEditing: boolean;
  purseSaving: boolean;
  removeCustomItem: (itemId: string) => Promise<void>;
  savePurse: () => Promise<void>;
  sellItemStack: (
    itemId: string,
    quantity: number,
    name: string,
    unitPriceCp: number
  ) => Promise<void>;
  setCustomItemOpen: Dispatch<SetStateAction<boolean>>;
  setCustomItemView: Dispatch<SetStateAction<CharacterCustomItem | null>>;
  setItemCast: Dispatch<
    SetStateAction<{ item: Equipment; rank: number; kind: "scroll" | "wand" } | null>
  >;
  setItemCategory: Dispatch<SetStateAction<ItemCategoryId>>;
  setItemLevelFilter: Dispatch<SetStateAction<string>>;
  setItemLimit: Dispatch<SetStateAction<number>>;
  setItemMagicOnly: Dispatch<SetStateAction<boolean>>;
  setItemQuantities: Dispatch<SetStateAction<Record<string, string>>>;
  setItemQuery: Dispatch<SetStateAction<string>>;
  setItemSubcategory: Dispatch<SetStateAction<string>>;
  setKitViewItemId: Dispatch<SetStateAction<string | null>>;
  setPurseDraft: Dispatch<SetStateAction<{ gp: string; sp: string; cp: string }>>;
  setRuneTargetId: Dispatch<SetStateAction<string | null>>;
  setStaffCast: Dispatch<
    SetStateAction<{ item: Equipment; spells: { spell: Spell; rank: number }[] } | null>
  >;
  setStaffCharge: Dispatch<SetStateAction<Equipment | null>>;
  setStaffEffect: Dispatch<SetStateAction<Equipment | null>>;
  spellRankByName: Map<string, number>;
  spellsByName: Map<string, Spell>;
  startPurseEdit: () => void;
  toggleEquipment: (itemId: string, field: "equipped" | "invested") => void;
}

export function InventoryTab({
  activateInventoryItem,
  buyItem,
  canEdit,
  cancelPurseEdit,
  castWandSpell,
  changeItemQuantity,
  character,
  context,
  customItemsById,
  derived,
  draft,
  dropItemStack,
  inventoryGroups,
  itemBusy,
  itemCategory,
  itemError,
  itemFiltersActive,
  itemLevelFilter,
  itemLimit,
  itemLoading,
  itemMagicOnly,
  itemQuantities,
  itemQuery,
  itemResults,
  itemSubcategories,
  itemSubcategory,
  itemTotal,
  openAfflictionPicker,
  openGive,
  purseDraft,
  purseEditing,
  purseSaving,
  removeCustomItem,
  savePurse,
  sellItemStack,
  setCustomItemOpen,
  setCustomItemView,
  setItemCast,
  setItemCategory,
  setItemLevelFilter,
  setItemLimit,
  setItemMagicOnly,
  setItemQuantities,
  setItemQuery,
  setItemSubcategory,
  setKitViewItemId,
  setPurseDraft,
  setRuneTargetId,
  setStaffCast,
  setStaffCharge,
  setStaffEffect,
  spellRankByName,
  spellsByName,
  startPurseEdit,
  toggleEquipment,
}: InventoryTabProps) {
  return (
    <div className="pb-stack">
      <div className="pb-purse">
        <div className="pb-purse-head">
          <span className="pb-purse-title">Purse</span>
          {canEdit && !purseEditing ? (
            <button type="button" className="pb-small-button" onClick={startPurseEdit}>
              Edit money
            </button>
          ) : null}
        </div>
        <div className={`pb-currency ${purseEditing ? "is-editing" : ""}`}>
          {(["gp", "sp", "cp"] as const).map((coin) => (
            <div key={coin}>
              <span>{coin.toUpperCase()}</span>
              {purseEditing ? (
                <Input
                  className="pb-coin-input"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  aria-label={`${COIN_LABELS[coin]} coins`}
                  value={purseDraft[coin]}
                  disabled={purseSaving}
                  onChange={(event) =>
                    setPurseDraft((current) => ({
                      ...current,
                      [coin]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void savePurse();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      cancelPurseEdit();
                    }
                  }}
                />
              ) : (
                <strong>{draft.currency[coin]}</strong>
              )}
            </div>
          ))}
          <div>
            <span>Total</span>
            <strong>
              {formatCp(
                currencyToCp(
                  purseEditing
                    ? {
                        gp: parsePurseCoin(purseDraft.gp),
                        sp: parsePurseCoin(purseDraft.sp),
                        cp: parsePurseCoin(purseDraft.cp),
                      }
                    : draft.currency
                )
              )}
            </strong>
          </div>
        </div>
        {purseEditing ? (
          <div className="pb-purse-actions">
            <span className="tiny muted">
              {character?.campaignId && character.permissions?.canAdvance === false
                ? "Saving sends the GM a private chat notice."
                : "Coins carried on this character."}
            </span>
            <button
              type="button"
              className="pb-small-button"
              onClick={cancelPurseEdit}
              disabled={purseSaving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pb-small-button is-primary"
              onClick={() => void savePurse()}
              disabled={purseSaving}
            >
              {purseSaving ? "Saving…" : "Save money"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="pb-gear-search">
        <div className="pb-filter-row pb-category-row" role="group" aria-label="Item categories">
          {ITEM_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              className={itemCategory === category.id ? "is-active" : ""}
              aria-pressed={itemCategory === category.id}
              onClick={() => {
                setItemCategory(category.id);
                setItemSubcategory("all");
                setItemLimit(30);
              }}
            >
              {ITEM_CATEGORY_LABELS[category.id]}
            </button>
          ))}
        </div>
        <div className="pb-search-row">
          <Search size={14} />
          <input
            value={itemQuery}
            onChange={(event) => {
              setItemQuery(event.target.value);
              setItemLimit(30);
            }}
            placeholder="Search the item database"
            aria-label="Search the item database"
          />
          {itemLoading ? <span className="pb-loading-dot" /> : null}
        </div>
        {itemSubcategories.length ? (
          <div
            className="pb-filter-row pb-subcategory-row"
            role="group"
            aria-label="Item subcategories"
          >
            {itemSubcategories.map((subcategory) => (
              <button
                key={subcategory.id}
                type="button"
                className={itemSubcategory === subcategory.id ? "is-active" : ""}
                aria-pressed={itemSubcategory === subcategory.id}
                onClick={() => {
                  setItemSubcategory(subcategory.id);
                  setItemLimit(30);
                }}
              >
                {subcategory.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="pb-item-filter-row">
          <select
            className="pb-gear-filter-select"
            value={itemLevelFilter}
            aria-label="Item level"
            onChange={(event) => {
              setItemLevelFilter(event.target.value);
              setItemLimit(30);
            }}
          >
            {ITEM_LEVEL_FILTERS.map((level) => (
              <option key={level.id} value={level.id}>
                {level.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`pb-filter-chip ${itemMagicOnly ? "is-active" : ""}`}
            aria-pressed={itemMagicOnly}
            title="Show only items with the magical trait"
            onClick={() => {
              setItemMagicOnly((current) => !current);
              setItemLimit(30);
            }}
          >
            Magic only
          </button>
          {itemFiltersActive ? (
            <button
              type="button"
              className="pb-filter-chip"
              aria-label="Reset item filters"
              onClick={() => {
                setItemQuery("");
                setItemCategory("all");
                setItemSubcategory("all");
                setItemLevelFilter("all");
                setItemMagicOnly(false);
                setItemLimit(30);
              }}
            >
              Reset
            </button>
          ) : null}
          <span className="pb-item-count" role="status">
            {itemLoading
              ? "Searching…"
              : `${itemTotal.toLocaleString()} item${itemTotal === 1 ? "" : "s"}`}
          </span>
        </div>
        {itemError ? <p className="pb-error-text">{itemError}</p> : null}
        <div className="pb-item-results">
          {itemResults.map((item) => {
            const quantity = Math.max(1, Math.round(Number(itemQuantities[item.id] ?? "1") || 1));
            const costCp = Math.max(0, Math.round(item.price.cpTotal)) * quantity;
            const purseCp = currencyToCp(draft.currency);
            const canAfford = item.price.cpTotal > 0 && costCp <= purseCp;
            return (
              <div className="pb-item-row" key={item.id}>
                <Link to={`/library/equipment/${item.id}`} className="pb-item-name">
                  <strong>{item.name}</strong>
                  <span>
                    {equipmentTypeLabel(item)} · Level {item.level} · {formatCp(item.price.cpTotal)}{" "}
                    · {item.remaster ? "Remastered" : "Legacy"}
                    {quantity > 1 ? ` · ${formatCp(costCp)} total` : ""}
                  </span>
                </Link>
                <input
                  className="pb-qty"
                  type="number"
                  min={1}
                  max={item.type === "kit" ? 1 : 99}
                  aria-label={`Quantity for ${item.name}`}
                  value={itemQuantities[item.id] ?? "1"}
                  onChange={(event) =>
                    setItemQuantities((current) => ({
                      ...current,
                      [item.id]: event.target.value,
                    }))
                  }
                />
                <button
                  type="button"
                  className="pb-small-button is-primary"
                  disabled={!canEdit || itemBusy === item.id || !canAfford}
                  title={
                    item.price.cpTotal <= 0
                      ? "This item has no purchase price."
                      : !canAfford
                        ? `Not enough coins — ${formatCp(costCp)} needed.`
                        : undefined
                  }
                  onClick={() => void buyItem(item, "buy")}
                >
                  Buy
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    disabled={itemBusy === item.id}
                    title="Add without paying (notifies the GM)"
                    onClick={() => void buyItem(item, "grant")}
                  >
                    Grant
                  </button>
                ) : null}
              </div>
            );
          })}
          {!itemResults.length && !itemLoading ? (
            <p className="pb-empty">
              {itemFiltersActive ? "No items match those filters." : "No items available."}
            </p>
          ) : null}
        </div>
        {!itemLoading && itemResults.length < itemTotal && itemLimit < 200 ? (
          <button
            type="button"
            className="pb-small-button"
            onClick={() => setItemLimit((current) => Math.min(200, current + 30))}
          >
            Show {Math.min(30, itemTotal - itemResults.length)} more
          </button>
        ) : null}
        {itemResults.length < itemTotal ? (
          <p className="pb-hint">
            Showing {itemResults.length.toLocaleString()} of {itemTotal.toLocaleString()}. Refine
            the category or search to narrow it down.
          </p>
        ) : null}
        <p className="pb-hint">
          Grant adds an item without charging coins; a player&apos;s grant sends the GM a private
          chat notice.
        </p>
      </div>

      <div className="pb-inventory">
        <div className="pb-inventory-head">
          <h3>Inventory</h3>
          <div className="pb-inventory-head-actions">
            <span>
              {draft.equipment.length} item{draft.equipment.length === 1 ? "" : "s"}
            </span>
            {canEdit ? (
              <button
                type="button"
                className="pb-small-button"
                aria-label="Add custom item"
                onClick={() => setCustomItemOpen(true)}
              >
                <Plus size={12} /> Custom
              </button>
            ) : null}
          </div>
        </div>
        <p className="pb-hint">
          The +/- controls adjust inventory manually and do not charge coins. Use the gear browser
          to buy items at their listed price.
        </p>
        {inventoryGroups.length ? (
          inventoryGroups.map((group) => (
            <section className="pb-inventory-group" key={group.id} aria-label={group.label}>
              <h4>
                {group.label} <span>{group.entries.length}</span>
              </h4>
              {group.entries.map((entry) => {
                const item = context.equipment[entry.itemId] ?? null;
                const custom = entry.itemId.startsWith("custom:")
                  ? (customItemsById.get(entry.itemId) ?? null)
                  : null;
                const displayName = custom?.name ?? item?.name ?? entry.itemId;
                const isKit = item?.type === "kit";
                const scrollRank = item ? scrollSpellRank(item) : null;
                const wandRank = item ? wandSpellRank(item) : null;
                const flexibleRank = item ? flexibleWandRank(item) : null;
                const useInfo = item ? itemUseInfo(item) : null;
                const poisonItem = Boolean(
                  item?.traits?.some((trait) => trait.toLowerCase() === "poison")
                );
                const attachedRuneValueCp = (entry.runes ?? []).reduce(
                  (sum, runeId) => sum + (context.equipment[runeId]?.price.cpTotal ?? 0),
                  0
                );
                const saleUnitCp = (item?.price.cpTotal ?? 0) + attachedRuneValueCp;
                const staffEntries = item
                  ? staffSpells(item, spellsByName.keys(), spellRankByName).flatMap(
                      (staffSpell) => {
                        const spell = spellsByName.get(staffSpell.name.toLowerCase());
                        return spell ? [{ spell, rank: staffSpell.rank }] : [];
                      }
                    )
                  : [];
                const staffMax = Math.max(0, Math.round(entry.usesMax ?? 0));
                const staffRemaining = Math.max(
                  0,
                  staffMax - Math.max(0, Math.round(entry.usesUsed ?? 0))
                );
                const wandMax = Math.max(1, Math.round(entry.usesMax ?? 1));
                const wandUsed = Math.max(0, Math.round(entry.usesUsed ?? 0)) >= wandMax;
                const itemCasterTraditions: string[] = [
                  ...new Set(
                    [derived?.casterTradition, derived?.multiclassCaster?.tradition].filter(
                      (tradition): tradition is NonNullable<typeof tradition> => Boolean(tradition)
                    )
                  ),
                ];
                const itemSpellOnList = (spell: Spell) =>
                  spell.traditions.length === 0 ||
                  spell.traditions.some((tradition) => itemCasterTraditions.includes(tradition));
                const staffPreparable = staffEntries.some(({ spell }) => itemSpellOnList(spell));
                // A spellcasting archetype's own DC and tradition are
                // enough to activate scrolls, wands, and staves.
                const canCastItem =
                  itemCasterTraditions.length > 0 &&
                  (derived?.spellDc != null || derived?.multiclassCaster?.spellDc != null);
                const fixedWand = item ? specificWandSpell(item) : null;
                const fixedWandSpell = fixedWand
                  ? (spellsByName.get(fixedWand.name.toLowerCase()) ?? null)
                  : null;
                const fixedWandRank =
                  fixedWand && fixedWandSpell ? (fixedWand.rank ?? fixedWandSpell.rank) : null;
                const fixedWandCastable =
                  Boolean(fixedWandSpell && fixedWandRank && canCastItem) &&
                  Boolean(fixedWandSpell && itemSpellOnList(fixedWandSpell));
                return (
                  <div className="pb-inventory-row" key={entry.itemId}>
                    {custom ? (
                      <button
                        type="button"
                        className="pb-inventory-link"
                        onClick={() => setCustomItemView(custom)}
                      >
                        <Package size={13} />
                        <strong>{custom.name}</strong>
                        <span>×{entry.quantity}</span>
                      </button>
                    ) : entry.itemId.startsWith("custom:") ? (
                      <div className="pb-inventory-link">
                        <Package size={13} />
                        <strong>{item?.name ?? entry.itemId}</strong>
                        <span>×{entry.quantity}</span>
                      </div>
                    ) : (
                      <Link to={`/library/equipment/${entry.itemId}`}>
                        <Package size={13} />
                        <strong>{item?.name ?? entry.itemId}</strong>
                        <span>×{entry.quantity}</span>
                      </Link>
                    )}
                    <div className="pb-row-actions">
                      {item?.contents?.length ? (
                        <button
                          type="button"
                          className="pb-small-button"
                          onClick={() => setKitViewItemId(entry.itemId)}
                        >
                          Contents
                        </button>
                      ) : null}
                      <div
                        className="pb-item-quantity"
                        role="group"
                        aria-label={`Quantity for ${displayName}`}
                      >
                        <button
                          type="button"
                          className="pb-small-button"
                          disabled={!canEdit || entry.quantity <= 1 || isKit}
                          aria-label="Decrease quantity"
                          title={
                            isKit
                              ? "Kits are unpacked from the Contents panel."
                              : `Decrease ${displayName} quantity (manual adjustment)`
                          }
                          onClick={() => void changeItemQuantity(entry.itemId, entry.quantity - 1)}
                        >
                          <Minus size={11} />
                        </button>
                        <span className="pb-item-quantity-value">{entry.quantity}</span>
                        <button
                          type="button"
                          className="pb-small-button"
                          disabled={!canEdit || isKit}
                          aria-label="Increase quantity"
                          title={
                            isKit
                              ? "Kits are unpacked from the Contents panel."
                              : `Increase ${displayName} quantity (manual adjustment; no coin cost)`
                          }
                          onClick={() => void changeItemQuantity(entry.itemId, entry.quantity + 1)}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                      {character.campaignId ? (
                        <button
                          type="button"
                          className="pb-small-button"
                          disabled={!canEdit}
                          title="Give this item to another character in the campaign"
                          onClick={() => void openGive(entry)}
                        >
                          Give
                        </button>
                      ) : null}
                      {custom ? (
                        <button
                          type="button"
                          className="pb-small-button"
                          disabled={!canEdit}
                          title="Remove this custom item from the inventory"
                          onClick={() => void removeCustomItem(custom.id)}
                        >
                          Remove
                        </button>
                      ) : (
                        <>
                          {item && scrollRank && canCastItem ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              aria-label={`Cast spell from ${item.name}`}
                              onClick={() =>
                                setItemCast({
                                  item,
                                  rank: scrollRank,
                                  kind: "scroll",
                                })
                              }
                            >
                              Cast scroll
                            </button>
                          ) : null}
                          {item && wandRank && canCastItem ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit || wandUsed}
                              aria-label={
                                wandUsed
                                  ? `${item.name} is used today`
                                  : `Cast spell from ${item.name}`
                              }
                              title="Magic wands have one cast per day; a long rest resets them."
                              onClick={() =>
                                setItemCast({
                                  item,
                                  rank: wandRank,
                                  kind: "wand",
                                })
                              }
                            >
                              {wandUsed ? "Used today" : "Cast wand"}
                            </button>
                          ) : null}
                          {item && flexibleRank && canCastItem ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit || wandUsed}
                              aria-label={
                                wandUsed
                                  ? `${item.name} is used today`
                                  : `Cast spell from ${item.name}`
                              }
                              title="This wand holds a chosen spell. Apply the wand's effect when you cast it."
                              onClick={() =>
                                setItemCast({
                                  item,
                                  rank: flexibleRank,
                                  kind: "wand",
                                })
                              }
                            >
                              {wandUsed ? "Used today" : "Cast wand"}
                            </button>
                          ) : null}
                          {item && fixedWandSpell && fixedWandRank && fixedWandCastable ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit || wandUsed}
                              aria-label={
                                wandUsed
                                  ? `${item.name} is used today`
                                  : `Cast ${fixedWandSpell.name} from ${item.name}`
                              }
                              title="Magic wands have one cast per day; a long rest resets them."
                              onClick={() =>
                                void castWandSpell(item, fixedWandRank, fixedWandSpell)
                              }
                            >
                              {wandUsed ? "Used today" : "Cast wand"}
                            </button>
                          ) : null}
                          {item && staffEntries.length && canCastItem && staffPreparable ? (
                            <>
                              <span className="tiny muted">
                                {staffRemaining} / {staffMax} charges
                              </span>
                              <button
                                type="button"
                                className="pb-small-button"
                                disabled={!canEdit}
                                aria-label={`Charge ${item.name}`}
                                onClick={() => setStaffCharge(item)}
                              >
                                Charge
                              </button>
                              <button
                                type="button"
                                className="pb-small-button"
                                aria-label={`View ${item.name} effects`}
                                onClick={() => setStaffEffect(item)}
                              >
                                Effects
                              </button>
                              <button
                                type="button"
                                className="pb-small-button"
                                disabled={!canEdit}
                                aria-label={`Cast spell from ${item.name}`}
                                onClick={() => setStaffCast({ item, spells: staffEntries })}
                              >
                                Cast staff
                              </button>
                            </>
                          ) : null}
                          {item &&
                          useInfo &&
                          !item.weapon &&
                          !isSpellScroll(item) &&
                          !wandRank &&
                          !flexibleRank &&
                          !fixedWandSpell &&
                          !staffEntries.length ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              aria-label={`${useInfo.label} ${item.name}`}
                              title={
                                useInfo.frequency
                                  ? `${useInfo.label} (${useInfo.frequency})`
                                  : useInfo.label
                              }
                              onClick={() => void activateInventoryItem(item)}
                            >
                              {useInfo.label}
                            </button>
                          ) : null}
                          {item && poisonItem ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              aria-label={`Track ${item.name} affliction`}
                              title="Open the affliction tracker with this poison"
                              onClick={() => openAfflictionPicker(item.name)}
                            >
                              Track
                            </button>
                          ) : null}
                          {item && runeUsageForTarget(item) ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              aria-label={`Runes for ${item.name}`}
                              onClick={() => setRuneTargetId(item.id)}
                            >
                              Runes
                            </button>
                          ) : null}
                          {item?.price ? (
                            <span>
                              {formatCp(saleUnitCp)} each
                              {attachedRuneValueCp ? " (includes runes)" : ""}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            className={entry.equipped ? "pb-small-button is-on" : "pb-small-button"}
                            disabled={!canEdit}
                            onClick={() => toggleEquipment(entry.itemId, "equipped")}
                          >
                            {entry.equipped ? "Equipped" : "Equip"}
                          </button>
                          <button
                            type="button"
                            className={entry.invested ? "pb-small-button is-on" : "pb-small-button"}
                            disabled={!canEdit}
                            onClick={() => toggleEquipment(entry.itemId, "invested")}
                          >
                            {entry.invested ? "Invested" : "Invest"}
                          </button>
                          <button
                            type="button"
                            className="pb-small-button"
                            disabled={!canEdit || saleUnitCp <= 0}
                            title={
                              saleUnitCp > 0
                                ? `Sell the stack for ${formatCp(
                                    Math.floor((saleUnitCp * entry.quantity) / 2)
                                  )}${attachedRuneValueCp ? " (includes runes)" : ""}`
                                : "This item has no resale value."
                            }
                            onClick={() =>
                              void sellItemStack(
                                entry.itemId,
                                entry.quantity,
                                displayName,
                                saleUnitCp
                              )
                            }
                          >
                            Sell
                          </button>
                          <button
                            type="button"
                            className="pb-small-button"
                            disabled={!canEdit}
                            title={
                              entry.runes?.length
                                ? "Drop the whole stack and its attached runes"
                                : "Drop the whole stack"
                            }
                            onClick={() =>
                              void dropItemStack(entry.itemId, entry.quantity, displayName)
                            }
                          >
                            Drop
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          ))
        ) : (
          <p className="pb-empty">No gear yet. Search above to buy or grant an item.</p>
        )}
      </div>
    </div>
  );
}

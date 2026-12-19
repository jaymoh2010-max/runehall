import type { ClassData } from "../../../../shared/types";
import type { SpellCastOption } from "../../../../shared/spellcasting";
import type { SheetSpellEntry } from "../sheetSpells";
import type { ToastKind } from "../../../stores";
import { Link } from "react-router-dom";
import { BookOpen, Dices } from "lucide-react";
import type {
  CharacterDraft,
  CharacterFavorite,
  CharacterRecord,
  DerivedAttack,
  DerivedCharacter,
  DiceRollMeta,
  Spell,
} from "../../../../shared/types";
import { signed, spellSourceLabel, titleCase } from "../../../../shared/rules";
import { setFocusPoints } from "../../../../shared/refocus";
import { applyAttackPenalty } from "../../../../shared/dice";
import {
  canRestoreSpellUse,
  cantripCastRank,
  resetSpellUses,
  setApparitionPipsUsed,
  setFontPipsUsed,
  setSlotPipsUsed,
  spellAttackMode,
  spellRollParts,
} from "../../../../shared/spellcasting";
import { psiAmpFor } from "../../../../shared/psiAmps";
import { buildSpellFavorite, spellFavoriteProfile, spellPartRollMeta } from "../sheetFavorites";
import { castChoiceFromValue, castOptionValue } from "../sheetSpells";
import { spellNeedsSustain, sustainedSpellFor } from "../../../../shared/sustain";
import { type PendingSummon } from "../SummonPlacement";
import { summonLevelCap } from "../../../../shared/summons";
import { ActionCost } from "../../ui";
import { FavoriteStarButton, RollMark } from "../sheetParts";
import type { Dispatch, SetStateAction } from "react";

/* The Spells tab of the character sheet, split out of CharacterSheetView.tsx. */

export interface SpellsTabProps {
  canEdit: boolean;
  canLearnSpells: boolean;
  cast: (spell: Spell, group: string) => Promise<void>;
  castChoices: Record<string, string>;
  character: CharacterRecord;
  classData: ClassData | null;
  derived: DerivedCharacter;
  draft: CharacterDraft;
  favoriteIds: Set<string>;
  optionsForSpell: (spell: Spell, group: string) => SpellCastOption[];
  persist: (
    next: CharacterDraft | ((current: CharacterDraft) => CharacterDraft),
    options?: { silent?: boolean }
  ) => Promise<boolean>;
  postRoll: (
    formula: string,
    label: string,
    dc?: number | null,
    gmOnly?: boolean,
    upgradeSuccess?: boolean,
    meta?: DiceRollMeta | undefined
  ) => void;
  preparedCaster: boolean;
  restore: (spell: Spell, group: string) => Promise<void>;
  rollRitual: (spell: Spell) => void;
  rollWeaponAttack: (
    attack: DerivedAttack,
    formula: string,
    label: string,
    ammoItemId?: string | null
  ) => Promise<void>;
  setCastChoices: Dispatch<SetStateAction<Record<string, string>>>;
  setLearnOpen: Dispatch<SetStateAction<boolean>>;
  setPendingSummon: Dispatch<SetStateAction<PendingSummon | null>>;
  setPrepOpen: Dispatch<SetStateAction<boolean>>;
  setRitualView: Dispatch<SetStateAction<Spell | null>>;
  setStrikeChoices: Dispatch<SetStateAction<Record<string, string>>>;
  spellEntries: SheetSpellEntry[];
  stopSustain: (spellId: string) => Promise<void>;
  strikeChoices: Record<string, string>;
  toast: (message: string, kind?: ToastKind | undefined) => void;
  toggleFavorite: (favorite: CharacterFavorite) => void;
  toggleSustain: (spell: Spell, group: string) => Promise<void>;
  updateActiveFavorite: (nextFavorite: CharacterFavorite | null) => void;
}

export function SpellsTab({
  canEdit,
  canLearnSpells,
  cast,
  castChoices,
  character,
  classData,
  derived,
  draft,
  favoriteIds,
  optionsForSpell,
  persist,
  postRoll,
  preparedCaster,
  restore,
  rollRitual,
  rollWeaponAttack,
  setCastChoices,
  setLearnOpen,
  setPendingSummon,
  setPrepOpen,
  setRitualView,
  setStrikeChoices,
  spellEntries,
  stopSustain,
  strikeChoices,
  toast,
  toggleFavorite,
  toggleSustain,
  updateActiveFavorite,
}: SpellsTabProps) {
  return (
    <div className="pb-stack">
      <div className="pb-stat-grid">
        <div>
          <span>Spell DC</span>
          <strong>{derived.spellDc ?? "—"}</strong>
        </div>
        <div>
          <span>Spell attack</span>
          <strong>{derived.spellAttack === null ? "—" : signed(derived.spellAttack)}</strong>
          {derived.spellAttack !== null ? (
            <button
              type="button"
              aria-label="Roll spell attack"
              onClick={() =>
                postRoll(
                  `1d20${signed(derived.spellAttack ?? 0)}`,
                  "Spell attack",
                  undefined,
                  undefined,
                  false,
                  { rollKind: "attack" }
                )
              }
            >
              <Dices size={12} />
            </button>
          ) : null}
        </div>
        {derived.focusSpellDc !== null && derived.focusSpellDc !== derived.spellDc ? (
          <div>
            <span>Focus DC</span>
            <strong>{derived.focusSpellDc}</strong>
          </div>
        ) : null}
        {derived.innateSpellDc !== null && derived.innateSpellDc !== derived.spellDc ? (
          <div>
            <span>Innate DC</span>
            <strong>{derived.innateSpellDc}</strong>
          </div>
        ) : null}
      </div>
      {canEdit ? (
        <div className="row-between pb-prep-actions">
          <span className="tiny muted">
            Spell ledger: {draft.spells.castLog.length} recorded cast
            {draft.spells.castLog.length === 1 ? "" : "s"}. Restore undoes one cast; reset clears
            spells, focus, and daily item uses.
          </span>
          <button
            type="button"
            className="pb-small-button"
            onClick={() => {
              void (async () => {
                const saved = await persist((currentDraft) =>
                  resetSpellUses(currentDraft, {
                    focusPointsMax: derived.focusPointsMax,
                  })
                );
                if (saved) toast("Spell uses reset.", "success");
              })();
            }}
          >
            Reset spell uses
          </button>
        </div>
      ) : null}
      {preparedCaster ? (
        <div className="row-between pb-prep-actions">
          <span className="tiny muted">
            {draft.spells.preparationsPending
              ? "Today's spells are not confirmed."
              : "Prepared spells can be changed during daily preparations."}
          </span>
          {canEdit ? (
            <button type="button" className="pb-small-button" onClick={() => setPrepOpen(true)}>
              <BookOpen size={12} /> Daily preparations
            </button>
          ) : null}
        </div>
      ) : null}
      {canLearnSpells && canEdit ? (
        <div className="row-between pb-prep-actions">
          <span className="tiny muted">
            Downtime: learn a spell from a scroll, teacher, or another {spellSourceLabel(classData)}
            .
          </span>
          <button type="button" className="pb-small-button" onClick={() => setLearnOpen(true)}>
            <BookOpen size={12} /> Learn spell
          </button>
        </div>
      ) : null}
      {draft.play.sustainedSpells.length ? (
        <div className="pb-sustain-list" data-testid="sustained-spells">
          <span className="tiny muted">Sustained</span>
          <div className="chip-row">
            {draft.play.sustainedSpells.map((entry) => (
              <span className="pb-sustain-chip" key={entry.id}>
                <strong>{entry.name}</strong>
                <em>rank {entry.rank}</em>
                {canEdit &&
                character?.campaignId &&
                summonLevelCap(entry.spellId, entry.rank) !== undefined ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    onClick={() => setPendingSummon(entry)}
                  >
                    Place summon
                  </button>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    onClick={() => void stopSustain(entry.spellId)}
                  >
                    End
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {derived.animistApparitions ? (
        <div className="pb-sustain-list" data-testid="attuned-apparitions">
          <span className="tiny muted">Apparitions</span>
          <div className="chip-row">
            {derived.animistApparitions.attuned.map((apparition) => (
              <span className="pb-sustain-chip" key={apparition.id}>
                <strong>{apparition.name}</strong>
                {derived.animistApparitions?.primaryId === apparition.id ? <em>primary</em> : null}
              </span>
            ))}
            {!derived.animistApparitions.attuned.length ? (
              <span className="tiny muted">None attuned</span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="pb-slot-list">
        {(derived.spellSlots ?? []).map((slotTotal, index) => {
          if (slotTotal <= 0) return null;
          const rank = index + 1;
          const fontAtRank = derived.divineFontRank === rank ? (derived.divineFontSlots ?? 0) : 0;
          const total = Math.max(0, slotTotal - fontAtRank);
          if (total <= 0) return null;
          const used = Math.max(
            0,
            Math.min(total, Math.round(Number(draft.spells.slotsUsed[String(rank)]) || 0))
          );
          return (
            <div className="pb-slot-row" key={`rank-${rank}`}>
              <span>Rank {rank}</span>
              <div className="pb-slot-pips">
                {Array.from({ length: total }).map((_pip, pip) => (
                  <button
                    key={pip}
                    type="button"
                    className={used > pip ? "is-used" : ""}
                    aria-label={`Set rank ${rank} slots used to ${pip + 1}`}
                    disabled={!canEdit}
                    onClick={() =>
                      void persist((currentDraft) => {
                        const target = used === pip + 1 ? pip : pip + 1;
                        return setSlotPipsUsed(currentDraft, rank, target);
                      })
                    }
                  />
                ))}
              </div>
              <em>
                {total - used} / {total}
              </em>
            </div>
          );
        })}
        {(derived.animistApparitions?.slots ?? []).map((slotTotal, index) => {
          if (slotTotal <= 0) return null;
          const rank = index + 1;
          const used = Math.max(
            0,
            Math.min(slotTotal, Math.round(Number(draft.spells.apparitionUsed[String(rank)]) || 0))
          );
          return (
            <div className="pb-slot-row" key={`apparition-rank-${rank}`}>
              <span>Apparition rank {rank}</span>
              <div className="pb-slot-pips">
                {Array.from({ length: slotTotal }).map((_pip, pip) => (
                  <button
                    key={pip}
                    type="button"
                    className={used > pip ? "is-used" : ""}
                    aria-label={`Set apparition rank ${rank} slots used to ${pip + 1}`}
                    disabled={!canEdit}
                    onClick={() =>
                      void persist((currentDraft) => {
                        const target = used === pip + 1 ? pip : pip + 1;
                        return setApparitionPipsUsed(currentDraft, rank, target);
                      })
                    }
                  />
                ))}
              </div>
              <em>
                {slotTotal - used} / {slotTotal}
              </em>
            </div>
          );
        })}
        {(derived.divineFontSlots ?? 0) > 0 ? (
          <div className="pb-slot-row">
            <span>Divine font</span>
            <div className="pb-slot-pips">
              {Array.from({ length: derived.divineFontSlots ?? 0 }).map((_pip, pip) => {
                const used = Math.max(0, Math.round(draft.spells.divineFontUsed));
                return (
                  <button
                    key={pip}
                    type="button"
                    className={used > pip ? "is-used" : ""}
                    aria-label={`Set divine font slots used to ${pip + 1}`}
                    disabled={!canEdit}
                    onClick={() =>
                      void persist((currentDraft) => {
                        const target = used === pip + 1 ? pip : pip + 1;
                        return setFontPipsUsed(currentDraft, target);
                      })
                    }
                  />
                );
              })}
            </div>
            <em>
              {(derived.divineFontSlots ?? 0) -
                Math.max(0, Math.round(draft.spells.divineFontUsed))}{" "}
              / {derived.divineFontSlots}
            </em>
          </div>
        ) : null}
        {derived.focusPointsMax > 0 ? (
          <div className="pb-slot-row">
            <span>Focus</span>
            <div className="pb-slot-pips is-focus">
              {Array.from({ length: derived.focusPointsMax }).map((_pip, pip) => (
                <button
                  key={pip}
                  type="button"
                  className={draft.play.focusPoints > pip ? "is-used" : ""}
                  aria-label={`Set focus points to ${pip + 1}`}
                  disabled={!canEdit}
                  onClick={() =>
                    void persist((currentDraft) =>
                      setFocusPoints(
                        currentDraft,
                        currentDraft.play.focusPoints === pip + 1 ? pip : pip + 1
                      )
                    )
                  }
                />
              ))}
            </div>
            <em>
              {draft.play.focusPoints} / {derived.focusPointsMax}
            </em>
          </div>
        ) : null}
        {derived.studiousSlots
          ? (() => {
              const studiousUsed = Object.values(draft.spells.studiousUsed).reduce(
                (total, value) => total + Math.max(0, Math.round(Number(value) || 0)),
                0
              );
              const used = Math.max(0, Math.min(derived.studiousSlots.count, studiousUsed));
              const preparedNames = draft.spells.studiousPrepared
                .map(
                  (id) => derived.studiousSlots?.spells.find((spell) => spell.id === id)?.name ?? id
                )
                .join(", ");
              return (
                <div
                  className="pb-slot-row"
                  title={`Studious spells: ${preparedNames || "none prepared"}`}
                >
                  <span>Studious rank {derived.studiousSlots.rank}</span>
                  <div className="pb-slot-pips">
                    {Array.from({ length: derived.studiousSlots.count }).map((_pip, pip) => (
                      <span key={pip} className={`pb-slot-pip ${used > pip ? "is-used" : ""}`} />
                    ))}
                  </div>
                  <em>
                    {derived.studiousSlots.count - used} / {derived.studiousSlots.count}
                  </em>
                </div>
              );
            })()
          : null}
      </div>

      {spellEntries.length ? (
        spellEntries.map(({ group, spell, id }, index) => {
          const options = spell ? optionsForSpell(spell, group) : [];
          const available = options.filter(
            (option) => option.remaining === null || option.remaining > 0
          );
          const key = `${group}:${id}`;
          const selected = castChoices[key] ?? (options[0] ? castOptionValue(options[0]) : "");
          const selectedChoice = castChoiceFromValue(selected);
          const restorable = Boolean(
            canEdit &&
            spell &&
            selectedChoice &&
            canRestoreSpellUse(draft, spell, selectedChoice, {
              focusPointsMax: derived.focusPointsMax,
            })
          );
          const profile = spellFavoriteProfile(group, derived);
          const castRank = selectedChoice
            ? (selectedChoice.castRank ?? selectedChoice.rank)
            : spell
              ? spell.rank === 0
                ? cantripCastRank(draft.level)
                : spell.rank
              : 1;
          const rollParts = spell
            ? spellRollParts(spell, castRank, {
                amped: selectedChoice?.resource === "amp",
              })
            : [];
          const attackMode = spell ? spellAttackMode(spell) : null;
          const requiresAttack = attackMode === "spell";
          const strikeOptions =
            attackMode === "melee-strike"
              ? derived.attacks.filter((attack) => !attack.ranged)
              : attackMode === "ranged-strike"
                ? derived.attacks.filter((attack) => attack.ranged)
                : attackMode === "strike"
                  ? derived.attacks
                  : [];
          const strikeChoiceKey = `${key}:strike`;
          const strikeId = strikeChoices[strikeChoiceKey] ?? strikeOptions[0]?.id ?? "";
          const strike =
            strikeOptions.find((attack) => attack.id === strikeId) ?? strikeOptions[0] ?? null;
          const sustained = spell ? sustainedSpellFor(draft, spell.id) : null;
          const sustains = spell ? spellNeedsSustain(spell) : false;
          const amp =
            spell && options.some((option) => option.resource === "amp")
              ? psiAmpFor(spell.id)
              : null;
          const favorite = spell
            ? buildSpellFavorite({
                spell,
                group,
                attack: profile.attack,
                castRank,
                amped: selectedChoice?.resource === "amp",
                strike,
              })
            : null;
          return (
            <div className="pb-spell-row" key={`${group}-${id}-${index}`}>
              <Link to={`/library/spell/${id}`}>
                <div className="pb-spell-title">
                  <strong>{spell?.name ?? id}</strong>
                  {spell ? (
                    <ActionCost actions={spell.actions} actionType={spell.actionType} />
                  ) : null}
                </div>
                <span>
                  {group} ·{" "}
                  {spell ? (spell.rank === 0 ? "Cantrip" : `Rank ${spell.rank}`) : "Unknown rank"}
                  {group === "Focus" || group === "Innate" ? ` · DC ${profile.dc ?? "—"}` : ""}
                </span>
                {spell?.defense?.save ? (
                  <span className="pb-spell-save">
                    {spell.defense.basic ? "Basic " : ""}
                    {titleCase(spell.defense.save)} save
                  </span>
                ) : null}
                {amp ? (
                  <span
                    className="pb-amp-note"
                    title={`${amp.summary}${amp.heightened ? ` ${amp.heightened}` : ""}`}
                  >
                    Amp (1 Focus): {amp.summary}
                  </span>
                ) : null}
              </Link>
              <div className="pb-row-actions">
                {favorite ? (
                  <FavoriteStarButton
                    favorite={favorite}
                    active={favoriteIds.has(favorite.id)}
                    disabled={!canEdit}
                    onToggle={toggleFavorite}
                  />
                ) : null}
                {requiresAttack && profile.attack !== null ? (
                  <>
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() =>
                        postRoll(
                          `1d20${signed(profile.attack ?? 0)}`,
                          `${spell.name} spell attack`,
                          undefined,
                          undefined,
                          false,
                          { rollKind: "attack" }
                        )
                      }
                    >
                      <Dices size={12} /> Attack
                    </button>
                    <button
                      type="button"
                      className="pb-small-button"
                      title="Second spell attack with the multiple attack penalty"
                      onClick={() =>
                        postRoll(
                          applyAttackPenalty(`1d20${signed(profile.attack ?? 0)}`, 5),
                          `${spell.name} spell attack (2nd)`,
                          undefined,
                          undefined,
                          false,
                          { rollKind: "attack" }
                        )
                      }
                    >
                      <RollMark /> 2nd
                    </button>
                    <button
                      type="button"
                      className="pb-small-button"
                      title="Third spell attack with the multiple attack penalty"
                      onClick={() =>
                        postRoll(
                          applyAttackPenalty(`1d20${signed(profile.attack ?? 0)}`, 10),
                          `${spell.name} spell attack (3rd)`,
                          undefined,
                          undefined,
                          false,
                          { rollKind: "attack" }
                        )
                      }
                    >
                      <RollMark /> 3rd
                    </button>
                  </>
                ) : null}
                {attackMode === "melee-strike" ||
                attackMode === "ranged-strike" ||
                attackMode === "strike" ? (
                  strike ? (
                    <>
                      {strikeOptions.length > 1 ? (
                        <select
                          className="pb-cast-select"
                          aria-label={`Strike weapon for ${spell?.name ?? id}`}
                          value={strike.id}
                          disabled={!canEdit}
                          onChange={(event) => {
                            const nextStrikeId = event.target.value;
                            setStrikeChoices((current) => ({
                              ...current,
                              [strikeChoiceKey]: nextStrikeId,
                            }));
                            if (spell) {
                              const nextStrike =
                                strikeOptions.find((option) => option.id === nextStrikeId) ?? null;
                              updateActiveFavorite(
                                buildSpellFavorite({
                                  spell,
                                  group,
                                  attack: profile.attack,
                                  castRank,
                                  amped: selectedChoice?.resource === "amp",
                                  strike: nextStrike,
                                })
                              );
                            }
                          }}
                        >
                          {strikeOptions.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name} {signed(option.attackBonus)}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <button
                        type="button"
                        className="pb-small-button"
                        onClick={() =>
                          void rollWeaponAttack(
                            strike,
                            strike.attackFormula,
                            `${spell?.name ?? "Spell"} Strike (${strike.name})`
                          )
                        }
                      >
                        <Dices size={12} /> Strike {signed(strike.attackBonus)}
                      </button>
                      <button
                        type="button"
                        className="pb-small-button"
                        title="Second Strike with the multiple attack penalty"
                        onClick={() =>
                          void rollWeaponAttack(
                            strike,
                            applyAttackPenalty(
                              strike.attackFormula,
                              strike.traits.includes("agile") ? 4 : 5
                            ),
                            `${spell?.name ?? "Spell"} Strike (2nd, ${strike.name})`
                          )
                        }
                      >
                        <RollMark /> 2nd
                      </button>
                      <button
                        type="button"
                        className="pb-small-button"
                        title="Third Strike with the multiple attack penalty"
                        onClick={() =>
                          void rollWeaponAttack(
                            strike,
                            applyAttackPenalty(
                              strike.attackFormula,
                              strike.traits.includes("agile") ? 8 : 10
                            ),
                            `${spell?.name ?? "Spell"} Strike (3rd, ${strike.name})`
                          )
                        }
                      >
                        <RollMark /> 3rd
                      </button>
                    </>
                  ) : (
                    <span className="tiny muted">No matching weapon Strike</span>
                  )
                ) : null}
                {rollParts.map((part, partIndex) => (
                  <button
                    key={`${part.formula}-${part.type}-${partIndex}`}
                    type="button"
                    className="pb-small-button"
                    title={
                      requiresAttack
                        ? `Roll after a successful attack: ${part.rollLabel}`
                        : part.rollLabel
                    }
                    onClick={() =>
                      postRoll(
                        part.formula,
                        part.rollLabel,
                        null,
                        undefined,
                        false,
                        spellPartRollMeta(part)
                      )
                    }
                  >
                    <Dices size={12} /> {part.healing ? "Heal" : "Damage"} {part.label}
                  </button>
                ))}
                {options.length > 1 ? (
                  <select
                    className="pb-cast-select"
                    aria-label={`Cast rank for ${spell?.name ?? id}`}
                    value={selected}
                    disabled={!canEdit}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setCastChoices((current) => ({
                        ...current,
                        [key]: nextValue,
                      }));
                      if (spell) {
                        const nextChoice = castChoiceFromValue(nextValue);
                        const nextRank = nextChoice
                          ? (nextChoice.castRank ?? nextChoice.rank)
                          : spell.rank === 0
                            ? cantripCastRank(draft.level)
                            : spell.rank;
                        updateActiveFavorite(
                          buildSpellFavorite({
                            spell,
                            group,
                            attack: profile.attack,
                            castRank: nextRank,
                            amped: nextChoice?.resource === "amp",
                            strike,
                          })
                        );
                      }
                    }}
                  >
                    {options.map((option) => {
                      const effectiveRank = option.castRank ?? option.rank;
                      return (
                        <option
                          key={`${option.rank}-${option.resource}-${effectiveRank}`}
                          value={castOptionValue(option)}
                        >
                          Rank {option.rank} ·{" "}
                          {option.resource === "amp" ? "Amp (1 Focus)" : option.resource}
                          {effectiveRank !== option.rank ? ` · cast at rank ${effectiveRank}` : ""}
                        </option>
                      );
                    })}
                  </select>
                ) : null}
                {group === "Innate" && options[0] ? (
                  <span className="tiny muted">
                    {options[0].remaining === null ? "At will" : `${options[0].remaining} left`}
                  </span>
                ) : null}
                {canEdit && spell && group !== "Rituals" && available.length ? (
                  <button
                    type="button"
                    className="pb-small-button is-primary"
                    onClick={() => void cast(spell, group)}
                  >
                    Cast
                  </button>
                ) : null}
                {restorable && spell ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    onClick={() => void restore(spell, group)}
                  >
                    Restore
                  </button>
                ) : null}
                {canEdit && spell && sustains ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    onClick={() => void toggleSustain(spell, group)}
                  >
                    {sustained ? "End sustain" : "Sustain"}
                  </button>
                ) : null}
                {canEdit && spell && group === "Rituals" ? (
                  <>
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() => setRitualView(spell)}
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() => rollRitual(spell)}
                    >
                      <RollMark /> Primary check
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })
      ) : (
        <p className="pb-empty">No spells recorded.</p>
      )}
    </div>
  );
}

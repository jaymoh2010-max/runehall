import { useMemo, useRef, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import type {
  CharacterContext,
  CharacterDraft,
  CharacterRecord,
  DerivedCharacter,
  DiceRollMeta,
} from "../../../shared/types";
import { normalizeCharacterDraft, signed } from "../../../shared/rules";
import { applyHpEditToDraft } from "../../../shared/damage";
import { applyConditionChanges } from "../../../shared/conditions";
import { setFocusPoints } from "../../../shared/refocus";
import {
  cantripCastRank,
  setSlotPipsUsed,
  spellAttackMode,
  spellRollParts,
} from "../../../shared/spellcasting";
import { beginSustainedSpell, spellNeedsSustain } from "../../../shared/sustain";
import { api, ApiError } from "../../api";
import { useConditionOptions } from "../../conditionOptions";
import { errorMessage, useToasts } from "../../stores";
import { getSocket } from "../../socket";
import { ActionCost } from "../ui";
import { spellFavoriteProfile, spellPartRollMeta } from "../sheet/sheetFavorites";
import {
  castChoiceFromValue,
  castOptionValue,
  castSheetSpell,
  sheetSpellCastOptions,
  sheetSpellEntries,
} from "../sheet/sheetSpells";
import {
  addConditionEntry,
  conditionTakesValue,
  pipTarget,
  spellSlotRows,
  stepConditionValue,
} from "./phoneSheet";

export type PhoneRoll = (
  formula: string,
  label: string,
  options?: { meta?: DiceRollMeta; upgradeSuccess?: boolean }
) => void;

export type PhoneSave = (
  mutate: (draft: CharacterDraft) => CharacterDraft | null,
  options?: { success?: string }
) => Promise<CharacterDraft | null>;

/**
 * Saves from the phone sheet go through the same revision-checked PUT as the
 * full sheet. Saves are serialized: while one is in flight, controls are
 * disabled rather than queued, so a stale draft can never overwrite a newer
 * one. A 409 adopts the server's copy and asks the player to retry.
 */
export function usePhoneSheetSave(character: CharacterRecord | null): {
  record: CharacterRecord | null;
  saving: boolean;
  save: PhoneSave;
} {
  const toast = useToasts((state) => state.push);
  const [local, setLocal] = useState<CharacterRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const record =
    character &&
    local &&
    local.id === character.id &&
    Number(local.revision) > Number(character.revision)
      ? local
      : character;
  const recordRef = useRef(record);
  recordRef.current = record;

  const save: PhoneSave = async (mutate, options = {}) => {
    const current = recordRef.current;
    if (!current || savingRef.current) return null;
    const mutated = mutate(current.data);
    if (!mutated) return null;
    const next = normalizeCharacterDraft(mutated, mutated.name);
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await api<{ character: CharacterRecord }>(`/api/characters/${current.id}`, {
        method: "PUT",
        body: { data: next, expectedRevision: current.revision },
      });
      recordRef.current = result.character;
      setLocal(result.character);
      if (options.success) toast(options.success, "success");
      return result.character.data;
    } catch (err) {
      const payload =
        err instanceof ApiError && err.status === 409
          ? (err.payload as { character?: CharacterRecord } | null)
          : null;
      if (payload?.character) {
        recordRef.current = payload.character;
        setLocal(payload.character);
        toast("Your sheet changed elsewhere. It has been refreshed; try again.", "info");
      } else {
        toast(errorMessage(err), "error");
      }
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return { record, saving, save };
}

export function PhoneHpControls({
  derived,
  saving,
  save,
}: {
  derived: DerivedCharacter;
  saving: boolean;
  save: PhoneSave;
}) {
  const toast = useToasts((state) => state.push);
  const [amount, setAmount] = useState("");
  const value = Math.max(0, Math.round(Number(amount) || 0));
  const disabled = saving || value <= 0;

  const apply = async (kind: "damage" | "heal" | "temp") => {
    if (value <= 0) return;
    let notes: string[] = [];
    const saved = await save((draft) => {
      if (kind === "temp") {
        return { ...draft, play: { ...draft.play, tempHp: value } };
      }
      const result = applyHpEditToDraft(
        draft,
        derived.maxHp,
        kind === "damage" ? { type: "damage", amount: value } : { type: "heal", amount: value }
      );
      notes = result.notes;
      return result.draft;
    });
    if (!saved) return;
    setAmount("");
    const summary =
      kind === "damage"
        ? `Took ${value} damage.`
        : kind === "heal"
          ? `Healed ${value} HP.`
          : `Temporary HP set to ${value}.`;
    toast([summary, ...notes].join(" "), "success");
  };

  return (
    <div className="play-hp-controls">
      <label className="play-hp-amount">
        <span className="sr-only">HP amount</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="Amount"
          aria-label="HP amount"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="play-touch-button is-compact is-damage"
        disabled={disabled}
        onClick={() => void apply("damage")}
      >
        Damage
      </button>
      <button
        type="button"
        className="play-touch-button is-compact is-heal"
        disabled={disabled}
        onClick={() => void apply("heal")}
      >
        Heal
      </button>
      <button
        type="button"
        className="play-touch-button is-compact"
        disabled={disabled}
        onClick={() => void apply("temp")}
      >
        Temp
      </button>
    </div>
  );
}

export function PhoneConditions({
  draft,
  derived,
  saving,
  save,
}: {
  draft: CharacterDraft;
  derived: DerivedCharacter;
  saving: boolean;
  save: PhoneSave;
}) {
  const options = useConditionOptions();
  const [name, setName] = useState("");
  const conditions = draft.play.conditions ?? [];

  const commit = (next: (current: CharacterDraft) => CharacterDraft["play"]["conditions"]) =>
    save((current) => applyConditionChanges(current, next(current), { maxHp: derived.maxHp }));

  const add = async () => {
    if (!name) return;
    const saved = await commit((current) =>
      addConditionEntry(current.play.conditions, name, conditionTakesValue(name) ? 1 : null)
    );
    if (saved) setName("");
  };

  return (
    <section className="play-sheet-section" aria-label="Conditions">
      <div className="play-sheet-section-head">
        <h2>Conditions</h2>
      </div>
      {conditions.length ? (
        <ul className="play-condition-list">
          {conditions.map((condition, index) => {
            const valued = typeof condition.value === "number";
            return (
              <li key={`${condition.name}-${index}`} className="play-condition">
                <strong>
                  {condition.name}
                  {valued ? ` ${condition.value}` : ""}
                </strong>
                <div className="play-condition-actions">
                  {valued ? (
                    <>
                      <button
                        type="button"
                        className="play-icon-button"
                        aria-label={`Lower ${condition.name}`}
                        disabled={saving}
                        onClick={() =>
                          void commit((current) =>
                            stepConditionValue(current.play.conditions, index, -1)
                          )
                        }
                      >
                        <Minus size={16} />
                      </button>
                      <button
                        type="button"
                        className="play-icon-button"
                        aria-label={`Raise ${condition.name}`}
                        disabled={saving}
                        onClick={() =>
                          void commit((current) =>
                            stepConditionValue(current.play.conditions, index, 1)
                          )
                        }
                      >
                        <Plus size={16} />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    className="play-icon-button"
                    aria-label={`Remove ${condition.name}`}
                    disabled={saving}
                    onClick={() =>
                      void commit((current) =>
                        current.play.conditions.filter((_entry, at) => at !== index)
                      )
                    }
                  >
                    <X size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="tiny muted">No conditions.</p>
      )}
      <div className="play-condition-add">
        <select
          aria-label="Add condition"
          value={name}
          onChange={(event) => setName(event.target.value)}
        >
          <option value="">Add a condition…</option>
          {options.map((option) => (
            <option key={option.id} value={option.name}>
              {option.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="play-touch-button is-compact"
          disabled={!name || saving}
          onClick={() => void add()}
        >
          Add
        </button>
      </div>
    </section>
  );
}

export function PhoneSpells({
  record,
  context,
  derived,
  saving,
  save,
  onRoll,
  online,
}: {
  record: CharacterRecord;
  context: CharacterContext;
  derived: DerivedCharacter;
  saving: boolean;
  save: PhoneSave;
  onRoll: PhoneRoll;
  online: boolean;
}) {
  const toast = useToasts((state) => state.push);
  const draft = record.data;
  const [choices, setChoices] = useState<Record<string, string>>({});
  const entries = useMemo(
    () =>
      sheetSpellEntries(draft, context, {
        grantedSpells: derived.grantedSpells ?? [],
        animistApparitions: derived.animistApparitions ?? null,
      }).filter((entry) => entry.spell && !entry.spell.ritual),
    [context, derived.animistApparitions, derived.grantedSpells, draft]
  );
  const slots = spellSlotRows(derived, draft);
  const focusMax = derived.focusPointsMax;
  if (!entries.length && !slots.length && focusMax <= 0) return null;

  const cast = async (entryKey: string, group: string, spellId: string) => {
    const spell = context.spells[spellId];
    if (!spell) return;
    let castLine = "";
    let effectiveRank = 0;
    const saved = await save((current) => {
      const options = sheetSpellCastOptions(spell, group, current, context, derived);
      const value = choices[entryKey] ?? (options[0] ? castOptionValue(options[0]) : "");
      const choice = castChoiceFromValue(value);
      if (!choice) {
        toast("No spell resource is available for that spell.", "error");
        return null;
      }
      const result = castSheetSpell(current, spell, group, context, choice, derived);
      if (!result) {
        toast("That spell has no uses left at the selected rank.", "error");
        return null;
      }
      effectiveRank = result.option.castRank ?? result.option.rank;
      const downcast = effectiveRank !== result.option.rank;
      const amped = result.option.resource === "amp";
      castLine = `${current.name} casts ${spell.name} at rank ${effectiveRank}${downcast ? ` using a rank ${result.option.rank} slot` : ""}${amped ? " (amped)" : ""} (${result.option.label}).`;
      return spellNeedsSustain(spell)
        ? beginSustainedSpell(result.draft, spell, effectiveRank).draft
        : result.draft;
    });
    if (!saved) return;
    toast(`Cast ${spell.name} at rank ${effectiveRank}.`, "success");
    if (record.campaignId && online) {
      getSocket().emit("chat:send", {
        campaignId: record.campaignId,
        content: castLine,
        visibility: "all",
      });
    }
  };

  return (
    <section className="play-sheet-section" aria-label="Spells">
      <div className="play-sheet-section-head">
        <h2>Spells</h2>
        <span className="tiny muted">
          {derived.spellDc !== null ? `DC ${derived.spellDc}` : ""}
          {derived.spellAttack !== null ? ` · attack ${signed(derived.spellAttack)}` : ""}
        </span>
      </div>
      {focusMax > 0 ? (
        <div className="play-slot-row">
          <span>Focus</span>
          <div className="play-slot-pips">
            {Array.from({ length: focusMax }).map((_pip, pip) => (
              <button
                key={pip}
                type="button"
                className={draft.play.focusPoints > pip ? "is-filled" : ""}
                aria-label={`Set focus points to ${pip + 1}`}
                disabled={saving}
                onClick={() =>
                  void save((current) =>
                    setFocusPoints(current, pipTarget(current.play.focusPoints, pip))
                  )
                }
              />
            ))}
          </div>
          <span className="tiny muted">
            {draft.play.focusPoints}/{focusMax}
          </span>
        </div>
      ) : null}
      {slots.map((slot) => (
        <div className="play-slot-row" key={slot.rank}>
          <span>Rank {slot.rank}</span>
          <div className="play-slot-pips">
            {Array.from({ length: slot.total }).map((_pip, pip) => (
              <button
                key={pip}
                type="button"
                className={slot.used > pip ? "is-used" : "is-filled"}
                aria-label={`Set rank ${slot.rank} slots used to ${pip + 1}`}
                disabled={saving}
                onClick={() =>
                  void save((current) => {
                    const used = Math.round(
                      Number(current.spells.slotsUsed[String(slot.rank)]) || 0
                    );
                    return setSlotPipsUsed(current, slot.rank, pipTarget(used, pip));
                  })
                }
              />
            ))}
          </div>
          <span className="tiny muted">
            {slot.total - slot.used}/{slot.total} left
          </span>
        </div>
      ))}
      <ul className="play-spell-list">
        {entries.map(({ group, spell, id }) => {
          const key = `${group}:${id}`;
          const options = sheetSpellCastOptions(spell, group, draft, context, derived);
          const selected = choices[key] ?? (options[0] ? castOptionValue(options[0]) : "");
          const choice = castChoiceFromValue(selected);
          const option = options.find((entry) => castOptionValue(entry) === selected);
          const available = Boolean(option && (option.remaining === null || option.remaining > 0));
          const castRank = choice
            ? (choice.castRank ?? choice.rank)
            : spell.rank === 0
              ? cantripCastRank(draft.level)
              : spell.rank;
          const profile = spellFavoriteProfile(group, derived);
          const parts = spellRollParts(spell, castRank, { amped: choice?.resource === "amp" });
          // Spells that Strike with a weapon stay on the full sheet's weapon picker.
          const attacks = spellAttackMode(spell) === "spell";
          return (
            <li key={key} className="play-spell">
              <div className="play-spell-head">
                <div>
                  <strong>{spell.name}</strong>
                  <span className="tiny muted">
                    {group} · {spell.rank === 0 ? "Cantrip" : `Rank ${spell.rank}`}
                    {spell.defense?.save
                      ? ` · ${spell.defense.basic ? "basic " : ""}${spell.defense.save}`
                      : ""}
                  </span>
                </div>
                {spell.actions ? (
                  <ActionCost actions={spell.actions} actionType={spell.actionType} />
                ) : null}
              </div>
              <div className="play-spell-actions">
                {options.length > 1 ? (
                  <select
                    aria-label={`${spell.name} casting resource`}
                    value={selected}
                    onChange={(event) =>
                      setChoices((current) => ({ ...current, [key]: event.target.value }))
                    }
                  >
                    {options.map((entry) => (
                      <option key={castOptionValue(entry)} value={castOptionValue(entry)}>
                        {entry.label}
                      </option>
                    ))}
                  </select>
                ) : option ? (
                  <span className="tiny muted">{option.label}</span>
                ) : null}
                <button
                  type="button"
                  className="play-touch-button is-compact is-cast"
                  aria-label={`Cast ${spell.name}`}
                  disabled={saving || !available}
                  onClick={() => void cast(key, group, id)}
                >
                  Cast
                </button>
                {attacks && profile.attack !== null ? (
                  <button
                    type="button"
                    className="play-touch-button is-compact"
                    aria-label={`${spell.name} spell attack ${signed(profile.attack)}`}
                    onClick={() =>
                      onRoll(`1d20${signed(profile.attack ?? 0)}`, `${spell.name} spell attack`, {
                        meta: { rollKind: "attack" },
                      })
                    }
                  >
                    {signed(profile.attack)}
                  </button>
                ) : null}
                {parts.map((part) => (
                  <button
                    key={`${part.label}-${part.formula}`}
                    type="button"
                    className="play-touch-button is-compact"
                    aria-label={`${spell.name} ${part.label} ${part.formula}`}
                    onClick={() =>
                      onRoll(part.formula, part.rollLabel, {
                        meta: spellPartRollMeta(part),
                      })
                    }
                  >
                    {part.label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

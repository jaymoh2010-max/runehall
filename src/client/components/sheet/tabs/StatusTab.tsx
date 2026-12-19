import type { ConditionRef } from "../../../../shared/types";
import { Link } from "react-router-dom";
import { Dices, Plus, X } from "lucide-react";
import type {
  CharacterAffliction,
  CharacterDraft,
  CharacterRecord,
  DerivedCharacter,
} from "../../../../shared/types";
import { titleCase } from "../../../../shared/rules";
import { afflictionTypeLabel, formatAfflictionDuration } from "../../../../shared/afflictions";
import {
  RECOVERY_ACTIVITIES,
  recoveryActivityLabel,
  type RecoveryActivity,
} from "../../../../shared/recovery";
import { REFOCUS_MINUTES, type RefocusResult } from "../../../../shared/refocus";
import { TurnEffectsEditor } from "../../table/TurnEffectsEditor";
import { Tag } from "../../ui";
import { RollMark, type RecoveryResult, type RefocusOutcome } from "../sheetParts";
import type { Dispatch, SetStateAction } from "react";

/* The Status tab of the character sheet, split out of CharacterSheetView.tsx. */

export interface StatusTabProps {
  activeConditions: string[];
  addCondition: () => void;
  canEdit: boolean;
  canRunRefocus: boolean;
  character: CharacterRecord;
  conditionDuration: string;
  conditionName: string;
  conditionValue: string;
  conditions: ConditionRef[];
  derived: DerivedCharacter;
  destroyThrall: boolean;
  draft: CharacterDraft;
  hasGraveSpellsFeature: boolean;
  isEncumberedByBulk: boolean;
  openAfflictionForm: () => void;
  persist: (
    next: CharacterDraft | ((current: CharacterDraft) => CharacterDraft),
    options?: { silent?: boolean }
  ) => Promise<boolean>;
  recoveryActivity: RecoveryActivity;
  recoveryBusy: boolean;
  recoveryDc: string;
  recoveryDcs: number[];
  recoveryHasBattleMedicine: boolean;
  recoveryMedicineRank: number;
  recoveryResult: RecoveryResult | null;
  recoveryTargetId: string;
  recoveryTargets: CharacterRecord[];
  refocusBusy: boolean;
  refocusHint: string;
  refocusPreview: RefocusResult;
  refocusResult: RefocusOutcome | null;
  removeAffliction: (affliction: CharacterAffliction) => Promise<void>;
  removeCondition: (index: number) => void;
  rollAfflictionSave: (affliction: CharacterAffliction) => void;
  runRecovery: () => Promise<void>;
  runRefocus: () => Promise<void>;
  saving: boolean;
  setConditionDuration: Dispatch<SetStateAction<string>>;
  setConditionName: Dispatch<SetStateAction<string>>;
  setConditionValue: Dispatch<SetStateAction<string>>;
  setDestroyThrall: Dispatch<SetStateAction<boolean>>;
  setRecoveryActivity: Dispatch<SetStateAction<RecoveryActivity>>;
  setRecoveryDc: Dispatch<SetStateAction<string>>;
  setRecoveryResult: Dispatch<SetStateAction<RecoveryResult | null>>;
  setRecoveryTargetId: Dispatch<SetStateAction<string>>;
  setTempHp: (value: number) => void;
  setTempHpInput: Dispatch<SetStateAction<string>>;
  tempHpInput: string;
}

export function StatusTab({
  activeConditions,
  addCondition,
  canEdit,
  canRunRefocus,
  character,
  conditionDuration,
  conditionName,
  conditionValue,
  conditions,
  derived,
  destroyThrall,
  draft,
  hasGraveSpellsFeature,
  isEncumberedByBulk,
  openAfflictionForm,
  persist,
  recoveryActivity,
  recoveryBusy,
  recoveryDc,
  recoveryDcs,
  recoveryHasBattleMedicine,
  recoveryMedicineRank,
  recoveryResult,
  recoveryTargetId,
  recoveryTargets,
  refocusBusy,
  refocusHint,
  refocusPreview,
  refocusResult,
  removeAffliction,
  removeCondition,
  rollAfflictionSave,
  runRecovery,
  runRefocus,
  saving,
  setConditionDuration,
  setConditionName,
  setConditionValue,
  setDestroyThrall,
  setRecoveryActivity,
  setRecoveryDc,
  setRecoveryResult,
  setRecoveryTargetId,
  setTempHp,
  setTempHpInput,
  tempHpInput,
}: StatusTabProps) {
  return (
    <div className="pb-stack">
      <div className="pb-status-head">
        <h3>Conditions</h3>
        <span>Tracked by hand</span>
      </div>
      <div className="pb-condition-list">
        {activeConditions.length ? (
          <>
            {draft.play.conditions.map((condition, index) => (
              <div className="pb-condition" key={`${condition.name}-${index}`}>
                <Tag tone="red">
                  {condition.name}
                  {condition.value ? ` ${condition.value}` : ""}
                  {condition.duration ? ` (${condition.duration}r)` : ""}
                </Tag>
                {canEdit ? (
                  <button
                    type="button"
                    aria-label={`Remove ${condition.name}`}
                    onClick={() => removeCondition(index)}
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>
            ))}
            {isEncumberedByBulk ? (
              <div className="pb-condition">
                <Tag tone="red">Encumbered</Tag>
                <span className="tiny muted">
                  From carried Bulk ({derived.bulk.total}/{derived.bulk.capacity}): Clumsy 1 and −10
                  feet Speed.
                </span>
              </div>
            ) : null}
          </>
        ) : (
          <p className="pb-empty">No conditions.</p>
        )}
      </div>
      {canEdit ? (
        <div className="pb-condition-form">
          <input
            list="pb-condition-options"
            value={conditionName}
            placeholder="Condition"
            aria-label="Condition name"
            onChange={(event) => setConditionName(event.target.value)}
          />
          <datalist id="pb-condition-options">
            {conditions.map((condition) => (
              <option key={condition.id} value={condition.name} />
            ))}
          </datalist>
          <input
            type="number"
            value={conditionValue}
            placeholder="Value"
            aria-label="Condition value"
            onChange={(event) => setConditionValue(event.target.value)}
          />
          <input
            type="number"
            value={conditionDuration}
            placeholder="Rounds"
            aria-label="Condition duration in rounds"
            onChange={(event) => setConditionDuration(event.target.value)}
          />
          <button type="button" className="pb-small-button is-primary" onClick={addCondition}>
            Add
          </button>
        </div>
      ) : null}
      <p className="pb-hint">
        Conditions affect the character math. Frightened and round durations tick at the end of the
        turn; hour- and day-long durations remain manual. A dying character with Hero Points is
        prompted before the recovery roll.
      </p>
      <div className="pb-subsection" data-testid="refocus-panel">
        <div className="pb-status-head">
          <h3>Refocus</h3>
          <span>10-minute exploration activity · out of combat</span>
        </div>
        {derived.focusPointsMax <= 0 ? (
          <p className="pb-hint">
            This character has no focus pool, so there is nothing to Refocus.
          </p>
        ) : (
          <>
            <div className="pb-refocus-row">
              <span className="pb-refocus-focus">
                Focus{" "}
                <strong>
                  {draft.play.focusPoints} / {derived.focusPointsMax}
                </strong>
              </span>
              <span className="pb-refocus-actions">
                <span className="tiny muted">{REFOCUS_MINUTES} minutes</span>
                <button
                  type="button"
                  className="pb-small-button is-primary"
                  disabled={!canRunRefocus}
                  onClick={() => void runRefocus()}
                >
                  {refocusBusy ? "Refocusing…" : "Refocus"}
                </button>
              </span>
            </div>
            {hasGraveSpellsFeature && !refocusPreview.fullRefill ? (
              <label className="pb-refocus-check">
                <input
                  type="checkbox"
                  checked={destroyThrall}
                  disabled={!canEdit || saving || refocusBusy}
                  onChange={(event) => setDestroyThrall(event.target.checked)}
                />
                <span>Destroy a thrall when you begin (Grave Spells: regain 2 Focus Points)</span>
              </label>
            ) : null}
            <p className="pb-hint">{refocusHint}</p>
            {refocusResult ? (
              <div className="pb-recovery-result pb-refocus-result" role="status">
                <strong>Refocus complete</strong>
                <span>
                  Focus {refocusResult.focusBefore} → {refocusResult.focusAfter} /{" "}
                  {refocusResult.focusMax}
                </span>
                {refocusResult.notes.map((note) => (
                  <span key={note}>{note}</span>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
      <div className="pb-subsection">
        <div className="pb-status-head">
          <h3>Recovery</h3>
          <span>Server-rolled Medicine</span>
        </div>
        <div className="pb-recovery-activities">
          {RECOVERY_ACTIVITIES.map((activity) => (
            <button
              key={activity}
              type="button"
              className={`pb-small-button ${recoveryActivity === activity ? "is-primary" : ""}`}
              disabled={
                !canEdit ||
                saving ||
                (activity !== "stabilize" && recoveryMedicineRank < 1) ||
                (activity === "battle-medicine" && !recoveryHasBattleMedicine)
              }
              onClick={() => {
                setRecoveryActivity(activity);
                setRecoveryDc("");
                setRecoveryResult(null);
              }}
            >
              {recoveryActivityLabel(activity)}
            </button>
          ))}
        </div>
        <div className="pb-recovery-form">
          <label className="pb-inline-field">
            <span>Target</span>
            <select
              value={recoveryTargetId || character.id}
              disabled={!canEdit || recoveryBusy || saving}
              onChange={(event) => {
                setRecoveryTargetId(event.target.value);
                setRecoveryResult(null);
              }}
            >
              <option value={character.id}>{character.name} (self)</option>
              {recoveryTargets.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.summary ? ` (HP ${entry.summary.currentHp}/${entry.summary.hp})` : ""}
                </option>
              ))}
            </select>
          </label>
          {recoveryActivity !== "stabilize" ? (
            <label className="pb-inline-field">
              <span>DC</span>
              <select
                value={recoveryDc || String(recoveryDcs[0] ?? "")}
                disabled={!canEdit || recoveryBusy || saving || !recoveryDcs.length}
                onChange={(event) => setRecoveryDc(event.target.value)}
              >
                {recoveryDcs.map((entry) => (
                  <option key={entry} value={entry}>
                    DC {entry}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="pb-hint">
              The server verifies the target is dying and computes the DC.
            </span>
          )}
          <button
            type="button"
            className="pb-small-button is-primary"
            disabled={
              !canEdit ||
              saving ||
              recoveryBusy ||
              (recoveryActivity !== "stabilize" && !recoveryDcs.length) ||
              (recoveryActivity === "battle-medicine" && !recoveryHasBattleMedicine)
            }
            onClick={() => void runRecovery()}
          >
            <RollMark />{" "}
            {recoveryBusy ? "Rolling…" : `Roll ${recoveryActivityLabel(recoveryActivity)}`}
          </button>
        </div>
        <p className="pb-hint">
          Treat Wounds and Battle Medicine use this character&apos;s Medicine modifier. Stabilize is
          untrained and requires a dying target. Battle Medicine immunity lasts 1 day (1 hour with
          Robust Health) and expires automatically.
        </p>
        {recoveryResult ? (
          <div className="pb-recovery-result">
            <strong>
              {recoveryActivityLabel(recoveryResult.activity)} on {recoveryResult.targetName}
            </strong>
            <span>
              DC {recoveryResult.dc} · {recoveryResult.degree.replace("-", " ")} · Medicine{" "}
              {recoveryResult.roll.total}
            </span>
            {recoveryResult.healed ? <span>Healed {recoveryResult.healed} HP.</span> : null}
            {recoveryResult.damage ? <span>Dealt {recoveryResult.damage} damage.</span> : null}
            {recoveryResult.notes.map((note) => (
              <span key={note}>{note}</span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="pb-subsection">
        <div className="pb-status-head">
          <h3>Turn effects</h3>
          <span>Start / end of turn</span>
        </div>
        <div className="pb-temp-hp">
          <label className="pb-inline-field">
            <span>Temp HP</span>
            <input
              type="number"
              min={0}
              max={1_000}
              value={tempHpInput}
              aria-label="Temporary hit points"
              onChange={(event) => setTempHpInput(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="pb-small-button is-primary"
            disabled={!canEdit}
            onClick={() => setTempHp(Number(tempHpInput) || 0)}
          >
            Set
          </button>
          <button
            type="button"
            className="pb-small-button"
            disabled={!canEdit}
            onClick={() => {
              setTempHpInput("0");
              setTempHp(0);
            }}
          >
            Clear
          </button>
        </div>
        <TurnEffectsEditor
          value={{
            fastHealing: draft.play.fastHealing,
            fastHealingActive: draft.play.fastHealingActive,
            fastHealingNote: draft.play.fastHealingNote,
            regeneration: draft.play.regeneration,
            regenerationActive: draft.play.regenerationActive,
            regenerationNote: draft.play.regenerationNote,
            regenerationDeactivatedBy: draft.play.regenerationDeactivatedBy,
            persistentDamage: draft.play.persistentDamage,
          }}
          disabled={!canEdit || saving}
          onChange={(next) =>
            void persist((currentDraft) => ({
              ...currentDraft,
              play: { ...currentDraft.play, ...next },
            }))
          }
        />
        <p className="pb-hint">
          Fast healing and regeneration apply at the start of the turn; persistent damage rolls at
          the end. <strong>End turn</strong> uses these values.
        </p>
      </div>
      <div className="pb-subsection">
        <div className="pb-status-head">
          <h3>Afflictions</h3>
          {canEdit ? (
            <button type="button" className="pb-small-button" onClick={openAfflictionForm}>
              <Plus size={12} /> Add affliction
            </button>
          ) : null}
        </div>
        {draft.play.afflictions.length ? (
          <div className="pb-affliction-list">
            {draft.play.afflictions.map((affliction) => (
              <div className="pb-affliction" key={affliction.id}>
                <div className="pb-affliction-head">
                  <Tag
                    tone={
                      affliction.type === "curse"
                        ? "violet"
                        : affliction.type === "disease"
                          ? "green"
                          : "red"
                    }
                  >
                    {afflictionTypeLabel(affliction.type)}
                  </Tag>
                  <strong>{affliction.name}</strong>
                  <span className="tiny muted">
                    Stage {affliction.stage}/{affliction.stageMax} · DC {affliction.dc}{" "}
                    {titleCase(affliction.save)}
                  </span>
                </div>
                <div className="pb-affliction-meta">
                  {affliction.onsetRemaining !== null && affliction.onsetRemaining > 0 ? (
                    <span className="tiny muted">
                      Onset: {affliction.onsetRemaining} round
                      {affliction.onsetRemaining === 1 ? "" : "s"} left
                    </span>
                  ) : affliction.interval ? (
                    <span className="tiny muted">Save every {affliction.interval}</span>
                  ) : (
                    <span className="tiny muted">No periodic save</span>
                  )}
                  <span className="tiny muted">
                    {affliction.duration
                      ? affliction.durationRemaining === null
                        ? `Max ${affliction.duration} (manual)`
                        : formatAfflictionDuration(affliction.durationRemaining)
                      : "Until cured"}
                  </span>
                  {affliction.virulent ? (
                    <span className="tiny muted">
                      Virulent
                      {affliction.virulentSuccesses ? " · one success banked" : ""}
                    </span>
                  ) : null}
                </div>
                {affliction.notes ? <p className="tiny muted">{affliction.notes}</p> : null}
                <div className="pb-affliction-actions">
                  {affliction.sourceId ? (
                    <Link
                      className="pb-link tiny"
                      to={`/library/affliction/${affliction.sourceId}`}
                    >
                      Compendium
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="pb-small-button"
                    disabled={!canEdit}
                    onClick={() => rollAfflictionSave(affliction)}
                  >
                    <Dices size={12} /> Roll {titleCase(affliction.save)} save
                  </button>
                  <button
                    type="button"
                    className="pb-small-button"
                    disabled={!canEdit}
                    onClick={() => void removeAffliction(affliction)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="pb-empty">No active afflictions.</p>
        )}
        <p className="pb-hint">
          A long rest advances timed maximum durations by eight hours and ends an affliction whose
          maximum duration runs out.
        </p>
      </div>
    </div>
  );
}

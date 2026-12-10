import { useEffect, useState } from "react";
import { validateFormula } from "../../../shared/dice";
import { DAMAGE_TYPES, DEFAULT_DAMAGE_TYPE } from "../../../shared/damageDefenses";
import {
  newPersistentDamageId,
  PERSISTENT_DAMAGE_DC,
  persistentDamageLabel,
} from "../../../shared/persistentDamage";
import type { PersistentDamageInstance, TokenTurnEffects } from "../../../shared/types";
import { Button, Tag } from "../ui";

export type TurnEffectFields = Pick<
  TokenTurnEffects,
  | "fastHealing"
  | "fastHealingActive"
  | "fastHealingNote"
  | "regeneration"
  | "regenerationActive"
  | "regenerationNote"
  | "regenerationDeactivatedBy"
  | "persistentDamage"
>;

function clampInt(value: unknown, min: number, max: number): number {
  const number = Math.round(Number(value) || 0);
  return Math.max(min, Math.min(max, number));
}

function EffectNumber({
  label,
  value,
  onCommit,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const next = clampInt(draft, 0, 1_000);
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <label className="turn-effects-field">
      <span>{label}</span>
      <input
        type="number"
        min={0}
        max={1_000}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

function EffectText({
  label,
  value,
  onCommit,
  disabled,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <label className="turn-effects-field">
      <span>{label}</span>
      <input
        value={draft}
        disabled={disabled}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const next = draft.trim();
          if (next !== value) onCommit(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

/**
 * Shared editor for character play fields and unlinked-token turn effects.
 * The values are resolved by the existing start/end-of-turn pipeline.
 */
export function TurnEffectsEditor({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: TurnEffectFields;
  onChange: (next: TurnEffectFields) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [formula, setFormula] = useState("1d6");
  const [type, setType] = useState(DEFAULT_DAMAGE_TYPE);
  const [dc, setDc] = useState(String(PERSISTENT_DAMAGE_DC));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const commit = (patch: Partial<TurnEffectFields>) => {
    onChange({ ...value, ...patch });
  };

  const addPersistent = () => {
    const check = validateFormula(formula.trim());
    if (!check.ok) {
      setError(check.error ?? "Enter a valid damage formula.");
      return;
    }
    const entry: PersistentDamageInstance = {
      id: newPersistentDamageId(),
      formula: formula.trim(),
      type: type || DEFAULT_DAMAGE_TYPE,
      dc: clampInt(dc, 1, 30),
      notes: note.trim().slice(0, 500),
    };
    commit({ persistentDamage: [...value.persistentDamage, entry].slice(0, 20) });
    setNote("");
    setError("");
  };

  return (
    <div className={`turn-effects-editor ${compact ? "is-compact" : ""}`}>
      <div className="turn-effects-grid">
        <EffectNumber
          label="Fast healing"
          value={value.fastHealing}
          disabled={disabled}
          onCommit={(next) => commit({ fastHealing: next })}
        />
        <label className="turn-effects-check">
          <input
            type="checkbox"
            checked={value.fastHealingActive}
            disabled={disabled}
            onChange={(event) => commit({ fastHealingActive: event.target.checked })}
          />
          <span>Active</span>
        </label>
        <EffectText
          label="Fast healing note"
          value={value.fastHealingNote}
          disabled={disabled}
          onCommit={(next) => commit({ fastHealingNote: next })}
        />
        <EffectNumber
          label="Regeneration"
          value={value.regeneration}
          disabled={disabled}
          onCommit={(next) => commit({ regeneration: next })}
        />
        <label className="turn-effects-check">
          <input
            type="checkbox"
            checked={value.regenerationActive}
            disabled={disabled}
            onChange={(event) => commit({ regenerationActive: event.target.checked })}
          />
          <span>Active</span>
        </label>
        <EffectText
          label="Regeneration note"
          value={value.regenerationNote}
          disabled={disabled}
          onCommit={(next) => commit({ regenerationNote: next })}
        />
      </div>
      <EffectText
        label="Regeneration deactivated by"
        value={value.regenerationDeactivatedBy.join(", ")}
        disabled={disabled}
        onCommit={(next) =>
          commit({
            regenerationDeactivatedBy: next
              .split(",")
              .map((entry) => entry.trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 10),
          })
        }
      />
      <div className="turn-effects-persistent">
        <div className="turn-effects-heading">
          <strong>Persistent damage</strong>
          <span className="tiny muted">Rolled at end of turn, then a flat check per type.</span>
        </div>
        {value.persistentDamage.length ? (
          <div className="turn-effects-list">
            {value.persistentDamage.map((entry) => (
              <div className="turn-effects-item" key={entry.id}>
                <Tag tone="red">{persistentDamageLabel(entry)}</Tag>
                <span className="tiny muted">DC {entry.dc}</span>
                {entry.notes ? <span className="tiny muted">{entry.notes}</span> : null}
                <button
                  type="button"
                  className="turn-effects-remove"
                  aria-label={`Remove persistent ${entry.type} damage`}
                  disabled={disabled}
                  onClick={() =>
                    commit({
                      persistentDamage: value.persistentDamage.filter(
                        (candidate) => candidate.id !== entry.id
                      ),
                    })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="tiny muted">No persistent damage.</p>
        )}
        <div className="turn-effects-add">
          <input
            value={formula}
            disabled={disabled}
            aria-label="Persistent damage formula"
            placeholder="1d6"
            onChange={(event) => setFormula(event.target.value)}
          />
          <select
            value={type}
            disabled={disabled}
            aria-label="Persistent damage type"
            onChange={(event) => setType(event.target.value)}
          >
            <option value={DEFAULT_DAMAGE_TYPE}>untyped</option>
            {DAMAGE_TYPES.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={30}
            value={dc}
            disabled={disabled}
            aria-label="Persistent damage flat-check DC"
            onChange={(event) => setDc(event.target.value)}
          />
          <input
            value={note}
            disabled={disabled}
            aria-label="Persistent damage note"
            placeholder="Note (optional)"
            onChange={(event) => setNote(event.target.value)}
          />
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={addPersistent}
          >
            Add
          </Button>
        </div>
        {error ? <p className="turn-effects-error">{error}</p> : null}
      </div>
    </div>
  );
}

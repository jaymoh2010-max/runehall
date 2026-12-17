import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  ChatMessage,
  RollApplyEffect,
  RollApplyPreview,
  RollResult,
  Token,
} from "../../../shared/types";
import {
  DAMAGE_MATERIALS,
  DAMAGE_TYPE_GROUPS,
  DEFAULT_DAMAGE_TYPE,
} from "../../../shared/damageDefenses";
import { useConditionOptions } from "../../conditionOptions";
import { getSocket } from "../../socket";
import { useToasts } from "../../stores";
import { Button, Modal, Tag } from "../ui";

type ApplyKind = "damage" | "heal" | "condition";

type PreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; previews: RollApplyPreview[] }
  | { status: "error"; error: string };

function initialKind(roll: RollResult): ApplyKind {
  const label = (roll.label ?? "").toLowerCase();
  if (roll.rollKind === "heal" || /\bheal(?:ing)?\b/.test(label)) return "heal";
  return "damage";
}

function looksLikeDamage(roll: RollResult): boolean {
  return roll.rollKind === "damage" || /\bdamage\b/i.test(roll.label ?? "");
}

function initialAmount(roll: RollResult, kind: ApplyKind): string {
  if (kind === "heal" || looksLikeDamage(roll)) return String(Math.max(0, Math.round(roll.total)));
  return "";
}

function initialCritical(roll: RollResult): boolean {
  return roll.damage?.critical === true || /\bcritical\b/i.test(roll.label ?? "");
}

function tokenHpLabel(token: Token): string {
  if (token.hpMax === null) return "No HP tracked";
  return `HP ${token.hpCurrent ?? token.hpMax}/${token.hpMax}`;
}

export function RollApplyModal({
  campaignId,
  message,
  roll,
  tokens,
  onClose,
}: {
  campaignId: string;
  message: ChatMessage;
  roll: RollResult;
  tokens: Token[];
  onClose: () => void;
}) {
  const toast = useToasts((state) => state.push);
  const conditionOptions = useConditionOptions();
  const listId = useId();
  const initialKindValue = initialKind(roll);
  const [kind, setKind] = useState<ApplyKind>(initialKindValue);
  const [tokenIds, setTokenIds] = useState<string[]>(() =>
    (roll.targets ?? [])
      .map((target) => target.tokenId)
      .filter(
        (tokenId, index, list) =>
          list.indexOf(tokenId) === index && tokens.some((token) => token.id === tokenId)
      )
  );
  const [amount, setAmount] = useState(() => initialAmount(roll, initialKindValue));
  const [damageType, setDamageType] = useState(
    () => roll.damage?.damageType?.trim().toLowerCase() || DEFAULT_DAMAGE_TYPE
  );
  const [material, setMaterial] = useState(() => roll.damage?.material ?? "");
  const [critical, setCritical] = useState(() => initialCritical(roll));
  const [nonlethal, setNonlethal] = useState(() => roll.damage?.nonlethal === true);
  const [area, setArea] = useState(() => roll.damage?.area === true);
  const [magical, setMagical] = useState(() => roll.damage?.magical === true);
  const [precision, setPrecision] = useState(() => roll.damage?.precision === true);
  const [splash, setSplash] = useState(() => roll.damage?.splash === true);
  const [conditionName, setConditionName] = useState("");
  const [conditionValue, setConditionValue] = useState("");
  const [conditionDuration, setConditionDuration] = useState("");
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const requestRef = useRef(0);

  const sortedTokens = useMemo(
    () => [...tokens].sort((left, right) => left.name.localeCompare(right.name)),
    [tokens]
  );
  const knownDamageType = useMemo(() => {
    const types = DAMAGE_TYPE_GROUPS.flatMap((group) => group.types);
    return !damageType || types.includes(damageType);
  }, [damageType]);
  const missingTargets = useMemo(() => {
    const available = new Set(tokens.map((token) => token.id));
    return (roll.targets ?? []).filter((target) => !available.has(target.tokenId));
  }, [roll.targets, tokens]);

  const effectResult = useMemo(():
    { ok: true; effect: RollApplyEffect } | { ok: false; error: string } => {
    if (kind === "damage") {
      const parsed = Math.round(Number(amount));
      if (amount.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
        return { ok: false, error: "Enter a damage amount greater than zero." };
      }
      const effect: Extract<RollApplyEffect, { kind: "damage" }> = {
        kind: "damage",
        amount: parsed,
        critical,
        nonlethal,
        area,
        magical,
        precision,
        splash,
      };
      const type = damageType.trim().toLowerCase();
      if (type && type !== DEFAULT_DAMAGE_TYPE) effect.damageType = type;
      if (material) effect.material = material;
      return { ok: true, effect };
    }
    if (kind === "heal") {
      const parsed = Math.round(Number(amount));
      if (amount.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
        return { ok: false, error: "Enter a healing amount greater than zero." };
      }
      return { ok: true, effect: { kind: "heal", amount: parsed } };
    }
    const name = conditionName.trim();
    if (!name) return { ok: false, error: "Enter a condition name." };
    const value = conditionValue.trim() === "" ? null : Math.round(Number(conditionValue));
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      return { ok: false, error: "Condition value must be zero or greater." };
    }
    const duration = conditionDuration.trim() === "" ? null : Math.round(Number(conditionDuration));
    if (duration !== null && (!Number.isFinite(duration) || duration < 0)) {
      return { ok: false, error: "Condition duration must be zero or greater." };
    }
    return {
      ok: true,
      effect: { kind: "condition", name, value, duration },
    };
  }, [
    kind,
    amount,
    damageType,
    material,
    critical,
    nonlethal,
    area,
    magical,
    precision,
    splash,
    conditionName,
    conditionValue,
    conditionDuration,
  ]);

  useEffect(() => {
    const sequence = ++requestRef.current;
    if (!tokenIds.length) {
      setPreview({ status: "error", error: "Choose at least one target token." });
      return;
    }
    if (!effectResult.ok) {
      setPreview({ status: "error", error: effectResult.error });
      return;
    }
    if (!getSocket().connected) {
      setPreview({ status: "error", error: "Reconnect before previewing this effect." });
      return;
    }
    setPreview({ status: "loading" });
    getSocket().emit(
      "roll:apply",
      {
        campaignId,
        messageId: message.id,
        tokenIds,
        effect: effectResult.effect,
        preview: true,
      },
      (result) => {
        if (requestRef.current !== sequence) return;
        if (!result) {
          setPreview({ status: "error", error: "Could not preview that effect." });
          return;
        }
        if (!result.ok) {
          setPreview({ status: "error", error: result.error });
          return;
        }
        setPreview({ status: "ready", previews: result.preview });
      }
    );
  }, [campaignId, message.id, tokenIds, effectResult]);

  const toggleToken = (tokenId: string) => {
    setTokenIds((current) =>
      current.includes(tokenId)
        ? current.filter((entry) => entry !== tokenId)
        : [...current, tokenId]
    );
  };

  const confirmApply = () => {
    if (busy || preview.status !== "ready" || !effectResult.ok) return;
    if (!getSocket().connected) {
      toast("Reconnect before applying this effect.", "error");
      return;
    }
    setBusy(true);
    getSocket().emit(
      "roll:apply",
      {
        campaignId,
        messageId: message.id,
        tokenIds,
        effect: effectResult.effect,
        preview: false,
      },
      (result) => {
        setBusy(false);
        if (!result) {
          toast("Could not apply that roll effect.", "error");
          return;
        }
        if (!result.ok) {
          toast(result.error, "error");
          return;
        }
        if (result.undoLabel) toast(`Applied ${result.undoLabel}.`, "success");
        else toast("No HP or condition changes were applied.", "info");
        onClose();
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Apply roll card"
      subtitle="Preview first. Nothing changes until you confirm, and the GM can undo the result."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={confirmApply}
            disabled={busy || preview.status !== "ready"}
          >
            {busy ? "Applying…" : "Confirm apply"}
          </Button>
        </>
      }
    >
      <div className="roll-apply">
        <div className="roll-apply-card">
          <div>
            <strong>{roll.label || "Roll"}</strong>
            <span className="mono tiny muted"> {roll.formula}</span>
          </div>
          <div className="roll-apply-card-total">
            <strong>{roll.total}</strong>
            {roll.targets?.length ? (
              <span className="tiny muted">
                Target: {roll.targets.map((target) => target.name).join(", ")}
              </span>
            ) : (
              <span className="tiny muted">Rolled untargeted</span>
            )}
          </div>
        </div>

        <div className="roll-apply-section">
          <span className="roll-apply-label">Apply as</span>
          <div className="segmented" role="group" aria-label="Effect type">
            {(
              [
                ["damage", "Damage"],
                ["heal", "Heal"],
                ["condition", "Condition"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={kind === value ? "is-active" : ""}
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {kind !== "condition" ? (
          <div className="roll-apply-section">
            <label className="roll-apply-field">
              <span className="tiny muted">
                {kind === "damage" ? "Damage amount" : "Healing amount"}
              </span>
              <input
                type="number"
                min={1}
                step={1}
                aria-label={kind === "damage" ? "Damage amount" : "Healing amount"}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
            {kind === "damage" ? (
              <>
                <label className="roll-apply-field">
                  <span className="tiny muted">Damage type</span>
                  <select
                    aria-label="Damage type"
                    value={damageType}
                    onChange={(event) => setDamageType(event.target.value)}
                  >
                    <option value={DEFAULT_DAMAGE_TYPE}>Untyped</option>
                    {DAMAGE_TYPE_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.types.map((type) => (
                          <option key={type} value={type}>
                            {type.charAt(0).toUpperCase() + type.slice(1)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {!knownDamageType ? (
                      <option value={damageType}>
                        {damageType.charAt(0).toUpperCase() + damageType.slice(1)}
                      </option>
                    ) : null}
                  </select>
                </label>
                <label className="roll-apply-field">
                  <span className="tiny muted">Material</span>
                  <select
                    aria-label="Damage material"
                    value={material}
                    onChange={(event) => setMaterial(event.target.value)}
                  >
                    <option value="">None</option>
                    {DAMAGE_MATERIALS.map((entry) => (
                      <option key={entry} value={entry}>
                        {entry
                          .split("-")
                          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                          .join(" ")}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="roll-apply-options" aria-label="Damage options">
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={critical}
                      onChange={(event) => setCritical(event.target.checked)}
                    />
                    Critical
                  </label>
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={nonlethal}
                      onChange={(event) => setNonlethal(event.target.checked)}
                    />
                    Nonlethal
                  </label>
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={area}
                      onChange={(event) => setArea(event.target.checked)}
                    />
                    Area
                  </label>
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={magical}
                      onChange={(event) => setMagical(event.target.checked)}
                    />
                    Magical
                  </label>
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={precision}
                      onChange={(event) => setPrecision(event.target.checked)}
                    />
                    Precision
                  </label>
                  <label className="tiny">
                    <input
                      type="checkbox"
                      checked={splash}
                      onChange={(event) => setSplash(event.target.checked)}
                    />
                    Splash
                  </label>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <div className="roll-apply-section">
            <label className="roll-apply-field">
              <span className="tiny muted">Condition</span>
              <input
                type="text"
                aria-label="Condition"
                list={`${listId}-conditions`}
                value={conditionName}
                placeholder="e.g. Frightened"
                onChange={(event) => setConditionName(event.target.value)}
              />
              <datalist id={`${listId}-conditions`}>
                {conditionOptions.map((option) => (
                  <option key={option.id} value={option.name} />
                ))}
              </datalist>
            </label>
            <label className="roll-apply-field">
              <span className="tiny muted">Value (optional)</span>
              <input
                type="number"
                min={0}
                step={1}
                aria-label="Condition value"
                value={conditionValue}
                onChange={(event) => setConditionValue(event.target.value)}
              />
            </label>
            <label className="roll-apply-field">
              <span className="tiny muted">Duration in rounds (optional)</span>
              <input
                type="number"
                min={0}
                step={1}
                aria-label="Condition duration"
                value={conditionDuration}
                onChange={(event) => setConditionDuration(event.target.value)}
              />
            </label>
          </div>
        )}

        <div className="roll-apply-section">
          <span className="roll-apply-label">
            Targets <span className="tiny muted">({tokenIds.length} selected)</span>
          </span>
          {missingTargets.length ? (
            <p className="tiny muted">
              Not on the active scene: {missingTargets.map((target) => target.name).join(", ")}.
            </p>
          ) : null}
          {sortedTokens.length ? (
            <div className="roll-apply-targets">
              {sortedTokens.map((token) => {
                const checked = tokenIds.includes(token.id);
                return (
                  <label
                    key={token.id}
                    className={`roll-apply-target ${checked ? "is-selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleToken(token.id)}
                    />
                    <span className="roll-apply-target-copy">
                      <strong>{token.name}</strong>
                      <span className="tiny muted">
                        {tokenHpLabel(token)}
                        {token.conditions.length
                          ? ` · ${token.conditions.map((condition) => condition.name).join(", ")}`
                          : ""}
                        {token.characterId ? " · linked character" : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="tiny muted">
              No tokens are on the active scene. Close this and use the token panel if needed.
            </p>
          )}
        </div>

        <div className="roll-apply-section" aria-live="polite">
          <span className="roll-apply-label">Preview</span>
          {preview.status === "loading" ? (
            <p className="tiny muted">Checking the result…</p>
          ) : preview.status === "error" ? (
            <p className="roll-apply-error">{preview.error}</p>
          ) : preview.status === "ready" ? (
            <div className="roll-apply-previews">
              {preview.previews.map((entry) => {
                const conditionChanged =
                  entry.conditionsBefore.join(",") !== entry.conditionsAfter.join(",");
                return (
                  <div className="roll-apply-preview-row" key={entry.tokenId}>
                    <div className="roll-apply-preview-head">
                      <strong>{entry.name}</strong>
                      <span className="tiny">
                        HP {entry.hpBefore ?? "—"} → {entry.hpAfter ?? "—"}
                        {entry.tempHpBefore || entry.tempHpAfter
                          ? ` · Temp ${entry.tempHpBefore} → ${entry.tempHpAfter}`
                          : ""}
                      </span>
                    </div>
                    {conditionChanged ? (
                      <div className="roll-apply-preview-conditions">
                        <Tag tone="red">{entry.conditionsAfter.join(", ") || "None"}</Tag>
                      </div>
                    ) : null}
                    {entry.notes.length ? (
                      <ul className="roll-apply-notes">
                        {entry.notes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="tiny muted">Choose a target and effect to see the preview.</p>
          )}
        </div>
        <p className="tiny muted">
          Nothing is applied automatically. You can cancel and use the token panel controls to keep
          the result manual instead.
        </p>
      </div>
    </Modal>
  );
}

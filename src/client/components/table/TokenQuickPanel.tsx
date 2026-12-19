import { useCallback, useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Dices,
  Eye,
  EyeOff,
  ImagePlus,
  Lock,
  LocateFixed,
  Pin,
  PinOff,
  Unlock,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import type {
  CharacterRecord,
  DamageMetadata,
  Monster,
  Token,
  TokenVisionMode,
} from "../../../shared/types";
import { creatureAvatarDataUrl } from "../../../shared/creatureAvatar";
import {
  DAMAGE_MATERIALS,
  DAMAGE_TYPE_GROUPS,
  DEFAULT_DAMAGE_TYPE,
} from "../../../shared/damageDefenses";
import { DEFAULT_LIGHT_COLOR, TOKEN_VISION_OPTIONS } from "../../../shared/lighting";
import { canSeeCreatureStats } from "../../../shared/tokenVisibility";
import { applyMonsterTemplate, monsterTemplateFromName } from "../../../shared/monsterTemplates";
import { api, uploadImage } from "../../api";
import { useConditionOptions } from "../../conditionOptions";
import { errorMessage } from "../../stores";
import { CompendiumDetail } from "../CompendiumDetail";
import { PortraitPicker } from "../PortraitPicker";
import { Avatar, Button, IconButton, Select, Tag } from "../ui";
import { MonsterActions } from "./MonsterActions";
import { ThrallSheet, type ThrallRollHandler } from "./ThrallSheet";
import { TOKEN_SIZE_MAX } from "./tokenResize";
import { TurnEffectsEditor } from "./TurnEffectsEditor";

/**
 * Token fields commit on blur or Enter. Sending an update per keystroke makes
 * the socket echo fight the caret and floods the table with broadcasts.
 */
function TokenInput({
  value,
  onCommit,
  ...props
}: {
  value: string;
  onCommit: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "onKeyDown">) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    if (draft !== value) onCommit(draft);
  };

  return (
    <input
      {...props}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

/** Private GM notes for one token; saved when the field loses focus. */
function TokenGmNotes({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const fieldId = useId();

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <details className="core-token-edit core-token-notes" open={value.trim() ? true : undefined}>
      <summary>
        GM notes{value.trim() ? "" : " (empty)"}
        <span className="sr-only">, only the GM can see these</span>
      </summary>
      <label className="tiny muted" htmlFor={fieldId}>
        Only you can see these: tactics, morale, loot, secrets.
      </label>
      <textarea
        id={fieldId}
        rows={3}
        maxLength={4000}
        value={draft}
        placeholder="Flees at 10 HP. Carries the vault key."
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
      />
    </details>
  );
}

function ConditionPicker({
  value,
  options,
  exclude,
  onChange,
  onSelect,
}: {
  value: string;
  options: { id: string; name: string }[];
  exclude: string[];
  onChange: (value: string) => void;
  onSelect: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const query = value.trim().toLowerCase();
  const filtered = options
    .filter((option) => !exclude.includes(option.name.toLowerCase()))
    .filter((option) => !query || option.name.toLowerCase().includes(query))
    .slice(0, 40);

  const updateMenuPosition = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    const margin = 8;
    const width = Math.min(320, Math.max(180, rect.width));
    const left = Math.min(
      Math.max(margin, rect.left),
      Math.max(margin, window.innerWidth - width - margin)
    );
    const spaceBelow = window.innerHeight - rect.bottom - margin - 4;
    const spaceAbove = rect.top - margin - 4;
    const placeAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
    setMenuPosition({
      left,
      top: placeAbove ? undefined : rect.bottom + 4,
      bottom: placeAbove ? window.innerHeight - rect.top + 4 : undefined,
      width,
      maxHeight: Math.max(80, Math.min(220, placeAbove ? spaceAbove : spaceBelow)),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(`${listId}-option-${activeIndex}`)?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex, listId]);

  const choose = (name: string) => {
    onSelect(name);
    setOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div className="condition-picker" ref={rootRef}>
      <input
        ref={inputRef}
        role="combobox"
        aria-label="Add condition"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
        }
        value={value}
        placeholder="Add condition"
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={(event) => {
          const next = event.relatedTarget as Node | null;
          if (!rootRef.current?.contains(next) && !menuRef.current?.contains(next)) setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActiveIndex((current) => Math.min(filtered.length - 1, current + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((current) => Math.max(0, current - 1));
          } else if (event.key === "Enter" && open && activeIndex >= 0) {
            event.preventDefault();
            choose(filtered[activeIndex].name);
          } else if (event.key === "Escape") {
            setOpen(false);
            setActiveIndex(-1);
          } else if (event.key === "Tab") {
            setOpen(false);
          }
        }}
      />
      {open && filtered.length && menuPosition && typeof document !== "undefined"
        ? createPortal(
            <div
              className="condition-picker-menu"
              role="listbox"
              id={listId}
              ref={menuRef}
              style={{
                left: menuPosition.left,
                top: menuPosition.top,
                bottom: menuPosition.bottom,
                width: menuPosition.width,
                maxHeight: menuPosition.maxHeight,
              }}
            >
              {filtered.map((option, index) => (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  id={`${listId}-option-${index}`}
                  aria-selected={index === activeIndex}
                  className={index === activeIndex ? "is-active" : ""}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option.name)}
                >
                  {option.name}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export function TokenQuickPanel({
  token,
  campaignId,
  characters,
  isGm,
  canManage,
  lightingEnabled,
  mount,
  rider,
  isPinned,
  isCurrentTurn,
  secretRolls,
  onSecretChange,
  onTogglePin,
  onLocate,
  onClose,
  onUpdate,
  onDismount,
  onDamage,
  onDelete,
  onOpenCharacter,
  onAddToInitiative,
  onRoll,
  onChat,
}: {
  token: Token;
  campaignId: string;
  characters: CharacterRecord[];
  isGm: boolean;
  canManage: boolean;
  /** The active scene/campaign lighting layer is on. */
  lightingEnabled: boolean;
  /** Token this token is riding, when set. */
  mount?: Token | null;
  /** Token currently riding this token, when set. */
  rider?: Token | null;
  isPinned: boolean;
  isCurrentTurn: boolean;
  secretRolls: boolean;
  onSecretChange: (value: boolean) => void;
  onTogglePin: () => void;
  onLocate: () => void;
  onClose: () => void;
  onUpdate: (patch: Partial<Token>) => void;
  onDismount?: () => void;
  onDamage: (
    amount: number,
    damageType: string,
    nonlethal: boolean,
    critical: boolean,
    metadata?: DamageMetadata
  ) => void;
  onDelete: () => void;
  onOpenCharacter: (characterId: string) => void;
  onAddToInitiative: () => void;
  onRoll: ThrallRollHandler;
  onChat: (content: string, gmOnly: boolean) => void;
}) {
  const [condition, setCondition] = useState("");
  const [damage, setDamage] = useState("");
  // When another sheet is pinned beside the map, the selected panel shows vitals
  // first; this reveals the full controls (see styles.campaign-table.css).
  const [showAllControls, setShowAllControls] = useState(false);
  const [damageType, setDamageType] = useState(DEFAULT_DAMAGE_TYPE);
  const [material, setMaterial] = useState("");
  const [nonlethal, setNonlethal] = useState(false);
  const [critical, setCritical] = useState(false);
  const [magical, setMagical] = useState(false);
  const [precision, setPrecision] = useState(false);
  const [splash, setSplash] = useState(false);
  const [damageBusy, setDamageBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  const [portraitOpen, setPortraitOpen] = useState(false);
  const [lightColor, setLightColor] = useState(token.lightColor ?? DEFAULT_LIGHT_COLOR);
  const [visionMode, setVisionMode] = useState<TokenVisionMode>(token.visionMode ?? "normal");
  const [monster, setMonster] = useState<Monster | null>(null);
  const [monsterError, setMonsterError] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const damageTimer = useRef<number | null>(null);
  const damageBusyRef = useRef(false);
  const conditions = useConditionOptions();
  const character = token.characterId
    ? (characters.find((entry) => entry.id === token.characterId) ?? null)
    : null;
  const maxHp = token.hpMax;
  const currentHp = token.hpCurrent ?? maxHp ?? 0;
  const showVitals = canSeeCreatureStats(token, isGm);
  // Bestiary statblocks are GM reference, except on a companion or summon
  // token, where the owning player needs the attacks and abilities to play it.
  const canUseStatblock = isGm || (Boolean(token.companionId || token.summoned) && canManage);
  const avatarSrc =
    token.imageUrl ??
    character?.summary?.portraitUrl ??
    token.defaultImageUrl ??
    (token.characterId ? null : creatureAvatarDataUrl(token.name, token.monsterId ?? token.name));

  useEffect(() => {
    setLightColor(token.lightColor ?? DEFAULT_LIGHT_COLOR);
    setVisionMode(token.visionMode ?? "normal");
  }, [token.id, token.lightColor, token.visionMode]);

  useEffect(
    () => () => {
      if (damageTimer.current !== null) window.clearTimeout(damageTimer.current);
    },
    []
  );

  useEffect(() => {
    // The statblock and its derived token subtitle are GM-only rules reference,
    // apart from companion tokens their owner controls.
    if (!canUseStatblock || !token.monsterId) {
      setMonster(null);
      setMonsterError("");
      return;
    }
    let cancelled = false;
    api<{ item: Monster }>(`/api/compendium/monsters/${encodeURIComponent(token.monsterId)}`)
      .then((result) => {
        if (!cancelled) {
          // Elite/weak tokens keep the base monster id, so recover the
          // template from the generated token name before showing or rolling
          // the statblock.
          setMonster(applyMonsterTemplate(result.item, monsterTemplateFromName(token.name)));
          setMonsterError("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setMonster(null);
          setMonsterError(errorMessage(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canUseStatblock, token.monsterId, token.name]);

  const setHp = (value: number) => {
    const next =
      maxHp !== null
        ? Math.max(0, Math.min(maxHp, Math.round(value)))
        : Math.max(0, Math.round(value));
    onUpdate({ hpCurrent: next });
  };

  const applyDamage = () => {
    if (damageBusyRef.current) return;
    const amount = Math.max(0, Math.round(Number(damage) || 0));
    if (!amount) return;
    onDamage(amount, damageType, nonlethal, critical, {
      material: material || null,
      magical,
      precision,
      splash,
    });
    setDamage("");
    setCritical(false);
    damageBusyRef.current = true;
    setDamageBusy(true);
    if (damageTimer.current !== null) window.clearTimeout(damageTimer.current);
    damageTimer.current = window.setTimeout(() => {
      damageTimer.current = null;
      damageBusyRef.current = false;
      setDamageBusy(false);
    }, 600);
  };

  const addConditionName = (raw: string) => {
    const name = raw.trim();
    if (!name) return;
    if (token.conditions.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
      setCondition("");
      return;
    }
    onUpdate({ conditions: [...token.conditions, { name, value: null, duration: null }] });
    setCondition("");
  };

  const updateCondition = (
    index: number,
    patch: { value?: number | null; duration?: number | null }
  ) => {
    onUpdate({
      conditions: token.conditions.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry
      ),
    });
  };

  const removeCondition = (index: number) => {
    onUpdate({ conditions: token.conditions.filter((_entry, entryIndex) => entryIndex !== index) });
  };

  const numberOrNull = (value: string) => (value === "" ? null : Number(value) || 0);

  const uploadArt = async (file: File | null | undefined) => {
    if (!file || imageBusy) return;
    setImageBusy(true);
    setImageError("");
    try {
      const result = await uploadImage(file, campaignId);
      onUpdate({ imageUrl: result.url });
    } catch (error) {
      setImageError(errorMessage(error));
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <aside
      className={`core-token-panel${showAllControls ? " is-expanded" : ""}`}
      aria-label={`${token.name} token details`}
    >
      <div className="core-token-head">
        <Avatar name={token.name} src={avatarSrc} size={40} />
        <div className="grow">
          <strong>{token.name}</strong>
          <span className="tiny muted">
            {character
              ? `Level ${character.summary?.level ?? "?"} ${character.summary?.className ?? ""}`
              : token.thrall
                ? `Level -1 · Temporary thrall`
                : monster
                  ? `Level ${monster.level} · ${monster.traits.slice(0, 4).join(", ") || monster.size}`
                  : token.groupId
                    ? "Monster group"
                    : "Token"}
          </span>
        </div>
        <IconButton label="Locate on map" onClick={onLocate}>
          <LocateFixed size={14} />
        </IconButton>
        <IconButton label={isPinned ? "Unpin token" : "Pin token"} onClick={onTogglePin}>
          {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
        </IconButton>
        <IconButton label="Close token details" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </div>

      {isCurrentTurn ? <Tag tone="gold">Current turn</Tag> : null}

      {mount || rider ? (
        <div className="core-token-mount">
          {mount ? (
            <>
              <span>
                Riding <strong>{mount.name}</strong>
              </span>
              {onDismount && canManage ? (
                <Button size="sm" variant="ghost" onClick={onDismount}>
                  Dismount
                </Button>
              ) : null}
            </>
          ) : (
            <span>
              Carrying <strong>{rider!.name}</strong>
            </span>
          )}
        </div>
      ) : null}

      {token.thrall ? (
        <ThrallSheet
          token={token}
          canRoll={canManage}
          onRoll={onRoll}
          secret={secretRolls}
          onSecretChange={onSecretChange}
        />
      ) : null}

      {showVitals ? (
        <div className="core-token-stats">
          <div className="core-token-hp">
            <div className="core-token-hp-label">
              <span className="tiny muted">Hit points</span>
              {character && !token.companionId ? (
                <span className="tiny muted">Temp HP: {character.data.play.tempHp ?? 0}</span>
              ) : null}
            </div>
            <div className="core-hp-row">
              <div className="core-hp-steps">
                <Button
                  size="sm"
                  variant="ghost"
                  className="core-hp-step"
                  title="Subtract 5 hit points"
                  disabled={!canManage}
                  onClick={() => setHp(currentHp - 5)}
                >
                  -5
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="core-hp-step"
                  title="Subtract 1 hit point"
                  disabled={!canManage}
                  onClick={() => setHp(currentHp - 1)}
                >
                  -1
                </Button>
              </div>
              <div className="core-hp-value">
                <TokenInput
                  type="number"
                  aria-label="Current hit points"
                  value={String(currentHp)}
                  readOnly={!canManage}
                  onCommit={(value) => setHp(Number(value) || 0)}
                />
                <span className="core-hp-max">/ {maxHp ?? "-"}</span>
              </div>
              <div className="core-hp-steps">
                <Button
                  size="sm"
                  variant="ghost"
                  className="core-hp-step"
                  title="Add 1 hit point"
                  disabled={!canManage}
                  onClick={() => setHp(currentHp + 1)}
                >
                  +1
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="core-hp-step"
                  title="Add 5 hit points"
                  disabled={!canManage}
                  onClick={() => setHp(currentHp + 5)}
                >
                  +5
                </Button>
              </div>
            </div>
          </div>
          <div className="core-token-ac">
            <span className="tiny muted">AC</span>
            {isGm ? (
              <TokenInput
                type="number"
                aria-label="Armor class"
                value={token.ac === null ? "" : String(token.ac)}
                onCommit={(value) => onUpdate({ ac: value === "" ? null : Number(value) || 0 })}
              />
            ) : (
              <strong>{token.ac ?? "-"}</strong>
            )}
          </div>
        </div>
      ) : null}

      {character || isGm ? (
        <div className="core-token-actions">
          {character ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<UserRound size={14} />}
              onClick={() => onOpenCharacter(character.id)}
            >
              Open sheet
            </Button>
          ) : null}
          {isGm ? (
            <IconButton label="Add to initiative" onClick={onAddToInitiative}>
              <Dices size={14} />
            </IconButton>
          ) : null}
        </div>
      ) : null}

      <div className="core-token-conditions">
        <span className="tiny muted">Conditions</span>
        {token.conditions.length ? (
          <div className="core-token-condition-list">
            {token.conditions.map((entry, index) =>
              canManage ? (
                <div className="core-token-condition" key={`${entry.name}-${index}`}>
                  <span className="core-token-condition-name">{entry.name}</span>
                  <TokenInput
                    type="number"
                    value={entry.value == null ? "" : String(entry.value)}
                    placeholder="Val"
                    aria-label={`Value for ${entry.name}`}
                    onCommit={(value) => updateCondition(index, { value: numberOrNull(value) })}
                  />
                  <TokenInput
                    type="number"
                    value={entry.duration == null ? "" : String(entry.duration)}
                    placeholder="Rds"
                    aria-label={`Duration for ${entry.name}`}
                    onCommit={(value) => updateCondition(index, { duration: numberOrNull(value) })}
                  />
                  <IconButton label={`Remove ${entry.name}`} onClick={() => removeCondition(index)}>
                    <X size={11} />
                  </IconButton>
                </div>
              ) : (
                <Tag key={`${entry.name}-${index}`} tone="red">
                  {entry.name}
                  {entry.value ? ` ${entry.value}` : ""}
                  {entry.duration ? ` (${entry.duration}r)` : ""}
                </Tag>
              )
            )}
          </div>
        ) : (
          <span className="tiny muted">None</span>
        )}
        {canManage ? (
          <form
            className="core-condition-add"
            onSubmit={(event) => {
              event.preventDefault();
              addConditionName(condition);
            }}
          >
            <ConditionPicker
              value={condition}
              options={conditions}
              exclude={token.conditions.map((entry) => entry.name.toLowerCase())}
              onChange={setCondition}
              onSelect={addConditionName}
            />
            <Button size="sm" type="submit" variant="secondary">
              Add
            </Button>
          </form>
        ) : null}
      </div>

      {(monster && canUseStatblock) || canManage ? (
        <button
          type="button"
          className="core-token-more"
          aria-expanded={showAllControls}
          onClick={() => setShowAllControls((open) => !open)}
        >
          {showAllControls ? "Show vitals only" : "Show all controls"}
        </button>
      ) : null}

      {monster && canUseStatblock ? (
        <MonsterActions
          monster={monster}
          tokenName={token.name}
          conditions={token.conditions}
          isGm={isGm}
          secret={secretRolls}
          onSecretChange={onSecretChange}
          onRoll={onRoll}
          onChat={onChat}
        />
      ) : null}

      {showVitals && canManage ? (
        <form
          className="core-token-damage"
          onSubmit={(event) => {
            event.preventDefault();
            applyDamage();
          }}
        >
          <div className="core-damage-fields">
            <label className="core-damage-field">
              <span className="tiny muted">Damage</span>
              <input
                type="number"
                min={0}
                value={damage}
                placeholder="0"
                aria-label="Damage amount"
                onChange={(event) => setDamage(event.target.value)}
              />
            </label>
            <label className="core-damage-field">
              <span className="tiny muted">Type</span>
              <select
                value={damageType}
                aria-label="Damage type"
                onChange={(event) => setDamageType(event.target.value)}
              >
                <option value={DEFAULT_DAMAGE_TYPE}>Untyped</option>
                {DAMAGE_TYPE_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.types.map((type) => (
                      <option key={type} value={type}>
                        {type[0].toUpperCase() + type.slice(1)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="core-damage-field">
              <span className="tiny muted">Material</span>
              <select
                value={material}
                aria-label="Damage material"
                onChange={(event) => setMaterial(event.target.value)}
              >
                <option value="">None</option>
                {DAMAGE_MATERIALS.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry
                      .split("-")
                      .map((part) => part[0].toUpperCase() + part.slice(1))
                      .join(" ")}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="core-damage-options">
            <label className="tiny">
              <input
                type="checkbox"
                checked={nonlethal}
                onChange={(event) => setNonlethal(event.target.checked)}
              />{" "}
              Nonlethal
            </label>
            <label className="tiny">
              <input
                type="checkbox"
                checked={critical}
                onChange={(event) => setCritical(event.target.checked)}
              />{" "}
              Critical
            </label>
            <label className="tiny">
              <input
                type="checkbox"
                checked={magical}
                onChange={(event) => setMagical(event.target.checked)}
              />{" "}
              Magical
            </label>
            <label className="tiny">
              <input
                type="checkbox"
                checked={precision}
                onChange={(event) => setPrecision(event.target.checked)}
              />{" "}
              Precision
            </label>
            <label className="tiny">
              <input
                type="checkbox"
                checked={splash}
                onChange={(event) => setSplash(event.target.checked)}
              />{" "}
              Splash
            </label>
            <Button
              size="sm"
              type="submit"
              variant="secondary"
              className="core-damage-apply"
              disabled={!Number(damage) || damageBusy}
            >
              Apply
            </Button>
          </div>
        </form>
      ) : null}

      {canUseStatblock && monster ? (
        <details className="core-token-statblock">
          <summary>
            <BookOpen size={12} /> {token.companionId ? "Companion statblock" : "Monster statblock"}
          </summary>
          <CompendiumDetail kind="monster" entry={monster} />
        </details>
      ) : canUseStatblock && monsterError ? (
        <p className="core-token-error">{monsterError}</p>
      ) : null}

      {isGm ? (
        <TokenGmNotes
          key={token.id}
          value={token.gmNotes ?? ""}
          onCommit={(gmNotes) => onUpdate({ gmNotes })}
        />
      ) : null}

      {canManage ? (
        <details className="core-token-edit core-token-settings">
          <summary>Token settings</summary>
          {isGm ? (
            <div className="core-token-light">
              <span className="tiny muted">Light and vision</span>
              {lightingEnabled ? (
                <div className="core-light-grid">
                  <label>
                    <span>Vision (ft)</span>
                    <TokenInput
                      type="number"
                      min={0}
                      max={240}
                      step={5}
                      aria-label="Token vision radius"
                      value={String(token.visionRadius ?? 60)}
                      onCommit={(value) =>
                        onUpdate({ visionRadius: Math.max(0, Math.min(240, Number(value) || 0)) })
                      }
                    />
                  </label>
                  <label>
                    <span>Light (ft)</span>
                    <TokenInput
                      type="number"
                      min={0}
                      max={240}
                      step={5}
                      aria-label="Token light radius"
                      value={String(token.lightRadius ?? 0)}
                      onCommit={(value) =>
                        onUpdate({ lightRadius: Math.max(0, Math.min(240, Number(value) || 0)) })
                      }
                    />
                  </label>
                  <label>
                    <span>Light color</span>
                    <input
                      type="color"
                      aria-label="Token light color"
                      value={lightColor}
                      onChange={(event) => {
                        setLightColor(event.target.value);
                        onUpdate({ lightColor: event.target.value });
                      }}
                    />
                  </label>
                  <label>
                    <span>Vision</span>
                    <Select
                      value={visionMode}
                      aria-label="Token vision mode"
                      onChange={(event) => {
                        const next = event.target.value as TokenVisionMode;
                        setVisionMode(next);
                        onUpdate({ visionMode: next });
                      }}
                    >
                      {TOKEN_VISION_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
              ) : (
                <p className="tiny muted">
                  The lighting/vision layer is off for this campaign or scene. Turn it on in Scene
                  Edit before using token light and vision.
                </p>
              )}
            </div>
          ) : null}

          {isGm ? (
            <div className="core-token-edit">
              <label>
                <span>Name</span>
                <TokenInput
                  value={token.name}
                  maxLength={80}
                  onCommit={(value) => onUpdate({ name: value })}
                />
              </label>
              <label>
                <span>Image URL</span>
                <TokenInput
                  value={token.imageUrl ?? ""}
                  placeholder="https://…"
                  onCommit={(value) => onUpdate({ imageUrl: value || null })}
                />
              </label>
              <label>
                <span>Size</span>
                <select
                  value={token.size}
                  onChange={(event) => onUpdate({ size: Number(event.target.value) || 1 })}
                >
                  {Array.from({ length: TOKEN_SIZE_MAX }, (_entry, index) => index + 1).map(
                    (size) => (
                      <option key={size} value={size}>
                        {size}×{size}
                      </option>
                    )
                  )}
                </select>
              </label>
            </div>
          ) : null}

          {isGm && !token.characterId ? (
            <details className="core-token-edit">
              <summary>Turn effects</summary>
              <p className="tiny muted">
                Fast healing, regeneration, and persistent damage resolve when this token&apos;s
                turn starts or ends.
              </p>
              <TurnEffectsEditor
                value={token.turnEffects}
                onChange={(turnEffects) => onUpdate({ turnEffects })}
                compact
              />
            </details>
          ) : isGm && token.characterId ? (
            <p className="tiny muted">
              Turn effects for linked characters are edited on the sheet.
            </p>
          ) : null}

          <div className="core-token-actions">
            {canManage ? (
              <>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void uploadArt(file);
                  }}
                />
                {isGm ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<UserRound size={14} />}
                    onClick={() => setPortraitOpen(true)}
                  >
                    Portrait library
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<ImagePlus size={14} />}
                  loading={imageBusy}
                  onClick={() => imageInputRef.current?.click()}
                >
                  Upload image
                </Button>
                {token.imageUrl ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={imageBusy}
                    onClick={() => onUpdate({ imageUrl: null })}
                  >
                    Default art
                  </Button>
                ) : null}
              </>
            ) : null}
            {isGm ? (
              <>
                <IconButton
                  label={token.hidden ? "Reveal token to players" : "Hide token from players"}
                  onClick={() => onUpdate({ hidden: !token.hidden })}
                >
                  {token.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                </IconButton>
                <IconButton
                  label={token.locked ? "Unlock token" : "Lock token"}
                  onClick={() => onUpdate({ locked: !token.locked })}
                >
                  {token.locked ? <Lock size={14} /> : <Unlock size={14} />}
                </IconButton>
                {confirmDelete ? (
                  <>
                    <Button size="sm" variant="danger" onClick={onDelete}>
                      Confirm delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <IconButton label="Delete token" onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={14} />
                  </IconButton>
                )}
              </>
            ) : null}
            {imageError ? <span className="core-token-error">{imageError}</span> : null}
          </div>
        </details>
      ) : null}
      <PortraitPicker
        open={portraitOpen}
        onClose={() => setPortraitOpen(false)}
        name={token.name}
        value={token.imageUrl}
        campaignId={campaignId}
        onSelect={(url) => onUpdate({ imageUrl: url })}
        title={`${token.name} portrait`}
      />
    </aside>
  );
}

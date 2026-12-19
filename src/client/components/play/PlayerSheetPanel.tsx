import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Eye, Heart, Shield, Sparkles } from "lucide-react";
import type {
  CharacterContext,
  CharacterFavorite,
  CharacterRecord,
  DerivedAttack,
  DerivedCharacter,
  DiceRollMeta,
  FavoriteRoll,
  SaveKey,
} from "../../../shared/types";
import { computeCharacter, signed } from "../../../shared/rules";
import { applyAttackPenalty } from "../../../shared/dice";
import { attackRollMeta } from "../sheet/sheetFavorites";

/** Context carried with a play-sheet roll so roll cards and GM apply work. */
export interface SheetRollOptions {
  meta?: DiceRollMeta;
  upgradeSuccess?: boolean;
}

function attackPenalties(attack: DerivedAttack): [number, number] {
  return attack.traits.includes("agile") ? [4, 8] : [5, 10];
}

function damageMeta(attack: DerivedAttack, critical = false): DiceRollMeta {
  return {
    rollKind: "damage",
    damage: {
      damageType: attack.damageType || undefined,
      ...(critical ? { critical: true } : {}),
      ...(attack.traits.includes("nonlethal") ? { nonlethal: true } : {}),
    },
  };
}
import { api, formatDate } from "../../api";
import { ActionCost, Badge, EmptyState, Spinner, Tag } from "../ui";
import { FavoriteTray } from "../table/ChatPanel";
import {
  PhoneConditions,
  PhoneHpControls,
  PhoneSpells,
  usePhoneSheetSave,
} from "./PlayerSheetControls";
import { contextSignature } from "./phoneSheet";

const SAVE_LABELS: Record<SaveKey, string> = {
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
};

function hpPercent(derived: DerivedCharacter): number {
  if (derived.maxHp <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((derived.currentHp / derived.maxHp) * 100)));
}

export function PlayerSheetPanel({
  character: liveCharacter,
  onRoll,
  favorites,
  campaignUrl,
  online,
  onFavoriteRoll,
}: {
  character: CharacterRecord | null;
  onRoll: (formula: string, label: string, options?: SheetRollOptions) => void;
  favorites: CharacterFavorite[];
  campaignUrl: string;
  online: boolean;
  onFavoriteRoll: (roll: FavoriteRoll) => void;
}) {
  const [context, setContext] = useState<{
    characterId: string;
    value: CharacterContext;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showAllSkills, setShowAllSkills] = useState(false);
  const { record: character, saving, save } = usePhoneSheetSave(liveCharacter);

  // Play-state edits (HP, conditions) don't change the context, so only a
  // build change or a different character refetches it.
  const characterId = character?.id ?? null;
  const signature = character ? contextSignature(character.data) : "";
  const draftRef = useRef(character?.data ?? null);
  draftRef.current = character?.data ?? null;
  useEffect(() => {
    const draft = draftRef.current;
    if (!characterId || !draft) {
      setContext(null);
      setLoading(false);
      setError("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    api<{ context: CharacterContext }>(`/api/characters/${characterId}/context`, {
      method: "POST",
      body: { draft },
    })
      .then((result) => {
        if (!cancelled) setContext({ characterId, value: result.context });
      })
      .catch((err) => {
        if (!cancelled) {
          setContext(null);
          setError(err instanceof Error ? err.message : "Could not open the sheet.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `signature` stands in for the build-relevant parts of the draft, which
    // is read through a ref so play-state edits don't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId, signature]);

  const activeContext = character && context?.characterId === character.id ? context.value : null;
  const derived = useMemo(
    () => (character && activeContext ? computeCharacter(character.data, activeContext) : null),
    [character, activeContext]
  );

  if (!character) {
    return (
      <EmptyState
        icon={<Sparkles size={28} />}
        title="No character in this campaign"
        description="Create or import a character to use at this table."
        action={
          <Link to={campaignUrl} className="btn btn-primary btn-sm">
            Open campaign party
          </Link>
        }
      />
    );
  }

  const summary = character.summary;
  const allSkills = derived?.skills ?? [];
  const trainedSkills = allSkills.filter((skill) => skill.trained);
  const shownSkills = showAllSkills ? allSkills : trainedSkills;
  const conditions = draftConditions(character);
  const perception = derived?.perception ?? summary?.perception ?? 0;

  return (
    <div className="play-sheet">
      <header className="play-sheet-head">
        <div>
          <span className="play-eyebrow">Your character</span>
          <h2>{character.name}</h2>
          <p>
            {summary
              ? `Level ${summary.level} ${summary.className || ""} · ${summary.ancestry || ""}`
              : "Unfinished character"}
          </p>
        </div>
        <Link className="play-sheet-link" to={`/characters/${character.id}`}>
          <ExternalLink size={14} /> Full sheet
        </Link>
      </header>

      {loading && !derived ? <Spinner label="Opening your sheet…" /> : null}
      {error ? <p className="auth-error">{error}</p> : null}

      <section className="play-vitals">
        <div className="play-vital is-hp">
          <span>
            <Heart size={15} /> Hit Points
          </span>
          <strong>
            {(derived?.currentHp ?? summary?.currentHp ?? 0).toLocaleString()} /{" "}
            {(derived?.maxHp ?? summary?.hp ?? 0).toLocaleString()}
          </strong>
          {derived && derived.tempHp > 0 ? (
            <span className="play-temp-hp">+{derived.tempHp} temporary</span>
          ) : null}
          <div className="play-hp-bar">
            <span style={{ width: `${derived ? hpPercent(derived) : 100}%` }} />
          </div>
          {derived ? <PhoneHpControls derived={derived} saving={saving} save={save} /> : null}
        </div>
        <div className="play-vital">
          <span>
            <Shield size={15} /> AC
          </span>
          <strong>{derived?.ac ?? summary?.ac ?? "—"}</strong>
        </div>
        <div className="play-vital">
          <span>Speed</span>
          <strong>{derived?.speed ?? summary?.speed ?? "—"} ft.</strong>
        </div>
        <button
          type="button"
          className="play-vital play-vital-roll"
          aria-label={`Roll Perception ${signed(perception)}`}
          onClick={() =>
            onRoll(`1d20${signed(perception)}`, "Perception check", {
              meta: { rollKind: "check" },
            })
          }
        >
          <span>
            <Eye size={15} /> Perception
          </span>
          <strong>{signed(perception)}</strong>
        </button>
      </section>

      {favorites.length ? (
        <FavoriteTray
          groups={[{ characterId: character.id, characterName: character.name, favorites }]}
          disabled={!online}
          onRoll={onFavoriteRoll}
        />
      ) : null}

      <section className="play-sheet-section">
        <div className="play-sheet-section-head">
          <h2>Saves</h2>
        </div>
        <div className="play-save-grid">
          {(["fortitude", "reflex", "will"] as SaveKey[]).map((save) => {
            const total = derived?.saves[save] ?? summary?.[save] ?? 0;
            return (
              <button
                key={save}
                type="button"
                className="play-touch-button"
                onClick={() =>
                  onRoll(`1d20${signed(total)}`, `${SAVE_LABELS[save]} save`, {
                    meta: { rollKind: "check" },
                    upgradeSuccess: Boolean(derived?.saveUpgrades?.[save]),
                  })
                }
              >
                <span>{SAVE_LABELS[save]}</span>
                <strong>{signed(total)}</strong>
              </button>
            );
          })}
        </div>
      </section>

      {derived ? (
        <PhoneConditions draft={character.data} derived={derived} saving={saving} save={save} />
      ) : conditions.length ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>Conditions</h2>
          </div>
          <div className="chip-row">
            {conditions.map((condition, index) => (
              <Tag key={`${condition}-${index}`} tone="gold">
                {condition}
              </Tag>
            ))}
          </div>
        </section>
      ) : null}

      {allSkills.length ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>{showAllSkills ? "Skills" : "Trained skills"}</h2>
            <button
              type="button"
              className="play-text-toggle"
              aria-pressed={showAllSkills}
              onClick={() => setShowAllSkills((value) => !value)}
            >
              {showAllSkills ? "Trained only" : "Show all"}
            </button>
          </div>
          <div className="play-skill-grid">
            {shownSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                className={`play-touch-button${skill.trained ? "" : " is-untrained"}`}
                onClick={() =>
                  onRoll(`1d20${signed(skill.mod)}`, `${skill.name} check`, {
                    meta: { rollKind: "check" },
                  })
                }
              >
                <span>{skill.name}</span>
                <strong>{signed(skill.mod)}</strong>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {derived?.attacks.length ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>Attacks</h2>
            <span className="tiny muted">1st · 2nd · 3rd attack, then damage</span>
          </div>
          <div className="play-attack-list">
            {derived.attacks.map((attack) => (
              <article className="play-attack" key={attack.id}>
                <div>
                  <div className="play-attack-title">
                    <strong>{attack.name}</strong>
                    <ActionCost actions={1} />
                  </div>
                  <span>
                    {attack.damageFormula} {attack.damageType}
                  </span>
                </div>
                <div className="play-attack-actions">
                  {(() => {
                    const [second, third] = attackPenalties(attack);
                    const attackMeta: DiceRollMeta = attackRollMeta(attack);
                    return (
                      <>
                        <button
                          type="button"
                          className="play-touch-button is-compact"
                          aria-label={`${attack.name} attack ${signed(attack.attackBonus)}`}
                          onClick={() =>
                            onRoll(attack.attackFormula, `${attack.name} attack`, {
                              meta: attackMeta,
                            })
                          }
                        >
                          {signed(attack.attackBonus)}
                        </button>
                        <button
                          type="button"
                          className="play-touch-button is-compact is-map"
                          aria-label={`${attack.name} second attack ${signed(attack.attackBonus - second)}`}
                          onClick={() =>
                            onRoll(
                              applyAttackPenalty(attack.attackFormula, second),
                              `${attack.name} attack (2nd)`,
                              { meta: attackMeta }
                            )
                          }
                        >
                          {signed(attack.attackBonus - second)}
                        </button>
                        <button
                          type="button"
                          className="play-touch-button is-compact is-map"
                          aria-label={`${attack.name} third attack ${signed(attack.attackBonus - third)}`}
                          onClick={() =>
                            onRoll(
                              applyAttackPenalty(attack.attackFormula, third),
                              `${attack.name} attack (3rd)`,
                              { meta: attackMeta }
                            )
                          }
                        >
                          {signed(attack.attackBonus - third)}
                        </button>
                        <button
                          type="button"
                          className="play-touch-button is-compact"
                          aria-label={`${attack.name} damage ${attack.damageFormula}`}
                          onClick={() =>
                            onRoll(attack.damageFormula, `${attack.name} damage`, {
                              meta: damageMeta(attack),
                            })
                          }
                        >
                          Damage
                        </button>
                        {attack.criticalFormula ? (
                          <button
                            type="button"
                            className="play-touch-button is-compact is-crit"
                            aria-label={`${attack.name} critical damage ${attack.criticalFormula}`}
                            onClick={() =>
                              onRoll(attack.criticalFormula!, `${attack.name} critical damage`, {
                                meta: damageMeta(attack, true),
                              })
                            }
                          >
                            Crit
                          </button>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {derived && activeContext ? (
        <PhoneSpells
          record={character}
          context={activeContext}
          derived={derived}
          saving={saving}
          save={save}
          onRoll={onRoll}
          online={online}
        />
      ) : summary?.spellDc !== null && summary?.spellDc !== undefined ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>Spellcasting</h2>
          </div>
          <div className="play-spell-dc">
            <Badge tone="violet">Spell DC {summary.spellDc}</Badge>
            {summary.classDc ? <Badge tone="blue">Class DC {summary.classDc}</Badge> : null}
          </div>
        </section>
      ) : null}

      <p className="tiny muted play-sheet-note">
        Track HP, conditions, and spells here. Use <strong>Full sheet</strong> for inventory, area
        placement, summons, and the builder.
        {character.updatedAt ? ` Saved ${formatDate(character.updatedAt)}.` : ""}
      </p>
    </div>
  );
}

function draftConditions(character: CharacterRecord): string[] {
  return (character.data.play.conditions ?? [])
    .map((condition) =>
      condition.value === null || condition.value === undefined
        ? condition.name
        : `${condition.name} ${condition.value}`
    )
    .filter(Boolean);
}

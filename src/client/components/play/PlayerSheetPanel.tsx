import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Heart, Shield, Sparkles } from "lucide-react";
import type {
  CharacterContext,
  CharacterFavorite,
  CharacterRecord,
  DerivedCharacter,
  FavoriteRoll,
  SaveKey,
} from "../../../shared/types";
import { computeCharacter, signed } from "../../../shared/rules";
import { api, formatDate } from "../../api";
import { ActionCost, Badge, EmptyState, Spinner, Tag } from "../ui";
import { FavoriteTray } from "../table/ChatPanel";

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
  character,
  onRoll,
  favorites,
  campaignUrl,
  online,
  onFavoriteRoll,
}: {
  character: CharacterRecord | null;
  onRoll: (formula: string, label: string) => void;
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

  const revisionKey = character
    ? `${character.id}:${character.revision}:${character.updatedAt}`
    : "";
  useEffect(() => {
    if (!character) {
      setContext(null);
      setLoading(false);
      setError("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    api<{ context: CharacterContext }>(`/api/characters/${character.id}/context`, {
      method: "POST",
      body: { draft: character.data },
    })
      .then((result) => {
        if (!cancelled) setContext({ characterId: character.id, value: result.context });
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
  }, [character, revisionKey]);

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
  const trainedSkills = derived?.skills.filter((skill) => skill.trained) ?? [];
  const conditions = draftConditions(character);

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
          <div className="play-hp-bar">
            <span style={{ width: `${derived ? hpPercent(derived) : 100}%` }} />
          </div>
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
        <div className="play-vital">
          <span>Perception</span>
          <strong>{signed(derived?.perception ?? summary?.perception ?? 0)}</strong>
        </div>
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
                onClick={() => onRoll(`1d20${signed(total)}`, `${SAVE_LABELS[save]} save`)}
              >
                <span>{SAVE_LABELS[save]}</span>
                <strong>{signed(total)}</strong>
              </button>
            );
          })}
        </div>
      </section>

      {conditions.length ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>Conditions</h2>
          </div>
          <div className="chip-row">
            {conditions.map((condition) => (
              <Tag key={condition} tone="gold">
                {condition}
              </Tag>
            ))}
          </div>
        </section>
      ) : null}

      {trainedSkills.length ? (
        <section className="play-sheet-section">
          <div className="play-sheet-section-head">
            <h2>Trained skills</h2>
            <span className="tiny muted">Tap to roll</span>
          </div>
          <div className="play-skill-grid">
            {trainedSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                className="play-touch-button"
                onClick={() => onRoll(`1d20${signed(skill.mod)}`, `${skill.name} check`)}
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
            <span className="tiny muted">Tap attack or damage</span>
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
                  <button
                    type="button"
                    className="play-touch-button is-compact"
                    onClick={() => onRoll(attack.attackFormula, `${attack.name} attack`)}
                  >
                    {signed(attack.attackBonus)}
                  </button>
                  <button
                    type="button"
                    className="play-touch-button is-compact"
                    onClick={() => onRoll(attack.damageFormula, `${attack.name} damage`)}
                  >
                    Damage
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {summary?.spellDc !== null && summary?.spellDc !== undefined ? (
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
        This is the read-only play sheet. Use <strong>Full sheet</strong> for editing, inventory,
        and the builder.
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

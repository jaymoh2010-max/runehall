import { Link } from "react-router-dom";
import {
  PROFICIENCY_NAMES,
  type DerivedCharacter,
  type MathBreakdown,
} from "../../../shared/types";
import { Modal } from "../ui";

function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function formatValue(value: number, format: "signed" | "plain"): string {
  return format === "plain" ? `${value}` : signed(value);
}

function BreakdownRows({
  breakdown,
  format = "signed",
}: {
  breakdown: MathBreakdown;
  format?: "signed" | "plain";
}) {
  return (
    <>
      <ul className="math-parts">
        {breakdown.parts.map((part, index) => (
          <li key={`${part.label}-${index}`}>
            <span>
              {part.label}
              {part.note ? <em>{part.note}</em> : null}
            </span>
            <strong>{formatValue(part.value, format)}</strong>
          </li>
        ))}
      </ul>
      {breakdown.notes?.length ? (
        <div className="math-notes">
          {breakdown.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      ) : null}
    </>
  );
}

function MathCard({
  title,
  breakdown,
  format = "signed",
}: {
  title: string;
  breakdown: MathBreakdown;
  format?: "signed" | "plain";
}) {
  return (
    <section className="math-card">
      <header>
        <h4>{title}</h4>
        <strong>{formatValue(breakdown.total, format)}</strong>
      </header>
      <BreakdownRows breakdown={breakdown} format={format} />
    </section>
  );
}

export function MathModal({
  open,
  onClose,
  derived,
  elevated,
}: {
  open: boolean;
  onClose: () => void;
  derived: DerivedCharacter;
  elevated?: boolean;
}) {
  const math = derived.math;
  const spellDcs = [
    { title: "Class DC", breakdown: math?.classDc, format: "plain" as const },
    { title: "Spell DC", breakdown: math?.spellDc, format: "plain" as const },
    { title: "Focus spell DC", breakdown: math?.focusSpellDc, format: "plain" as const },
    { title: "Innate spell DC", breakdown: math?.innateSpellDc, format: "plain" as const },
  ].filter((entry): entry is { title: string; breakdown: MathBreakdown; format: "plain" } =>
    Boolean(entry.breakdown)
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Show the math"
      subtitle="Every number is computed by the same rules engine that rolls it. Conditions are already included."
      extraWide
      elevated={elevated}
    >
      {math ? (
        <div className="math-modal">
          <section className="math-section">
            <div className="math-section-head">
              <h3>Vitals</h3>
              <span className="tiny muted">HP, AC, Perception, and saves</span>
            </div>
            <div className="math-grid">
              <MathCard title="Hit Points" breakdown={math.hp} format="plain" />
              <MathCard title="Armor Class" breakdown={math.ac} format="plain" />
              <MathCard title="Perception" breakdown={math.perception} />
              <MathCard title="Fortitude" breakdown={math.saves.fortitude} />
              <MathCard title="Reflex" breakdown={math.saves.reflex} />
              <MathCard title="Will" breakdown={math.saves.will} />
            </div>
            <div className="math-notes">
              <p>
                Reflex alternatives: {signed(derived.reflexAlternates.vsDamagingEffect)} vs damaging
                effects (Bulwark); {signed(derived.reflexAlternates.vsAreaEffect)} vs area effects
                (cover +{derived.reflexAlternates.coverBonus});{" "}
                {signed(derived.reflexAlternates.vsDamagingAreaEffect)} vs damaging area effects.
              </p>
            </div>
          </section>

          <section className="math-section">
            <div className="math-section-head">
              <h3>Skills</h3>
              <span className="tiny muted">Untrained skills show the untrained adjustment.</span>
            </div>
            <div className="math-detail-grid">
              {derived.skills.map((skill) => (
                <details className="math-detail" key={skill.id}>
                  <summary>
                    <span>
                      {skill.name}
                      <em>{PROFICIENCY_NAMES[skill.rank] ?? "Untrained"}</em>
                    </span>
                    <strong>{signed(skill.mod)}</strong>
                  </summary>
                  {skill.math ? (
                    <BreakdownRows breakdown={skill.math} />
                  ) : (
                    <p className="math-empty">No component breakdown is available.</p>
                  )}
                </details>
              ))}
            </div>
          </section>

          <section className="math-section">
            <div className="math-section-head">
              <h3>Attacks</h3>
              <span className="tiny muted">Attack roll, damage, and critical formula</span>
            </div>
            {derived.attacks.length ? (
              <div className="math-attack-list">
                {derived.attacks.map((attack) => (
                  <details className="math-detail" key={attack.id}>
                    <summary>
                      <span>
                        {attack.name}
                        <em>{attack.ranged ? "Ranged" : "Melee"}</em>
                      </span>
                      <strong>{signed(attack.attackBonus)}</strong>
                    </summary>
                    {attack.math ? (
                      <BreakdownRows breakdown={attack.math} />
                    ) : (
                      <p className="math-empty">No component breakdown is available.</p>
                    )}
                    <div className="math-formulas">
                      <p>
                        <span>Damage</span>
                        <strong>
                          {attack.damageFormula} {attack.damageType}
                        </strong>
                      </p>
                      {attack.criticalFormula ? (
                        <p>
                          <span>Critical</span>
                          <strong>{attack.criticalFormula}</strong>
                        </p>
                      ) : null}
                      {attack.twoHandDamageFormula ? (
                        <p>
                          <span>Two-handed</span>
                          <strong>{attack.twoHandDamageFormula}</strong>
                        </p>
                      ) : null}
                      {attack.extraDamage?.length ? (
                        <p>
                          <span>Extra damage</span>
                          <strong>
                            {attack.extraDamage
                              .map((entry) => `${entry.label} ${entry.formula} ${entry.type}`)
                              .join(" · ")}
                          </strong>
                        </p>
                      ) : null}
                    </div>
                  </details>
                ))}
              </div>
            ) : (
              <p className="math-empty">
                Equip a weapon or use an unarmed strike to see attack math.
              </p>
            )}
          </section>

          {spellDcs.length ? (
            <section className="math-section">
              <div className="math-section-head">
                <h3>Spellcasting</h3>
                <span className="tiny muted">
                  DCs use the spellcasting proficiency shown on the sheet.
                </span>
              </div>
              <div className="math-grid">
                {spellDcs.map((entry) => (
                  <MathCard
                    key={entry.title}
                    title={entry.title}
                    breakdown={entry.breakdown}
                    format={entry.format}
                  />
                ))}
              </div>
            </section>
          ) : null}

          <p className="math-footer">
            Something still manual? The{" "}
            <Link to="/automation" onClick={onClose}>
              automation coverage page
            </Link>{" "}
            shows what Runehall applies and what the table tracks by hand.
          </p>
        </div>
      ) : (
        <p className="math-empty">The math breakdown is not available for this character yet.</p>
      )}
    </Modal>
  );
}

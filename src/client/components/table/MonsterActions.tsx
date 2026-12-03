import { Dices, Lock, Skull, Sparkles, Swords } from "lucide-react";
import type {
  Monster,
  MonsterAbility,
  MonsterSpellcastingEntry,
  SaveKey,
  TokenCondition,
} from "../../../shared/types";
import { SAVE_LABELS } from "../../../shared/types";
import { signed } from "../../../shared/dice";
import { conditionModifiers } from "../../../shared/conditions";
import { adjustMonsterDamage } from "../../../shared/monsterTemplates";
import {
  monsterAttackFormula,
  monsterAttackPenaltyFormula,
  monsterPerceptionFormula,
  monsterSaveFormula,
  monsterSpellDamage,
  parseDamageFromText,
  parseSaveDc,
  parseMonsterDamage,
  spellAttackBonus,
  spellSaveLabel,
  spellcastingEntryFor,
} from "../../../shared/monsterActions";
import { Button, Tag } from "../ui";

const SAVE_SHORT: Record<SaveKey, string> = {
  fortitude: "Fort",
  reflex: "Ref",
  will: "Will",
};

export function MonsterActions({
  monster,
  tokenName,
  conditions = [],
  secret,
  onSecretChange,
  onRoll,
  onChat,
}: {
  monster: Monster;
  tokenName: string;
  conditions?: TokenCondition[];
  secret: boolean;
  onSecretChange: (value: boolean) => void;
  onRoll: (formula: string, label: string, dc: number | null, gmOnly: boolean) => void;
  onChat: (content: string, gmOnly: boolean) => void;
}) {
  const conditionEffects = conditionModifiers(conditions, { level: monster.level });
  const dcPenalty = conditionEffects.allChecks;
  const spellcasting = monster.spellcasting ?? [];
  const spells = monster.abilities.filter((ability) => ability.type === "spell");
  const spellGroups: { entry: MonsterSpellcastingEntry | null; spells: MonsterAbility[] }[] =
    spellcasting
      .map((entry) => ({
        entry,
        spells: spells.filter((spell) => spell.spellcastingId === entry.id),
      }))
      .filter((group) => group.spells.length > 0);
  const unmatchedSpells = spells.filter(
    (spell) =>
      !spell.spellcastingId || !spellcasting.some((entry) => entry.id === spell.spellcastingId)
  );
  if (unmatchedSpells.length) {
    spellGroups.push({ entry: null, spells: unmatchedSpells });
  }
  const abilityActions = monster.abilities
    .filter((ability) => ability.type !== "spell")
    .map((ability) => {
      const save = parseSaveDc(ability.description);
      return {
        ability,
        save: save ? { ...save, dc: save.dc + dcPenalty } : null,
        damage: parseDamageFromText(ability.description),
      };
    })
    .filter((entry) => entry.save || entry.damage.length);

  const roll = (formula: string, label: string) => onRoll(formula, label, null, secret);
  const postAbilityUse = (ability: MonsterAbility, save: ReturnType<typeof parseSaveDc>) => {
    const detail = save
      ? ` — DC ${save.dc} ${save.basic ? "basic " : ""}${save.save ? SAVE_LABELS[save.save] : ""}`
      : "";
    onChat(`${tokenName} uses ${ability.name}${detail}.`, secret);
  };
  const castSpell = (spell: MonsterAbility, entry: MonsterSpellcastingEntry | null) => {
    const rank = typeof spell.rank === "number" ? ` (rank ${spell.rank})` : "";
    const save = spellSaveLabel(entry, spell);
    onChat(`${tokenName} casts ${spell.name}${rank}${save ? ` — ${save}` : ""}.`, secret);
  };

  return (
    <section className="monster-actions" aria-label={`${tokenName} actions`}>
      <div className="monster-actions-head">
        <strong>
          <Skull size={13} /> Monster actions
        </strong>
        <label className="monster-secret" title="Keep these rolls out of the player chat">
          <input
            type="checkbox"
            checked={secret}
            onChange={(event) => onSecretChange(event.target.checked)}
          />
          <Lock size={11} /> GM only
        </label>
      </div>

      {monster.attacks.length ? (
        <div className="monster-action-group">
          <span className="monster-action-label">
            <Swords size={12} /> Strikes
          </span>
          {monster.attacks.map((attack, attackIndex) => {
            const label = `${tokenName}: ${attack.name}`;
            const attackAbility =
              attack.type === "ranged" || attack.traits.includes("finesse") ? "dex" : "str";
            const attackPenalty =
              Math.abs(conditionEffects.checks[attackAbility]) +
              Math.abs(conditionEffects.attackCircumstance);
            const adjustedBonus = attack.bonus - attackPenalty;
            const damageDelta = attack.type === "ranged" ? 0 : conditionEffects.damage;
            const parts = parseMonsterDamage(attack.damage).map((part) => ({
              ...part,
              formula: adjustMonsterDamage(part.formula, damageDelta),
            }));
            const agile = attack.traits.includes("agile");
            return (
              <div
                className="monster-action-row"
                key={`${attack.name}-${attack.bonus}-${attackIndex}`}
              >
                <div className="monster-action-title">
                  <strong>{attack.name}</strong>
                  <span className="tiny muted">
                    {attack.type === "ranged" && attack.range
                      ? `Ranged ${attack.range} ft.`
                      : "Melee"}
                    {attack.traits.length ? ` · ${attack.traits.slice(0, 3).join(", ")}` : ""}
                  </span>
                </div>
                <div className="monster-roll-row">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Dices size={12} />}
                    title={`Roll ${attack.name} attack`}
                    onClick={() => roll(monsterAttackFormula(adjustedBonus), `${label} attack`)}
                  >
                    {signed(adjustedBonus)}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Second attack with the multiple attack penalty"
                    onClick={() =>
                      roll(
                        monsterAttackPenaltyFormula(
                          { ...attack, bonus: adjustedBonus },
                          agile ? 4 : 5
                        ),
                        `${label} attack (2nd)`
                      )
                    }
                  >
                    2nd
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Third attack with the multiple attack penalty"
                    onClick={() =>
                      roll(
                        monsterAttackPenaltyFormula(
                          { ...attack, bonus: adjustedBonus },
                          agile ? 8 : 10
                        ),
                        `${label} attack (3rd)`
                      )
                    }
                  >
                    3rd
                  </Button>
                  {parts.length ? (
                    parts.map((part) => (
                      <Button
                        key={`${part.formula}-${part.type}`}
                        size="sm"
                        variant="ghost"
                        title={`Roll ${part.type} damage`}
                        onClick={() => roll(part.formula, `${label} damage (${part.type})`)}
                      >
                        {part.formula} {part.type}
                      </Button>
                    ))
                  ) : attack.damage ? (
                    <span className="tiny muted">{attack.damage}</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="monster-action-group">
        <span className="monster-action-label">Checks</span>
        <div className="monster-roll-row">
          <Button
            size="sm"
            variant="ghost"
            title="Roll Perception"
            onClick={() =>
              roll(
                monsterPerceptionFormula(monster, Math.abs(conditionEffects.perception)),
                `${tokenName}: Perception`
              )
            }
          >
            Perception {signed(monster.perception + conditionEffects.perception)}
          </Button>
          {(["fortitude", "reflex", "will"] as SaveKey[]).map((save) => (
            <Button
              key={save}
              size="sm"
              variant="ghost"
              title={`Roll ${SAVE_LABELS[save]} save`}
              onClick={() =>
                roll(
                  monsterSaveFormula(monster, save, Math.abs(conditionEffects.saves[save])),
                  `${tokenName}: ${SAVE_LABELS[save]} save`
                )
              }
            >
              {SAVE_SHORT[save]} {signed(monster[save] + conditionEffects.saves[save])}
            </Button>
          ))}
        </div>
      </div>

      {spellGroups.length ? (
        <div className="monster-action-group">
          <span className="monster-action-label">
            <Sparkles size={12} /> Spells
          </span>
          {spellGroups.map(({ entry, spells: groupSpells }) => {
            const adjustedDc = entry?.dc ? entry.dc + dcPenalty : null;
            const baseSpellAttack = spellAttackBonus(entry);
            const adjustedSpellAttack =
              baseSpellAttack === null ? null : baseSpellAttack + dcPenalty;
            return (
              <details
                className="monster-spell-group"
                key={entry?.id ?? "unlinked"}
                open={groupSpells.length <= 10}
              >
                <summary className="monster-spell-head">
                  <strong>{entry?.name ?? "Rituals & unlinked spells"}</strong>
                  <span className="tiny muted">
                    {entry
                      ? [entry.tradition, adjustedDc !== null ? `DC ${adjustedDc}` : "DC not set"]
                          .filter(Boolean)
                          .join(" · ")
                      : "No spellcasting entry"}
                  </span>
                  <span className="tiny muted">
                    {groupSpells.length} {groupSpells.length === 1 ? "spell" : "spells"}
                  </span>
                </summary>
                <div className="monster-spell-list">
                  {adjustedSpellAttack !== null ? (
                    <div className="monster-roll-row">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Dices size={12} />}
                        onClick={() =>
                          roll(`1d20${signed(adjustedSpellAttack)}`, `${tokenName}: Spell attack`)
                        }
                      >
                        Spell attack {signed(adjustedSpellAttack)}
                      </Button>
                    </div>
                  ) : null}
                  {groupSpells.map((spell, spellIndex) => {
                    const entryForSpell = spellcastingEntryFor(monster, spell);
                    const damage = monsterSpellDamage(spell);
                    const baseSpellAttackForSpell = spellAttackBonus(entryForSpell);
                    const adjustedSpellAttackForSpell =
                      baseSpellAttackForSpell === null ? null : baseSpellAttackForSpell + dcPenalty;
                    const baseSave = spellSaveLabel(entryForSpell, spell);
                    const save =
                      baseSave && dcPenalty
                        ? baseSave.replace(
                            /DC\s*(\d+)/i,
                            (_match, value: string) => `DC ${Number(value) + dcPenalty}`
                          )
                        : baseSave;
                    return (
                      <div
                        className="monster-spell-row"
                        key={`${spell.name}-${spell.rank ?? ""}-${spellIndex}`}
                      >
                        <div className="monster-action-title">
                          <strong>{spell.name}</strong>
                          <span className="tiny muted">
                            {typeof spell.rank === "number"
                              ? spell.rank === 0
                                ? "Cantrip"
                                : `Rank ${spell.rank}`
                              : "Spell"}
                            {spell.actions
                              ? ` · ${spell.actions} action${spell.actions === 1 ? "" : "s"}`
                              : ""}
                            {spell.traits.includes("attack") ? " · attack" : ""}
                          </span>
                        </div>
                        <div className="monster-roll-row">
                          {spell.traits.includes("attack") &&
                          adjustedSpellAttackForSpell !== null ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Dices size={12} />}
                              onClick={() =>
                                roll(
                                  `1d20${signed(adjustedSpellAttackForSpell)}`,
                                  `${tokenName}: ${spell.name} spell attack`
                                )
                              }
                            >
                              Attack {signed(adjustedSpellAttackForSpell)}
                            </Button>
                          ) : null}
                          {damage.map((part) => (
                            <Button
                              key={`${part.formula}-${part.type}`}
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                roll(
                                  part.formula,
                                  `${tokenName}: ${spell.name} damage (${part.type})`
                                )
                              }
                            >
                              {part.formula} {part.type}
                            </Button>
                          ))}
                          {save ? <Tag tone="neutral">{save}</Tag> : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => castSpell(spell, entryForSpell)}
                          >
                            Cast
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </div>
      ) : null}

      {abilityActions.length ? (
        <details
          className="monster-action-group monster-ability-group"
          open={abilityActions.length <= 4}
        >
          <summary className="monster-action-label">Abilities ({abilityActions.length})</summary>
          {abilityActions.map(({ ability, save, damage }, abilityIndex) => (
            <div
              className="monster-action-row"
              key={`${ability.name}-${ability.type}-${abilityIndex}`}
            >
              <div className="monster-action-title">
                <strong>{ability.name}</strong>
                <span className="tiny muted">
                  {ability.actions
                    ? `${ability.actions} action${ability.actions === 1 ? "" : "s"}`
                    : (ability.actionType ?? "Ability")}
                </span>
              </div>
              <div className="monster-roll-row">
                {save ? (
                  <Tag tone="neutral">
                    DC {save.dc}
                    {save.basic ? " basic" : ""}
                    {save.save ? ` ${SAVE_LABELS[save.save]}` : ""}
                  </Tag>
                ) : null}
                {damage.map((part) => (
                  <Button
                    key={`${part.formula}-${part.type}`}
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      roll(part.formula, `${tokenName}: ${ability.name} damage (${part.type})`)
                    }
                  >
                    {part.formula} {part.type}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => postAbilityUse(ability, save)}>
                  Use
                </Button>
              </div>
            </div>
          ))}
        </details>
      ) : null}
    </section>
  );
}

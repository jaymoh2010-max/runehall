import { BookOpen, Dices, Lock, Skull, Sparkles, Swords } from "lucide-react";
import { recallKnowledgeFor } from "../../../shared/recallKnowledge";
import type {
  Monster,
  MonsterAbility,
  MonsterSpellcastingEntry,
  SaveKey,
  TokenCondition,
} from "../../../shared/types";
import { SAVE_LABELS } from "../../../shared/types";
import { signed } from "../../../shared/dice";
import {
  monsterAttackFormula,
  monsterSpellDamage,
  parseDamageFromText,
  parseSaveDc,
  parseMonsterDamage,
  spellAttackBonus,
  spellAttackFormula,
  spellSaveLabel,
  spellcastingEntryFor,
} from "../../../shared/monsterActions";
import { addFlatModifier, adjustDcLabel, monsterConditionPenalties } from "./monsterActionText";
import { ActionCost, Button, Tag } from "../ui";

const SAVE_SHORT: Record<SaveKey, string> = {
  fortitude: "Fort",
  reflex: "Ref",
  will: "Will",
};

/** GM reference: Recall Knowledge DC, identifying skills, and Lore DCs. */
function RecallKnowledgeLine({ monster }: { monster: Monster }) {
  const info = recallKnowledgeFor(monster);
  return (
    <p
      className="monster-recall tiny"
      title={`Applicable Lore: DC ${info.loreDc.broad} (broad) or DC ${info.loreDc.specific} (specific)`}
    >
      <BookOpen size={11} aria-hidden="true" /> Recall Knowledge <strong>DC {info.dc}</strong>
      {info.rarity ? <span className="muted"> ({info.rarity})</span> : null}
      {info.skills.length ? <span> · {info.skills.join(" or ")}</span> : null}
      <span className="muted">
        {" "}
        · Lore DC {info.loreDc.broad}/{info.loreDc.specific}
      </span>
    </p>
  );
}

export function MonsterActions({
  monster,
  tokenName,
  conditions = [],
  secret,
  onSecretChange,
  onRoll,
  onChat,
  isGm = false,
}: {
  monster: Monster;
  tokenName: string;
  conditions?: TokenCondition[];
  /** Shows GM-only reference data such as Recall Knowledge DCs. */
  isGm?: boolean;
  secret: boolean;
  onSecretChange: (value: boolean) => void;
  onRoll: (formula: string, label: string, dc: number | null, gmOnly: boolean) => void;
  onChat: (content: string, gmOnly: boolean) => void;
}) {
  const conditionPenalties = monsterConditionPenalties(conditions, monster.level);
  const conditionNames = conditionPenalties.labels;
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
        save,
        damage: parseDamageFromText(ability.description),
      };
    })
    .filter((entry) => entry.save || entry.damage.length);

  const roll = (formula: string, label: string) => onRoll(formula, label, null, secret);
  const strikeAttackFormula = (bonus: number, attackType: string, mapPenalty = 0) =>
    monsterAttackFormula(
      bonus +
        (attackType === "ranged"
          ? conditionPenalties.rangedAttack
          : conditionPenalties.meleeAttack),
      mapPenalty
    );
  const strikePenalty = (attackType: string) =>
    attackType === "ranged" ? conditionPenalties.rangedAttack : conditionPenalties.meleeAttack;
  const postAbilityUse = (ability: MonsterAbility, save: ReturnType<typeof parseSaveDc>) => {
    const detail = save
      ? ` — DC ${save.dc + conditionPenalties.dc} ${save.basic ? "basic " : ""}${save.save ? SAVE_LABELS[save.save] : ""}`
      : "";
    onChat(`${tokenName} uses ${ability.name}${detail}.`, secret);
  };
  const castSpell = (spell: MonsterAbility, entry: MonsterSpellcastingEntry | null) => {
    const rank = typeof spell.rank === "number" ? ` (rank ${spell.rank})` : "";
    const save = spellSaveLabel(entry, spell);
    const adjustedSave = save ? adjustDcLabel(save, conditionPenalties.dc) : null;
    onChat(
      `${tokenName} casts ${spell.name}${rank}${adjustedSave ? ` — ${adjustedSave}` : ""}.`,
      secret
    );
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
            aria-label="GM only"
            checked={secret}
            onChange={(event) => onSecretChange(event.target.checked)}
          />
          {secret ? <Lock size={11} /> : null} {secret ? "GM only" : "Public"}
        </label>
      </div>
      {isGm ? <RecallKnowledgeLine monster={monster} /> : null}
      <p className="tiny muted">Untargeted rolls</p>
      {conditionNames.length ? (
        <p
          className="monster-condition-note tiny muted"
          title={conditionPenalties.notes.join(" ") || "Token conditions"}
        >
          Condition modifiers applied: {conditionNames.join(", ")}
        </p>
      ) : null}

      {monster.attacks.length ? (
        <div className="monster-action-group">
          <span className="monster-action-label">
            <Swords size={12} /> Strikes
          </span>
          {monster.attacks.map((attack, attackIndex) => {
            const label = `${tokenName}: ${attack.name}`;
            const parts = parseMonsterDamage(attack.damage);
            const agile = attack.traits.includes("agile");
            const damagePenalty = attack.type === "ranged" ? 0 : conditionPenalties.damage;
            return (
              <div
                className="monster-action-row"
                key={`${attack.name}-${attack.bonus}-${attackIndex}`}
              >
                <div className="monster-action-title">
                  <div className="monster-action-title-head">
                    <strong>{attack.name}</strong>
                    <ActionCost actions={1} />
                  </div>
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
                    onClick={() =>
                      roll(strikeAttackFormula(attack.bonus, attack.type), `${label} attack`)
                    }
                  >
                    {signed(attack.bonus + strikePenalty(attack.type))}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Second attack with the multiple attack penalty"
                    onClick={() =>
                      roll(
                        strikeAttackFormula(attack.bonus, attack.type, agile ? 4 : 5),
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
                        strikeAttackFormula(attack.bonus, attack.type, agile ? 8 : 10),
                        `${label} attack (3rd)`
                      )
                    }
                  >
                    3rd
                  </Button>
                  {parts.length ? (
                    parts.map((part) => {
                      const formula = addFlatModifier(part.formula, damagePenalty);
                      return (
                        <Button
                          key={`${part.formula}-${part.type}`}
                          size="sm"
                          variant="ghost"
                          title={`Roll ${part.type} damage`}
                          onClick={() => roll(formula, `${label} damage (${part.type})`)}
                        >
                          {formula} {part.type}
                        </Button>
                      );
                    })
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
                `1d20${signed(monster.perception + conditionPenalties.perception)}`,
                `${tokenName}: Perception`
              )
            }
          >
            Perception {signed(monster.perception + conditionPenalties.perception)}
          </Button>
          {(["fortitude", "reflex", "will"] as SaveKey[]).map((save) => (
            <Button
              key={save}
              size="sm"
              variant="ghost"
              title={`Roll ${SAVE_LABELS[save]} save`}
              onClick={() =>
                roll(
                  `1d20${signed(monster[save] + conditionPenalties.saves[save])}`,
                  `${tokenName}: ${SAVE_LABELS[save]} save`
                )
              }
            >
              {SAVE_SHORT[save]} {signed(monster[save] + conditionPenalties.saves[save])}
            </Button>
          ))}
        </div>
      </div>

      {spellGroups.length ? (
        <div className="monster-action-group">
          <span className="monster-action-label">
            <Sparkles size={12} /> Spells
          </span>
          {spellGroups.map(({ entry, spells: groupSpells }) => (
            <details
              className="monster-spell-group"
              key={entry?.id ?? "unlinked"}
              open={groupSpells.length <= 10}
            >
              <summary className="monster-spell-head">
                <strong>{entry?.name ?? "Rituals & unlinked spells"}</strong>
                <span className="tiny muted">
                  {entry
                    ? [
                        entry.tradition,
                        entry.dc ? `DC ${entry.dc + conditionPenalties.dc}` : "DC not set",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "No spellcasting entry"}
                </span>
                <span className="tiny muted">
                  {groupSpells.length} {groupSpells.length === 1 ? "spell" : "spells"}
                </span>
              </summary>
              <div className="monster-spell-list">
                {spellAttackBonus(entry) !== null ? (
                  <div className="monster-roll-row">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Dices size={12} />}
                      onClick={() =>
                        roll(
                          addFlatModifier(
                            spellAttackFormula(entry, groupSpells[0])!,
                            conditionPenalties.spellAttack
                          ),
                          `${tokenName}: Spell attack`
                        )
                      }
                    >
                      Spell attack{" "}
                      {signed(spellAttackBonus(entry)! + conditionPenalties.spellAttack)}
                    </Button>
                  </div>
                ) : null}
                {groupSpells.map((spell, spellIndex) => {
                  const entryForSpell = spellcastingEntryFor(monster, spell);
                  const damage = monsterSpellDamage(spell);
                  const attackFormula = spell.traits.includes("attack")
                    ? spellAttackFormula(entryForSpell, spell)
                    : null;
                  const save = spellSaveLabel(entryForSpell, spell);
                  const adjustedSave = save ? adjustDcLabel(save, conditionPenalties.dc) : null;
                  return (
                    <div
                      className="monster-spell-row"
                      key={`${spell.name}-${spell.rank ?? ""}-${spellIndex}`}
                    >
                      <div className="monster-action-title">
                        <div className="monster-action-title-head">
                          <strong>{spell.name}</strong>
                          <ActionCost actions={spell.actions} actionType={spell.actionType} />
                        </div>
                        <span className="tiny muted">
                          {typeof spell.rank === "number"
                            ? spell.rank === 0
                              ? "Cantrip"
                              : `Rank ${spell.rank}`
                            : "Spell"}
                          {spell.traits.includes("attack") ? " · attack" : ""}
                        </span>
                      </div>
                      <div className="monster-roll-row">
                        {attackFormula ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Dices size={12} />}
                            onClick={() =>
                              roll(
                                addFlatModifier(attackFormula, conditionPenalties.spellAttack),
                                `${tokenName}: ${spell.name} spell attack`
                              )
                            }
                          >
                            Attack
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
                        {adjustedSave ? <Tag tone="neutral">{adjustedSave}</Tag> : null}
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
          ))}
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
                <div className="monster-action-title-head">
                  <strong>{ability.name}</strong>
                  <ActionCost actions={ability.actions} actionType={ability.actionType} />
                </div>
              </div>
              <div className="monster-roll-row">
                {save ? (
                  <Tag tone="neutral">
                    DC {save.dc + conditionPenalties.dc}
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

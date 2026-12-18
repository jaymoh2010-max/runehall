import { Dices, Lock, Shield, Skull, Swords } from "lucide-react";
import type { DiceRollMeta, RollResult, Token } from "../../../shared/types";
import { applyAttackPenalty, signed } from "../../../shared/dice";
import { Button } from "../ui";

export type ThrallRollHandler = (
  formula: string,
  label: string,
  dc: number | null,
  gmOnly: boolean,
  requestId?: string | null,
  upgradeSuccess?: boolean,
  onResult?: (result: RollResult) => void,
  meta?: DiceRollMeta
) => void;

const DAMAGE_LABELS: Record<string, string> = {
  bludgeoning: "Bludgeoning",
  piercing: "Piercing",
  slashing: "Slashing",
  spirit: "Spirit",
  void: "Void",
};

export function ThrallSheet({
  token,
  canRoll,
  onRoll,
  secret = false,
  onSecretChange,
}: {
  token: Token;
  canRoll: boolean;
  onRoll: ThrallRollHandler;
  secret?: boolean;
  onSecretChange?: (value: boolean) => void;
}) {
  const thrall = token.thrall;
  if (!thrall) return null;
  const attackFormula = `1d20${signed(thrall.spellAttack)}`;
  const gmOnly = Boolean(secret);

  const rollAttack = (penalty: number, suffix = "") => {
    onRoll(
      applyAttackPenalty(attackFormula, penalty),
      `${token.name}: Strike attack${suffix}`,
      null,
      gmOnly,
      undefined,
      undefined,
      undefined,
      { rollKind: "attack" }
    );
  };

  const rollDamage = (type: string) => {
    onRoll(
      thrall.damageFormula,
      `${token.name}: Strike damage (${type})`,
      null,
      gmOnly,
      undefined,
      undefined,
      undefined,
      { rollKind: "damage", damage: { damageType: type } }
    );
  };

  const rollEscape = () => {
    onRoll(attackFormula, `${token.name}: Escape`, null, gmOnly, undefined, undefined, undefined, {
      rollKind: "check",
    });
  };

  const rollBonusSpirit = () => {
    onRoll(
      String(thrall.bonusSpiritDamage),
      `${token.name}: ${thrall.holyTrait ?? "bonus"} spirit damage`,
      null,
      gmOnly,
      undefined,
      undefined,
      undefined,
      { rollKind: "damage", damage: { damageType: "spirit" } }
    );
  };

  const speedText = `${thrall.speed} ft.${
    thrall.movementModes.length ? ` (${thrall.movementModes.join("/")} ${thrall.speed} ft.)` : ""
  }`;
  const enhancementNotes: string[] = [];
  if (thrall.grimFascination === "blood") {
    enhancementNotes.push(
      "Blood enhancement: when this thrall is destroyed, its creator regains HP (1, plus 1 at 5th level and every 4 levels thereafter)."
    );
  } else if (thrall.grimFascination === "bone") {
    enhancementNotes.push("Bone enhancement: this thrall's Speed is increased by 5 feet.");
  } else if (thrall.grimFascination === "flesh") {
    enhancementNotes.push(
      "Flesh enhancement: when destroyed, its creator can leave difficult terrain in its space for 10 minutes."
    );
  } else if (thrall.grimFascination === "spirit") {
    enhancementNotes.push(
      "Spirit enhancement: when this thrall Strikes, its creator can choose spirit or void damage instead of physical damage."
    );
  }
  if (thrall.holyTrait) {
    enhancementNotes.push(
      `The ${thrall.holyTrait === "holy" ? "Hallowed" : "Unholy"} Dead: Strikes gain the ${thrall.holyTrait} trait and deal ${thrall.bonusSpiritDamage} additional spirit damage.`
    );
  }
  if (thrall.movementModes.length) {
    enhancementNotes.push(
      `Mobile Thralls: climb or swim Speed equal to its land Speed${
        thrall.movementModes.includes("fly") ? "; it can choose a fly Speed and stays airborne" : ""
      }.`
    );
  }
  if (thrall.fatalMethod === "puppeteer") {
    enhancementNotes.push(
      "Puppeteer: once per round when Create Thrall is cast, one additional thrall can be created (up to 3 with one casting)."
    );
  } else if (thrall.fatalMethod === "reaper") {
    enhancementNotes.push(
      "Reaper's Thrall Teamwork: once per round after casting Create Thrall, its creator can make a melee Strike against a creature within reach that is adjacent to a thrall as a free action."
    );
  }

  return (
    <section className="thrall-sheet" aria-label={`${token.name} temporary character sheet`}>
      <div className="thrall-sheet-head">
        <div>
          <span className="play-eyebrow">Temporary character sheet</span>
          <strong>{token.name}</strong>
          <span className="tiny muted">
            Level -1 · Mindless, Undead · Created by {thrall.ownerName || "necromancer"}
          </span>
        </div>
        <Shield size={20} aria-hidden="true" />
      </div>
      <div className="thrall-sheet-stats">
        <div>
          <span>Hit Points</span>
          <strong>
            {token.hpCurrent ?? 1} / {token.hpMax ?? 1}
          </strong>
        </div>
        <div>
          <span>Speed</span>
          <strong>{speedText}</strong>
        </div>
        <div>
          <span>AC</span>
          <strong>Auto</strong>
        </div>
        <div>
          <span>Size</span>
          <strong>{thrall.size === "small" ? "Small" : "Medium"}</strong>
        </div>
      </div>
      <p className="tiny muted thrall-sheet-note">
        A thrall automatically fails all checks, and any check made against a thrall automatically
        succeeds. It is immune to bleed, death effects, disease, mental, and poison. Its space is
        difficult terrain, it cannot hold its ground, and it acts only when commanded. Temporary: 1
        minute.
      </p>
      {enhancementNotes.length ? (
        <ul className="thrall-sheet-notes tiny muted">
          {enhancementNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {canRoll ? (
        <section className="monster-actions" aria-label={`${token.name} actions`}>
          <div className="monster-actions-head">
            <strong>
              <Skull size={13} /> Command a Thrall
            </strong>
            {onSecretChange ? (
              <label className="monster-secret" title="Keep these rolls out of the player chat">
                <input
                  type="checkbox"
                  checked={secret}
                  onChange={(event) => onSecretChange(event.target.checked)}
                />
                <Lock size={11} /> GM only
              </label>
            ) : null}
          </div>
          <div className="monster-action-group">
            <span className="monster-action-label">
              <Swords size={12} /> Strike (1 action)
            </span>
            <p className="tiny muted">
              Melee unarmed Strike using {thrall.ownerName || "its creator"}&apos;s spell attack
              modifier. It uses and counts toward the creator&apos;s multiple attack penalty.
            </p>
            <div className="monster-roll-row">
              <Button
                size="sm"
                variant="secondary"
                icon={<Dices size={12} />}
                title="Roll the thrall's Strike attack"
                onClick={() => rollAttack(0)}
              >
                Strike {signed(thrall.spellAttack)}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="Second Strike with the multiple attack penalty"
                onClick={() => rollAttack(5, " (2nd)")}
              >
                2nd
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="Third Strike with the multiple attack penalty"
                onClick={() => rollAttack(10, " (3rd)")}
              >
                3rd
              </Button>
            </div>
            <div className="monster-roll-row">
              {thrall.damageTypes.map((type) => (
                <Button
                  key={type}
                  size="sm"
                  variant="ghost"
                  title={`Roll ${DAMAGE_LABELS[type] ?? type} Strike damage`}
                  onClick={() => rollDamage(type)}
                >
                  {thrall.damageFormula} {type}
                </Button>
              ))}
              {thrall.bonusSpiritDamage > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  title="Roll the additional spirit damage from The Hallowed/Unholy Dead"
                  onClick={rollBonusSpirit}
                >
                  +{thrall.bonusSpiritDamage} spirit
                </Button>
              ) : null}
            </div>
          </div>
          <div className="monster-action-group">
            <span className="monster-action-label">
              <Dices size={12} /> Other commands
            </span>
            <div className="monster-roll-row">
              <Button
                size="sm"
                variant="ghost"
                title="Escape using the creator's spell attack modifier"
                onClick={rollEscape}
              >
                Escape {signed(thrall.spellAttack)}
              </Button>
            </div>
            <p className="tiny muted">
              Command a Thrall can instead make it Crawl, Drop Prone, Interact, Stand, or Stride.
              Escape uses the spell attack modifier and counts toward the multiple attack penalty.
            </p>
          </div>
        </section>
      ) : (
        <p className="tiny muted">
          Only {thrall.ownerName || "the creating necromancer"} or the GM can roll from this
          temporary sheet.
        </p>
      )}
    </section>
  );
}

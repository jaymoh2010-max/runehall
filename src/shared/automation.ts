import type { Equipment, Feat } from "./types";
import { featChoice, featEffect, featGrant, itemEffect } from "./effects";
import { staffEffectInfo } from "./itemSpellcasting";
import { isHandwrapsOfMightyBlows } from "./runes";

export type AutomationLevel = "full" | "partial" | "manual" | "unknown";

export interface AutomationInfo {
  level: AutomationLevel;
  reason: string;
}

export const AUTOMATION_LABELS: Record<AutomationLevel, string> = {
  full: "Automated",
  partial: "Partly automated",
  manual: "Manual",
  unknown: "No structured automation known",
};

export const AUTOMATION_HINTS: Record<AutomationLevel, string> = {
  full: "Runehall applies this option's mechanics to the sheet.",
  partial: "Runehall applies the structured parts; check the description for conditional effects.",
  manual: "Runehall does not apply this effect automatically. Track it yourself during play.",
  unknown:
    "Runehall found no structured automation for this option. Read the description and track it manually.",
};

const MECHANICAL_TEXT =
  /\b(bonus|penalty|resistance|weakness|condition|damage|speed|strike|check|save|dc|hp|hit points|proficiency|trained|expert|master|legendary|grant|gain|increase|reduce|immunity|sense|darkvision|low-light|circumstance|status|item bonus|action|reaction|attack|move|spell|focus|hero point|fortune|reroll|recall knowledge|exploration|downtime|craft|earn income|identify|maneuver|grapple|trip|shove|disarm|climb|swim|fall|jump|escape|squeeze|balance|track|sense direction|hide|sneak|ally|enemy)\b/i;

/**
 * Curated overrides can be added here as specific feats are verified. The
 * compendium does not carry structured rule elements for feats, so the default
 * is necessarily text-based and conservative.
 */
const FEAT_OVERRIDES: Record<string, AutomationInfo> = {
  // Diehard is applied by damage.ts when it raises the dying threshold.
  "feat:I0BhPWqYf1bbzEYg": {
    level: "full",
    reason: "Runehall raises your dying threshold to 5.",
  },
  // Robust Health is applied by the recovery and Battle Medicine routes.
  "feat:yTLGclKtWVFZLKIz": {
    level: "full",
    reason:
      "Runehall adds the extra recovery healing and shortens Battle Medicine immunity to 1 hour.",
  },
  // Skill Training is repeatable; every stored pick is applied, but the
  // builder must record each repeat separately.
  "feat:P6icK2DbRoZ3H6kc": {
    level: "partial",
    reason:
      "Every stored Skill Training pick is applied to the sheet; repeat picks need a separate choice entry.",
  },
  "feat:W6Gl9ePmItfDHji0": {
    level: "partial",
    reason:
      "The chosen Assurance skill is recorded; the take-10 result still has to be used at the table.",
  },
  // The Refocus action refills the whole pool for these Focus feats.
  "feat:ikjPRBeBUWV6hYFF": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:zSTPB1FFWMfA1JPi": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:YTHsakqXumdMU0dn": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:FIsMdgvGji5Nci8l": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:vVhgYkOU9mPTGTxF": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:SxRlPreuyiksnfrM": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:p2tFR4yBauu8t3mC": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:UIRcjHxuSedoDOj4": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:4l0ewDg4gMfkU2pi": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:fcFrxvqbIX6k71os": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:RSUmrIiFBEchdM8B": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:47Vapyhg9icGV6ce": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:2aFtxqRPnC4OXUGC": {
    level: "full",
    reason: "Runehall completely refills your focus pool when you use Refocus.",
  },
  "feat:QC2ecMZ57MRJlxco": {
    level: "partial",
    reason:
      "Runehall refills your whole focus pool on Refocus; the bonded-item possession requirement remains table-tracked.",
  },
  "feat:Bi4rdz48MgkSY7su": {
    level: "partial",
    reason:
      "Runehall restores 2 Focus Points on Refocus after you spend 2 since your last Refocus; the spell proficiency upgrade remains manual.",
  },
  "feat:o1Vo4PvU09UY8sj7": {
    level: "full",
    reason:
      "Runehall restores 3 Focus Points on Refocus after you spend 3 since your last Refocus.",
  },
};

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

/**
 * Conservative automation labels. "Full" means the sheet math is expected to
 * match the option without extra bookkeeping. When in doubt, prefer "manual"
 * so the table knows what still needs a human.
 */
export function automationForFeat(feat: Feat): AutomationInfo {
  const override = FEAT_OVERRIDES[feat.id];
  if (override) return override;
  const effect = featEffect(feat.id);
  if (effect) {
    const numeric =
      Boolean(effect.hpPerLevel) ||
      Boolean(effect.speed) ||
      Boolean(effect.initiativeBonus) ||
      Boolean(effect.initiativeStatus) ||
      Boolean(effect.initiativeCircumstance) ||
      Boolean(effect.untrainedImprovisation) ||
      Boolean(effect.armorProficiency) ||
      Boolean(effect.weaponProficiency) ||
      Boolean(effect.apexAbilities?.length) ||
      Boolean(effect.specificWeaponProficiency?.length) ||
      Boolean(effect.investedLimit) ||
      Boolean(effect.ignoreArmorSpeedPenalty) ||
      Boolean(effect.speedPenaltyReduction) ||
      Boolean(effect.trainedSkills?.length) ||
      Boolean(effect.skillRanks) ||
      Boolean(effect.lore?.length) ||
      Boolean(effect.senses?.length) ||
      Boolean(effect.languages?.length);
    return numeric
      ? effect.notes?.length
        ? {
            level: "partial",
            reason: "Runehall applies the numeric effect; the remaining note needs table tracking.",
          }
        : { level: "full", reason: "Runehall applies this feat's mechanics to the sheet." }
      : { level: "partial", reason: "Runehall records the effect as a note for the table." };
  }
  if (featChoice(feat.id)) {
    return {
      level: "full",
      reason: "Choose the option in the builder; Runehall applies it to the sheet.",
    };
  }
  if (featGrant(feat.id)) {
    return {
      level: "full",
      reason: "Choose the granted feat in the builder; its effects apply to the sheet.",
    };
  }
  if (MECHANICAL_TEXT.test(plainText(feat.description))) {
    return {
      level: "manual",
      reason: "This feat's mechanical effect is not applied to the sheet automatically.",
    };
  }
  return {
    level: "unknown",
    reason:
      "Runehall found no structured automation for this feat. Read the description and track it manually.",
  };
}

export function automationForEquipment(item: Equipment): AutomationInfo {
  const effect = itemEffect(item.id);
  if (effect) {
    const numeric =
      Boolean(effect.skillItemBonus) ||
      Boolean(effect.perceptionItemBonus) ||
      Boolean(effect.saveItemBonus) ||
      Boolean(effect.acItemBonus) ||
      Boolean(effect.apexAbilities?.length) ||
      Boolean(effect.hpPerLevel) ||
      Boolean(effect.initiativeBonus) ||
      Boolean(effect.initiativeStatus) ||
      Boolean(effect.initiativeCircumstance) ||
      Boolean(effect.speed);
    return numeric
      ? {
          level: "partial",
          reason:
            "Runehall applies the item and apex bonuses when the item is equipped and invested; activated or conditional effects may need tracking.",
        }
      : {
          level: "manual",
          reason: "This item's effects are not applied to the sheet automatically.",
        };
  }
  const isBaseGear =
    item.level === 0 &&
    !item.traits?.includes("magical") &&
    Boolean(item.weapon || item.armor || item.shield);
  if (isBaseGear) {
    return {
      level: "full",
      reason: "Base weapon, armor, or shield math is applied to the sheet.",
    };
  }
  if (item.traits?.includes("staff")) {
    const info = staffEffectInfo(item);
    if (
      info &&
      (info.bonuses.length || info.resistances.length || info.healingBonus || info.triggers.length)
    ) {
      return {
        level: "partial",
        reason:
          "Staff checks can be rolled with their printed bonuses; equipped initiative and passive item bonuses apply to the sheet, while triggered effects post a reminder.",
      };
    }
  }
  if (isHandwrapsOfMightyBlows(item)) {
    return {
      level: "partial",
      reason:
        "Rune bonuses apply to your unarmed strikes when the handwraps are equipped and invested; activated effects may need tracking.",
    };
  }
  if (item.weapon || item.armor || item.shield) {
    return {
      level: "partial",
      reason:
        "Base gear math is applied; activated, conditional, or rune-like effects may need tracking.",
    };
  }
  return {
    level: "manual",
    reason: "This item's effects are not applied to the sheet automatically.",
  };
}

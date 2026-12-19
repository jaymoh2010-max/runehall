import type { FastifyInstance } from "fastify";
import { canEditCharacter, getCampaignRole, getCharacter } from "./access";
import { contextForCharacter } from "./campaignContext";
import { db, type MessageRow } from "./db";
import { syncCharacterDraft } from "./routes/characters";
import { rollFormula, upgradeDegreeOfSuccess } from "../shared/dice";
import { clampHeroPoints } from "../shared/heroPoints";
import { characterSummary, normalizeCharacterDraft } from "../shared/rules";
import type { RollResult } from "../shared/types";
import { now, parseJson } from "./util";

export const HERO_REROLL_SUFFIX = " (Hero Point reroll)";

export type HeroRerollPlan =
  | { ok: false; error: string }
  | { ok: true; data: RollResult; visibility: "all" | "gm"; heroPointsLeft: number };

/** Has this roll message already been rerolled with a Hero Point? */
function alreadyRerolled(campaignId: string, messageId: string): boolean {
  const row = db
    .prepare(
      "SELECT 1 FROM messages WHERE campaign_id = ? AND type = 'roll' AND json_extract(data, '$.rerollOf') = ? LIMIT 1"
    )
    .get(campaignId, messageId);
  return Boolean(row);
}

/**
 * PF2e Hero Point reroll: spend 1 Hero Point to reroll a check and use the
 * second result (a fortune effect, so a reroll cannot itself be rerolled).
 * Only the roller or the GM may spend it, the roll must be a d20 check made
 * from a character sheet, and each roll can be rerolled once. The Hero Point
 * is spent server-side and the character syncs like any other sheet edit.
 */
export function heroPointReroll(
  app: FastifyInstance,
  campaignId: string,
  userId: string,
  messageId: string
): HeroRerollPlan {
  const role = getCampaignRole(campaignId, userId);
  if (!role) return { ok: false, error: "You're not a member of that campaign." };
  if (typeof messageId !== "string" || !messageId) {
    return { ok: false, error: "That roll could not be found." };
  }
  const row = db
    .prepare("SELECT * FROM messages WHERE id = ? AND campaign_id = ? AND type = 'roll'")
    .get(messageId, campaignId) as MessageRow | undefined;
  if (!row) return { ok: false, error: "That roll could not be found." };
  if (role !== "gm" && row.user_id !== userId) {
    return { ok: false, error: "Only the player who rolled (or the GM) can reroll it." };
  }
  const original = parseJson<RollResult | null>(row.data, null);
  if (!original || typeof original.formula !== "string" || original.d20 === null) {
    return { ok: false, error: "Only d20 checks can be rerolled with a Hero Point." };
  }
  if (original.rerollOf) {
    return { ok: false, error: "A Hero Point reroll cannot be rerolled again." };
  }
  if (!original.characterId) {
    return { ok: false, error: "Only rolls made from a character sheet can use a Hero Point." };
  }
  if (alreadyRerolled(campaignId, messageId)) {
    return { ok: false, error: "That roll was already rerolled." };
  }
  const character = getCharacter(original.characterId);
  if (!character || character.campaign_id !== campaignId) {
    return { ok: false, error: "That character is not part of this campaign." };
  }
  if (role !== "gm" && !canEditCharacter(character, userId)) {
    return { ok: false, error: "You can't spend that character's Hero Points." };
  }

  const draft = normalizeCharacterDraft(parseJson(character.data, {}), character.name);
  const heroPoints = clampHeroPoints(draft.play.heroPoints, 0);
  if (heroPoints < 1) return { ok: false, error: `${character.name} has no Hero Points left.` };

  const baseLabel = (original.label || original.formula).replace(HERO_REROLL_SUFFIX, "");
  const reroll = rollFormula(original.formula, {
    dc: original.dc,
    label: `${baseLabel}${HERO_REROLL_SUFFIX}`.slice(0, 120),
  });
  if (original.upgradeSuccess && reroll.degree === "success") {
    reroll.degree = upgradeDegreeOfSuccess(reroll.degree);
    reroll.degreeUpgraded = true;
  }

  const nextDraft = {
    ...draft,
    play: { ...draft.play, heroPoints: heroPoints - 1 },
  };
  const summary = characterSummary(nextDraft, contextForCharacter(character, nextDraft));
  db.prepare(
    "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
  ).run(JSON.stringify(nextDraft), JSON.stringify(summary), now(), character.id);
  const updated = getCharacter(character.id);
  if (updated) syncCharacterDraft(app, updated, nextDraft, summary);

  const data: RollResult = {
    ...reroll,
    characterId: original.characterId,
    requestId: original.requestId ?? null,
    ...(original.targets?.length ? { targets: original.targets } : {}),
    ...(original.rollKind ? { rollKind: original.rollKind } : {}),
    ...(original.damage ? { damage: original.damage } : {}),
    ...(original.blind ? { blind: true } : {}),
    ...(original.followUp ? { followUp: original.followUp } : {}),
    ...(original.upgradeSuccess ? { upgradeSuccess: true } : {}),
    rerollOf: messageId,
  };
  return {
    ok: true,
    data,
    visibility: row.visibility === "gm" ? "gm" : "all",
    heroPointsLeft: heroPoints - 1,
  };
}

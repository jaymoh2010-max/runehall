import type { FastifyInstance } from "fastify";
import { getCharacter } from "./access";
import { contextForCharacter } from "./campaignContext";
import { monsters } from "./compendium";
import { db, transaction, type CharacterRow, type TokenRow } from "./db";
import { syncCharacterDraft } from "./routes/characters";
import { writeCompanionHpFromToken, type CompanionSheetUpdate } from "./companionSync";
import { emitTokenUpdatedFromApp } from "./tokenBroadcasts";
import { offerUndo, type CharacterUndoSnapshot, type TokenEffectUndoSnapshot } from "./undo";
import { applyConditionChanges } from "../shared/conditions";
import { applyHpEditToDraft, applyHpEditToState } from "../shared/damage";
import { applyDamageDefensesToParts } from "../shared/damageDefenses";
import { characterSummary, computeCharacter, normalizeCharacterDraft } from "../shared/rules";
import {
  conditionBaseName,
  conditionLabel,
  normalizeTokenConditions,
  parseConditionEntry,
} from "../shared/tokens";
import { normalizeTokenTurnEffects, suppressTokenRegeneration } from "../shared/tokenTurnEffects";
import type {
  CharacterDraft,
  CharacterSummary,
  RollApplyAck,
  RollApplyEffect,
  RollApplyPreview,
} from "../shared/types";
import { now, parseJson, safeString } from "./util";

interface PlannedCharacterEffect {
  kind: "character";
  character: CharacterRow;
  tokenId: string;
  nextDraft: CharacterDraft;
  summary: CharacterSummary;
  preview: RollApplyPreview;
  changed: boolean;
}

interface PlannedTokenEffect {
  kind: "token";
  token: TokenRow;
  nextHp: number | null;
  nextConditions: string;
  preview: RollApplyPreview;
  changed: boolean;
}

type PlannedEffect = PlannedCharacterEffect | PlannedTokenEffect;

function clampNumber(value: unknown, min: number, max: number): number {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

export function sanitizeRollApplyEffect(
  raw: RollApplyEffect
): { ok: true; effect: RollApplyEffect } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Choose an effect to apply." };
  if (raw.kind === "damage") {
    const amount = clampNumber(raw.amount, 0, 1_000_000);
    if (amount <= 0) return { ok: false, error: "Enter a damage amount greater than zero." };
    return {
      ok: true,
      effect: {
        kind: "damage",
        amount,
        damageType: safeString(raw.damageType, "", 40).toLowerCase() || undefined,
        critical: raw.critical === true,
        nonlethal: raw.nonlethal === true,
        area: raw.area === true,
        material:
          typeof raw.material === "string"
            ? safeString(raw.material, "", 40).trim().toLowerCase() || null
            : null,
        magical: typeof raw.magical === "boolean" ? raw.magical : undefined,
        precision: raw.precision === true,
        splash: raw.splash === true,
      },
    };
  }
  if (raw.kind === "heal") {
    const amount = clampNumber(raw.amount, 0, 1_000_000);
    if (amount <= 0) return { ok: false, error: "Enter a healing amount greater than zero." };
    return { ok: true, effect: { kind: "heal", amount } };
  }
  if (raw.kind === "condition") {
    const parsed = parseConditionEntry({
      name: safeString(raw.name, "", 80),
      value: raw.value === null || raw.value === undefined ? null : clampNumber(raw.value, 0, 999),
      duration:
        raw.duration === null || raw.duration === undefined
          ? null
          : clampNumber(raw.duration, 0, 999_999),
    });
    if (!parsed) return { ok: false, error: "Enter a condition name." };
    return {
      ok: true,
      effect: {
        kind: "condition",
        name: parsed.name,
        value: parsed.value ?? null,
        duration: parsed.duration ?? null,
      },
    };
  }
  return { ok: false, error: "Choose an effect to apply." };
}

function planCharacterEffect(
  character: CharacterRow,
  tokenId: string,
  tokenName: string,
  effect: RollApplyEffect
): { ok: true; plan: PlannedCharacterEffect } | { ok: false; error: string } {
  const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
  const context = contextForCharacter(character, draft);
  const beforeDerived = computeCharacter(draft, context);
  const beforeSummary = characterSummary(draft, context);
  let nextDraft: CharacterDraft = draft;
  let notes: string[] = [];
  let amount = 0;

  if (effect.kind === "damage") {
    const result = applyHpEditToDraft(draft, beforeDerived.maxHp, {
      type: "damage",
      amount: effect.amount,
      critical: effect.critical,
      nonlethal: effect.nonlethal,
      damageTypes: effect.damageType ? [effect.damageType] : undefined,
    });
    nextDraft = result.draft;
    notes = result.notes;
    amount = result.hpDamage + result.tempHpAbsorbed;
  } else if (effect.kind === "heal") {
    const result = applyHpEditToDraft(draft, beforeDerived.maxHp, {
      type: "heal",
      amount: effect.amount,
    });
    nextDraft = result.draft;
    notes = result.notes;
    amount = result.healed;
  } else {
    const parsed = parseConditionEntry({
      name: effect.name,
      value: effect.value,
      duration: effect.duration,
    });
    if (!parsed) return { ok: false, error: "Enter a condition name." };
    const existed = draft.play.conditions.some(
      (condition) => conditionBaseName(condition.name) === conditionBaseName(parsed.name)
    );
    const nextConditions = [
      ...draft.play.conditions.filter(
        (condition) => conditionBaseName(condition.name) !== conditionBaseName(parsed.name)
      ),
      parsed,
    ];
    nextDraft = applyConditionChanges(draft, nextConditions, { maxHp: beforeDerived.maxHp });
    notes = [`${existed ? "Updated" : "Added"} condition ${conditionLabel(parsed)}.`];
  }

  const summary = characterSummary(nextDraft, context);
  const preview: RollApplyPreview = {
    tokenId,
    name: tokenName || character.name,
    hpBefore: beforeSummary.currentHp,
    hpAfter: summary.currentHp,
    tempHpBefore: Math.max(0, Math.round(draft.play.tempHp)),
    tempHpAfter: Math.max(0, Math.round(nextDraft.play.tempHp)),
    conditionsBefore: draft.play.conditions.map(conditionLabel),
    conditionsAfter: nextDraft.play.conditions.map(conditionLabel),
    notes,
    amount,
  };
  return {
    ok: true,
    plan: {
      kind: "character",
      character,
      tokenId,
      nextDraft,
      summary,
      preview,
      changed: JSON.stringify(nextDraft) !== JSON.stringify(draft),
    },
  };
}

export function planTokenRollEffect(
  token: TokenRow,
  effect: RollApplyEffect
): { ok: true; plan: PlannedTokenEffect } | { ok: false; error: string } {
  const maxHp = token.hp_max;
  const conditions = normalizeTokenConditions(parseJson(token.conditions, []));
  const beforeHp = token.hp_current ?? maxHp;
  let nextHp = token.hp_current;
  let nextConditionsList = conditions;
  let notes: string[] = [];
  let amount = 0;

  if (effect.kind === "damage") {
    if (maxHp === null) return { ok: false, error: `${token.name} has no maximum HP.` };
    const monster = token.monster_id
      ? (monsters.find((entry) => entry.id === token.monster_id) ?? null)
      : null;
    const defenses = applyDamageDefensesToParts(
      {
        amount: 0,
        nonlethal: effect.nonlethal,
        area: effect.area === true,
        critical: effect.critical,
        traits: monster?.traits,
        immunities: monster?.immunities,
        weaknesses: monster?.weaknesses,
        resistances: monster?.resistances,
      },
      [
        {
          amount: effect.amount,
          damageType: effect.damageType ?? "",
          material: effect.material ?? null,
          magical: effect.magical,
          precision: effect.precision,
          splash: effect.splash,
        },
      ]
    );
    notes = [...defenses.notes];
    amount = defenses.amount;
    const turnEffects = normalizeTokenTurnEffects(parseJson(token.turn_effects, {}));
    const suppression = suppressTokenRegeneration(
      turnEffects,
      conditions,
      effect.damageType ? [effect.damageType] : []
    );
    if (suppression.applied) {
      notes.push(`Regeneration suppressed by ${suppression.types.join(", ")}.`);
    }
    const state = applyHpEditToState(
      {
        hp: beforeHp ?? maxHp,
        conditions: suppression.conditions,
        regeneration: turnEffects.regeneration,
        regenerationActive: turnEffects.regenerationActive,
        regenerationDeactivatedBy: turnEffects.regenerationDeactivatedBy,
      },
      maxHp,
      {
        type: "damage",
        amount: amount,
        critical: effect.critical,
        nonlethal: effect.nonlethal,
      }
    );
    nextHp = state.draft.play.hp ?? 0;
    nextConditionsList = normalizeTokenConditions(state.draft.play.conditions);
    notes.push(...state.notes);
  } else if (effect.kind === "heal") {
    if (maxHp === null) return { ok: false, error: `${token.name} has no maximum HP.` };
    const state = applyHpEditToState({ hp: beforeHp ?? maxHp, conditions }, maxHp, {
      type: "heal",
      amount: effect.amount,
    });
    nextHp = state.draft.play.hp ?? 0;
    nextConditionsList = normalizeTokenConditions(state.draft.play.conditions);
    notes = state.notes;
    amount = state.healed;
  } else {
    const parsed = parseConditionEntry({
      name: effect.name,
      value: effect.value,
      duration: effect.duration,
    });
    if (!parsed) return { ok: false, error: "Enter a condition name." };
    const existed = conditions.some(
      (condition) => conditionBaseName(condition.name) === conditionBaseName(parsed.name)
    );
    nextConditionsList = [
      ...conditions.filter(
        (condition) => conditionBaseName(condition.name) !== conditionBaseName(parsed.name)
      ),
      parsed,
    ];
    notes = [`${existed ? "Updated" : "Added"} condition ${conditionLabel(parsed)}.`];
  }

  const nextConditions = JSON.stringify(nextConditionsList);
  const preview: RollApplyPreview = {
    tokenId: token.id,
    name: token.name,
    hpBefore: beforeHp,
    hpAfter: nextHp,
    tempHpBefore: 0,
    tempHpAfter: 0,
    conditionsBefore: conditions.map(conditionLabel),
    conditionsAfter: nextConditionsList.map(conditionLabel),
    notes,
    amount,
  };
  return {
    ok: true,
    plan: {
      kind: "token",
      token,
      nextHp,
      nextConditions,
      preview,
      changed: nextHp !== token.hp_current || nextConditions !== JSON.stringify(conditions),
    },
  };
}

export function describeRollApplyEffect(effect: RollApplyEffect): string {
  if (effect.kind === "damage") {
    return `${effect.amount} ${effect.damageType || "untyped"} damage${effect.critical ? " (critical)" : ""}`;
  }
  if (effect.kind === "heal") return `${effect.amount} healing`;
  return `${effect.name} condition${effect.value ? ` ${effect.value}` : ""}`;
}

function applyRollEffect(input: {
  app: FastifyInstance;
  campaignId: string;
  messageId: string;
  tokenIds: string[];
  effect: RollApplyEffect;
  preview: boolean;
}): RollApplyAck {
  const { app, campaignId, messageId, preview } = input;
  const message = db
    .prepare("SELECT id FROM messages WHERE id = ? AND campaign_id = ? AND type = 'roll'")
    .get(safeString(messageId, "", 120), campaignId) as { id: string } | undefined;
  if (!message) return { ok: false, error: "That roll card is no longer available." };
  const tokenIds = [...new Set(input.tokenIds.filter((id): id is string => typeof id === "string"))]
    .map((id) => safeString(id, "", 120))
    .filter(Boolean)
    .slice(0, 20);
  if (!tokenIds.length) return { ok: false, error: "Choose at least one target token." };
  const sanitized = sanitizeRollApplyEffect(input.effect);
  if (!sanitized.ok) return sanitized;
  const effect = sanitized.effect;

  const placeholders = tokenIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE s.campaign_id = ? AND t.id IN (${placeholders})`
    )
    .all(campaignId, ...tokenIds) as TokenRow[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = tokenIds.map((id) => byId.get(id)).filter((row): row is TokenRow => Boolean(row));
  if (ordered.length !== tokenIds.length) {
    return { ok: false, error: "A target token is no longer available on this table." };
  }

  const plans: PlannedEffect[] = [];
  const seenCharacters = new Set<string>();
  for (const token of ordered) {
    if (token.character_id) {
      if (seenCharacters.has(token.character_id)) {
        return { ok: false, error: "Choose only one token per linked character at a time." };
      }
      seenCharacters.add(token.character_id);
      const character = getCharacter(token.character_id);
      if (!character || character.campaign_id !== campaignId) {
        return { ok: false, error: `${token.name}'s character is not part of this campaign.` };
      }
      const planned = planCharacterEffect(character, token.id, token.name, effect);
      if (!planned.ok) return planned;
      plans.push(planned.plan);
    } else {
      const planned = planTokenRollEffect(token, effect);
      if (!planned.ok) return planned;
      plans.push(planned.plan);
    }
  }

  const previews = plans.map((plan) => plan.preview);
  if (preview) return { ok: true, preview: previews };

  const ts = now();
  const characterSnapshots: CharacterUndoSnapshot[] = [];
  const tokenSnapshots: TokenEffectUndoSnapshot[] = [];
  const companionSyncs: CompanionSheetUpdate[] = [];
  // Companion tokens mirror a roster entry on their owner's sheet; write their
  // new HP back so the next sheet save does not restore the old value.
  const mirrorCompanionPlans = () => {
    for (const plan of plans) {
      if (plan.kind !== "token" || !plan.changed || !plan.token.companion_id) continue;
      const updated = db.prepare("SELECT * FROM tokens WHERE id = ?").get(plan.token.id) as
        TokenRow | undefined;
      if (!updated) continue;
      const mirrored = writeCompanionHpFromToken(campaignId, updated, { updateSiblings: false });
      if (!mirrored) continue;
      const existing = companionSyncs.findIndex(
        (entry) => entry.character.id === mirrored.character.id
      );
      // Keep the first pre-effect row so undo restores the original roster.
      if (existing >= 0) {
        companionSyncs[existing] = { ...mirrored, before: companionSyncs[existing]!.before };
      } else companionSyncs.push(mirrored);
    }
  };
  const changedAny = transaction(() => {
    let changed = false;
    // Token effects land first so companion HP can be written back to the
    // owner's roster before any owner sheet in this same effect is saved.
    const ordered = [
      ...plans.filter((plan) => plan.kind === "token"),
      ...plans.filter((plan) => plan.kind === "character"),
    ];
    let mirroredCompanions = false;
    for (const plan of ordered) {
      if (plan.kind === "character" && !mirroredCompanions) {
        mirroredCompanions = true;
        mirrorCompanionPlans();
      }
      if (!plan.changed) continue;
      changed = true;
      if (plan.kind === "character") {
        // The plan was built from the pre-effect sheet. Keep the roster that
        // the companion write-back just saved instead of its stale copy.
        const fresh = companionSyncs.find((entry) => entry.character.id === plan.character.id);
        const nextDraft = fresh
          ? { ...plan.nextDraft, companions: fresh.draft.companions }
          : plan.nextDraft;
        db.prepare(
          "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
        ).run(JSON.stringify(nextDraft), JSON.stringify(plan.summary), ts, plan.character.id);
        const updated = getCharacter(plan.character.id);
        characterSnapshots.push({
          id: plan.character.id,
          name: plan.character.name,
          data: plan.character.data,
          summary: plan.character.summary,
          afterRevision: Number(updated?.revision ?? Number(plan.character.revision) + 1),
        });
        if (updated) syncCharacterDraft(app, updated, nextDraft, plan.summary);
        if (fresh) companionSyncs.splice(companionSyncs.indexOf(fresh), 1);
      } else {
        db.prepare(
          "UPDATE tokens SET hp_current = ?, conditions = ?, updated_at = ? WHERE id = ?"
        ).run(plan.nextHp, plan.nextConditions, ts, plan.token.id);
        const updated = db.prepare("SELECT * FROM tokens WHERE id = ?").get(plan.token.id) as
          TokenRow | undefined;
        if (updated) {
          emitTokenUpdatedFromApp(app, campaignId, plan.token, updated);
          tokenSnapshots.push({
            before: plan.token,
            after: {
              hp_current: updated.hp_current,
              conditions: updated.conditions,
              turn_effects: updated.turn_effects,
              updated_at: updated.updated_at,
            },
          });
        }
      }
    }
    if (!mirroredCompanions) mirrorCompanionPlans();
    // Owners touched only through their companion still need an undo snapshot
    // so undoing the effect restores the roster HP as well as the token.
    for (const mirrored of companionSyncs) {
      characterSnapshots.push({
        id: mirrored.character.id,
        name: mirrored.character.name,
        data: mirrored.before.data,
        summary: mirrored.before.summary,
        afterRevision: Number(mirrored.character.revision),
      });
    }
    return changed;
  });

  for (const mirrored of companionSyncs) {
    try {
      syncCharacterDraft(app, mirrored.character, mirrored.draft, mirrored.summary);
    } catch {
      // The table effect already landed; a broadcast failure must not hide it.
    }
  }

  if (!changedAny) {
    return { ok: true, preview: previews };
  }
  const targetNames = previews.map((entry) => entry.name);
  const label = `${describeRollApplyEffect(effect)} to ${targetNames.slice(0, 3).join(", ")}${
    targetNames.length > 3 ? ` +${targetNames.length - 3}` : ""
  }`.slice(0, 80);
  offerUndo(app, campaignId, {
    kind: "table-effect",
    label,
    characters: characterSnapshots,
    tokens: tokenSnapshots,
  });
  return { ok: true, preview: previews, undoLabel: label };
}

export function applyRollCardEffect(
  app: FastifyInstance,
  campaignId: string,
  messageId: string,
  tokenIds: string[],
  effect: RollApplyEffect,
  preview = false
): RollApplyAck {
  try {
    return applyRollEffect({ app, campaignId, messageId, tokenIds, effect, preview });
  } catch {
    return { ok: false, error: "Could not apply that roll effect." };
  }
}

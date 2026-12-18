import type { FastifyInstance } from "fastify";
import {
  characterSummary,
  computeCharacter,
  emptyCharacterDraft,
  normalizeCharacterDraft,
} from "../../shared/rules";
import type { CharacterDraft, CharacterSummary } from "../../shared/types";
import {
  canAdvanceCharacter,
  canEditCharacter,
  canViewCharacter,
  getCampaign,
  getCampaignRole,
  getCharacter,
  getMembership,
  getUser,
  pendingJoinRequest,
} from "../access";
import {
  characterContentConflictNotice,
  characterContentViolationMessage,
  characterContentViolations,
  itemAllowedByContent,
  normalizeCampaignRuleset,
  normalizeCampaignSourcePacks,
  rulesetContentMode,
  rulesetIncludesLegacy,
} from "../../shared/content";
import { equipment } from "../compendium";
import { contextForCampaign, contextForCharacter } from "../campaignContext";
import { importPathbuilder, exportPathbuilder } from "../pathbuilder";
import { extractPathbuilderBuild } from "../pathbuilderInput";
import { exportFoundryActor } from "../foundryExport";
import { db, transaction, type CampaignRow, type CharacterRow, type TokenRow } from "../db";
import { serializeCharacter, serializeToken, touchCampaign } from "../serialize";
import { broadcastCampaignSummary } from "../campaignEvents";
import { sendGmChatNotice } from "../chatNotices";
import { tokenEventsFor } from "../tokenEvents";
import { emitTokenUpdatedFromApp } from "../tokenBroadcasts";
import { broadcastCampaignInitiative, deleteCampaignTokens, type TypedServer } from "../socket";
import { userRoom } from "../rooms";
import { canUseUploadReference } from "../uploadAccess";
import { characterUndoSnapshot, offerUndo } from "../undo";
import { companionTokenStats } from "../companionSync";
import {
  addCurrency,
  addItemToDraft,
  MAX_ITEM_QUANTITY,
  remainingStackSpace,
  currencyToCp,
  formatCopper,
  itemGrantNotice,
  purseChangeNotice,
  removeItemQuantity,
  spendCurrency,
  splitCurrencyEvenly,
} from "../../shared/inventory";
import { conditionNumericValue, conditionsFromSheet } from "../../shared/tokens";
import { characterTokenTurnEffects } from "../../shared/characterTurnEffects";
import { applyHeroicRecovery, recoveryDcForDraft } from "../../shared/damage";
import { applyRefocus, REFOCUS_MINUTES } from "../../shared/refocus";
import { normalizeThrallTokenData } from "../../shared/thralls";
import { campaignHasActiveEncounter } from "../campaignState";
import { rollFormula, signed } from "../../shared/dice";
import {
  RECOVERY_ACTIVITIES,
  applyRecoveryToDraft,
  clearRecoveryImmunities,
  hasRecoveryFeat,
  isImmuneToBattleMedicine,
  medicineRank,
  recoveryActivityLabel,
  recoveryDcsForRank,
  recoveryHealingFormula,
  type RecoveryActivity,
} from "../../shared/recovery";
import { logAudit } from "../audit";
import { newId, now, parseJson, safeInt, safeString, sanitizeUserText } from "../util";

function sameOverrideMap(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && left[key] === right[key]
    )
  );
}

function parseDraft(raw: unknown, fallbackName = "New Hero"): CharacterDraft {
  const draft = normalizeCharacterDraft(raw, fallbackName);
  if (draft.name === "New Hero" && raw && typeof raw === "object") {
    const name = safeString((raw as Record<string, unknown>).name, "", 120);
    if (name) draft.name = name;
  }
  return draft;
}

function summarize(draft: CharacterDraft, campaignId: string | null = null): CharacterSummary {
  return characterSummary(draft, contextForCampaign(campaignId, draft));
}

function storedCompanionIds(raw: string): string[] {
  const parsed = parseJson<{ companions?: unknown }>(raw, {});
  if (!Array.isArray(parsed.companions)) return [];
  return parsed.companions
    .map((entry) =>
      entry &&
      typeof entry === "object" &&
      typeof (entry as Record<string, unknown>).id === "string"
        ? ((entry as Record<string, unknown>).id as string).trim()
        : ""
    )
    .filter(Boolean);
}

function companionIdConflicts(
  campaignId: string,
  companionIds: string[],
  excludeCharacterId = ""
): string[] {
  if (!companionIds.length) return [];
  const wanted = new Set(companionIds);
  const rows = db
    .prepare("SELECT id, data FROM characters WHERE campaign_id = ? AND id != ?")
    .all(campaignId, excludeCharacterId) as { id: string; data: string }[];
  const conflicts = new Set<string>();
  for (const other of rows) {
    for (const id of storedCompanionIds(other.data)) {
      if (wanted.has(id)) conflicts.add(id);
    }
  }
  return [...conflicts];
}

function characterExportFilename(name: string, suffix: string): string {
  const base =
    name
      .replace(/[^a-z0-9-_ ]/gi, "")
      .trim()
      .replace(/\s+/g, "-") || "character";
  return `${base}${suffix}`;
}

function unlinkedInitiative(
  campaignId: string,
  tokens: TokenRow[],
  movedCharacterId?: string
): string | null {
  const state = db
    .prepare("SELECT initiative FROM campaign_state WHERE campaign_id = ?")
    .get(campaignId) as { initiative: string } | undefined;
  const entries = parseJson<Array<Record<string, unknown>>>(state?.initiative ?? "[]", []);
  if (!Array.isArray(entries)) return null;
  const tokenIds = new Set(tokens.map((token) => token.id));
  let changed = false;
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const pending = entry.pendingStart as { characterId?: string } | null | undefined;
    if (movedCharacterId && pending?.characterId === movedCharacterId) {
      delete entry.pendingStart;
      changed = true;
    }
    if (
      typeof entry.tokenId === "string" &&
      tokenIds.has(entry.tokenId) &&
      entry.ownerId !== null
    ) {
      entry.ownerId = null;
      changed = true;
    }
  }
  return changed ? JSON.stringify(entries) : null;
}

export function syncCharacterDraft(
  app: FastifyInstance,
  row: CharacterRow,
  draft: CharacterDraft,
  summary: CharacterSummary
): void {
  if (!row.campaign_id) return;
  // Keep any linked table tokens in step with the sheet.
  const linkedTokens = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE t.character_id = ? AND s.campaign_id = ?`
    )
    .all(row.id, row.campaign_id) as TokenRow[];
  for (const token of linkedTokens) {
    db.prepare(
      "UPDATE tokens SET name = ?, hp_max = ?, hp_current = ?, ac = ?, conditions = ?, turn_effects = ?, updated_at = ? WHERE id = ?"
    ).run(
      draft.name,
      summary.hp,
      draft.play.hp === null ? summary.hp : Math.max(0, Math.min(summary.hp, draft.play.hp)),
      summary.ac,
      JSON.stringify(conditionsFromSheet(draft.play.conditions)),
      JSON.stringify(characterTokenTurnEffects(draft.play)),
      now(),
      token.id
    );
    const updatedToken = db.prepare("SELECT * FROM tokens WHERE id = ?").get(token.id) as TokenRow;
    tokenEventsFor(app, row.campaign_id).updated(
      serializeToken(updatedToken),
      Boolean(token.hidden)
    );
  }
  const companionIds = draft.companions.map((companion) => companion.id).filter(Boolean);
  if (companionIds.length) {
    const companionTokens = db
      .prepare(
        `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
         WHERE s.campaign_id = ? AND t.owner_id = ? AND t.companion_id IN (${companionIds.map(() => "?").join(", ")})`
      )
      .all(row.campaign_id, row.user_id, ...companionIds) as TokenRow[];
    for (const token of companionTokens) {
      const companion = draft.companions.find((entry) => entry.id === token.companion_id);
      if (!companion) continue;
      const nextName = companion.name || token.name;
      const stats = companionTokenStats(companion);
      // Skip tokens already in step: rewriting them would bump updated_at and
      // invalidate undo guards for table effects that just touched them.
      if (
        token.name === nextName &&
        token.hp_max === stats.hpMax &&
        token.hp_current === stats.hpCurrent &&
        token.ac === stats.ac &&
        (token.monster_id ?? null) === (companion.monsterId ?? null)
      ) {
        continue;
      }
      db.prepare(
        "UPDATE tokens SET name = ?, hp_max = ?, hp_current = ?, ac = ?, monster_id = ?, updated_at = ? WHERE id = ?"
      ).run(nextName, stats.hpMax, stats.hpCurrent, stats.ac, companion.monsterId, now(), token.id);
      const updatedToken = db
        .prepare("SELECT * FROM tokens WHERE id = ?")
        .get(token.id) as TokenRow;
      tokenEventsFor(app, row.campaign_id).updated(
        serializeToken(updatedToken),
        Boolean(token.hidden)
      );
    }
  }
  const revisionRow = db.prepare("SELECT revision FROM characters WHERE id = ?").get(row.id) as
    { revision: number } | undefined;
  app.broadcastCampaign(row.campaign_id, "character:updated", {
    characterId: row.id,
    summary,
    name: draft.name,
    data: draft,
    revision: Number(revisionRow?.revision ?? 0),
  });
}

export async function registerCharacterRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/characters", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const query = request.query as { campaignId?: string };
    if (query.campaignId) {
      const role = getCampaignRole(query.campaignId, request.user.id);
      if (!role) return reply.code(403).send({ error: "You are not a member of that campaign." });
      const rows = db
        .prepare(
          `SELECT c.*, u.display_name AS owner_name FROM characters c
           JOIN users u ON u.id = c.user_id
           WHERE c.campaign_id = ? ORDER BY c.name COLLATE NOCASE`
        )
        .all(query.campaignId) as (import("../db").CharacterRow & { owner_name: string })[];
      return reply.send({
        characters: rows.map((row) =>
          serializeCharacter(row, row.owner_name, {
            canEdit: canEditCharacter(row, request.user!.id),
            canView: true,
            canAdvance: canAdvanceCharacter(row, request.user!.id),
          })
        ),
      });
    }
    const rows = db
      .prepare(
        `SELECT c.*, u.display_name AS owner_name FROM characters c
         JOIN users u ON u.id = c.user_id
         WHERE c.user_id = ? ORDER BY c.updated_at DESC`
      )
      .all(request.user.id) as (import("../db").CharacterRow & { owner_name: string })[];
    return reply.send({
      characters: rows.map((row) =>
        serializeCharacter(row, row.owner_name, {
          canEdit: row.user_id === request.user!.id,
          canView: true,
          canAdvance: canAdvanceCharacter(row, request.user!.id),
        })
      ),
    });
  });

  app.post("/api/characters", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    const campaignId = typeof body.campaignId === "string" ? body.campaignId : null;
    if (campaignId && !getMembership(campaignId, request.user.id)) {
      return reply.code(403).send({ error: "You are not a member of that campaign." });
    }
    const name = safeString(body.name, "New Hero", 120);
    const draft = emptyCharacterDraft(name);
    if (campaignId) {
      const campaign = getCampaign(campaignId);
      if (campaign) {
        const ruleset = normalizeCampaignRuleset(campaign.ruleset);
        draft.contentMode = rulesetContentMode(ruleset);
        draft.includeLegacy = rulesetIncludesLegacy(ruleset);
      }
    }
    const id = newId("char");
    const ts = now();
    db.prepare(
      "INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)"
    ).run(id, request.user.id, campaignId, name, JSON.stringify(draft), ts, ts);
    const row = getCharacter(id);
    if (!row) return reply.code(500).send({ error: "Could not create character." });
    const created = serializeCharacter(row, request.user.displayName, {
      canEdit: true,
      canView: true,
      canAdvance: canAdvanceCharacter(row, request.user.id),
    });
    if (campaignId) {
      app.broadcastCampaign(campaignId, "character:created", {
        character: { ...created, permissions: undefined },
      });
    }
    return reply.code(201).send({ character: created });
  });

  app.post("/api/characters/import/pathbuilder", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    let parsed: unknown = body.json;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return reply.code(400).send({ error: "That file is not valid JSON." });
      }
    }
    // The extractor handles nested encodings, including a double-encoded
    // paste that still arrives as a string after the first parse.
    const build = extractPathbuilderBuild(parsed);
    if (!build) {
      return reply
        .code(400)
        .send({ error: "That JSON does not look like a Pathbuilder character export." });
    }

    const requestedCampaignId = typeof body.campaignId === "string" ? body.campaignId : null;
    const rawCode = safeString(body.campaignCode, "", 200).trim().toUpperCase();
    const campaignCode = rawCode.includes("/JOIN/")
      ? rawCode.split("/JOIN/").pop()!.split(/[/?#]/)[0]
      : rawCode;

    let campaign: CampaignRow | null = null;
    let attachCampaignId: string | null = null;
    if (requestedCampaignId) {
      campaign = getCampaign(requestedCampaignId);
      if (!campaign) return reply.code(404).send({ error: "Campaign not found." });
      if (!getMembership(campaign.id, request.user.id)) {
        return reply.code(403).send({ error: "You are not a member of that campaign." });
      }
      attachCampaignId = campaign.id;
    } else if (campaignCode) {
      campaign =
        (db.prepare("SELECT * FROM campaigns WHERE UPPER(invite_code) = ?").get(campaignCode) as
          CampaignRow | undefined) ?? null;
      if (!campaign) {
        return reply.code(404).send({ error: "No campaign has that invite code." });
      }
      // Existing members skip the queue; new players import into a pending request.
      if (getMembership(campaign.id, request.user.id)) attachCampaignId = campaign.id;
    }

    let contentMode: "core" | "expanded" = "expanded";
    let includeLegacy = false;
    if (campaign) {
      const ruleset = normalizeCampaignRuleset(campaign.ruleset);
      contentMode = rulesetContentMode(ruleset);
      includeLegacy = rulesetIncludesLegacy(ruleset);
    }
    let result;
    try {
      result = importPathbuilder(build, { contentMode, includeLegacy });
    } catch {
      return reply.code(400).send({ error: "Runehall could not read that Pathbuilder export." });
    }
    const draft = normalizeCharacterDraft(result.draft, result.draft.name);
    if (campaign) {
      const violations = characterContentViolations(
        draft,
        contextForCampaign(campaign.id, draft),
        contentMode,
        includeLegacy
      );
      if (violations.length) {
        return reply.code(400).send({
          error: characterContentViolationMessage(
            violations,
            normalizeCampaignRuleset(campaign.ruleset)
          ),
        });
      }
    }
    const summary = summarize(draft, attachCampaignId);
    const report = {
      matched: result.report.matched,
      unmatched: result.report.unmatched.slice(0, 200),
      warnings: result.report.warnings.slice(0, 100),
    };
    const id = newId("char");
    const ts = now();
    db.prepare(
      "INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      id,
      request.user.id,
      attachCampaignId,
      draft.name,
      JSON.stringify(draft),
      JSON.stringify(summary),
      ts,
      ts
    );
    const row = getCharacter(id);
    if (!row) return reply.code(500).send({ error: "Could not create character." });
    const created = serializeCharacter(row, request.user.displayName, {
      canEdit: true,
      canView: true,
      canAdvance: canAdvanceCharacter(row, request.user.id),
    });

    let joinRequest = null;
    if (campaign && !attachCampaignId) {
      const existing = pendingJoinRequest(campaign.id, request.user.id);
      joinRequest = {
        id: existing?.id ?? newId("join"),
        characterId: id,
        characterName: draft.name,
        createdAt: ts,
        report,
      };
      if (existing) {
        db.prepare(
          "UPDATE campaign_join_requests SET character_id = ?, report = ?, created_at = ? WHERE id = ?"
        ).run(id, JSON.stringify(report), ts, existing.id);
      } else {
        db.prepare(
          `INSERT INTO campaign_join_requests
             (id, campaign_id, user_id, character_id, status, source, report, created_at)
           VALUES (?, ?, ?, ?, 'pending', 'pathbuilder', ?, ?)`
        ).run(joinRequest.id, campaign.id, request.user.id, id, JSON.stringify(report), ts);
      }
      app.broadcastCampaign(
        campaign.id,
        "join-request:created",
        {
          requestId: joinRequest.id,
          characterName: draft.name,
          playerName: request.user.displayName,
        },
        "gm"
      );
    } else if (campaign) {
      app.broadcastCampaign(campaign.id, "character:created", {
        character: { ...created, permissions: undefined },
      });
    }
    return reply.code(201).send({ character: created, report, joinRequest });
  });

  app.get("/api/characters/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canViewCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't view that character." });
    }
    const owner = getUser(row.user_id);
    return reply.send({
      character: serializeCharacter(row, owner?.display_name ?? "", {
        canEdit: canEditCharacter(row, request.user.id),
        canView: true,
        canAdvance: canAdvanceCharacter(row, request.user.id),
      }),
    });
  });

  app.get("/api/characters/:id/export/:format", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, format } = request.params as { id: string; format: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canViewCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't export that character." });
    }
    if (!["runehall", "pathbuilder", "foundry"].includes(format)) {
      return reply.code(400).send({ error: "Unknown character export format." });
    }
    const draft = parseDraft(parseJson(row.data, {}), row.name);
    const context = contextForCharacter(row, draft);
    const exportedAt = new Date().toISOString();
    let payload: unknown;
    let suffix: string;
    if (format === "runehall") {
      payload = {
        format: "runehall-character",
        version: 1,
        exportedAt,
        data: draft,
      };
      suffix = ".runehall.json";
    } else if (format === "pathbuilder") {
      payload = exportPathbuilder(draft, context);
      suffix = ".pathbuilder.json";
    } else {
      payload = exportFoundryActor(draft, context, {
        characterId: row.id,
        exportedAt,
      });
      suffix = ".foundry.json";
    }
    return reply
      .header("Content-Type", "application/json; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename="${characterExportFilename(draft.name, suffix)}"`
      )
      .send(payload);
  });

  app.put("/api/characters/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't edit that character." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const expectedRevision =
      typeof body.expectedRevision === "number" && Number.isFinite(body.expectedRevision)
        ? Math.round(body.expectedRevision)
        : null;
    const force = body.force === true;
    if (!force && expectedRevision === null) {
      return reply.code(400).send({
        error: "Include expectedRevision with the save, or set force to overwrite deliberately.",
      });
    }
    if (!force && expectedRevision !== null && Number(row.revision) !== expectedRevision) {
      const owner = getUser(row.user_id);
      return reply.code(409).send({
        error: "This character changed somewhere else. Reload before saving.",
        character: serializeCharacter(row, owner?.display_name ?? "", {
          canEdit: true,
          canView: true,
          canAdvance: canAdvanceCharacter(row, request.user.id),
        }),
      });
    }
    const existingDraft = parseDraft(parseJson(row.data, {}), row.name);
    const draft = parseDraft(body.data, row.name);
    if (row.campaign_id) {
      const conflicts = companionIdConflicts(
        row.campaign_id,
        draft.companions.map((companion) => companion.id),
        row.id
      );
      if (conflicts.length) {
        return reply.code(409).send({
          error:
            "That companion ID is already used by another character in this campaign. Reload the sheet and try again.",
        });
      }
    }
    if (
      draft.portraitUrl !== existingDraft.portraitUrl &&
      !canUseUploadReference(db, request.user.id, row.campaign_id, draft.portraitUrl)
    ) {
      return reply.code(400).send({
        error: "That portrait belongs to another campaign. Upload it here first.",
      });
    }
    if (draft.level !== existingDraft.level && !canAdvanceCharacter(row, request.user.id)) {
      return reply
        .code(403)
        .send({ error: "Only the GM can change a campaign character's level." });
    }
    const beforeOverrides = existingDraft.featPrerequisiteOverrides ?? {};
    const afterOverrides = draft.featPrerequisiteOverrides ?? {};
    const overrideChanged = !sameOverrideMap(beforeOverrides, afterOverrides);
    if (overrideChanged && !canAdvanceCharacter(row, request.user.id)) {
      return reply.code(403).send({
        error: "Only the GM can override feat prerequisites for a campaign character.",
      });
    }
    let contentViolationCount = 0;
    let contentConflictNotice = "";
    if (row.campaign_id) {
      const campaign = getCampaign(row.campaign_id);
      if (campaign) {
        const ruleset = normalizeCampaignRuleset(campaign.ruleset);
        draft.contentMode = rulesetContentMode(ruleset);
        draft.includeLegacy = rulesetIncludesLegacy(ruleset);
        const violations = characterContentViolations(
          draft,
          contextForCampaign(campaign.id, draft),
          draft.contentMode,
          draft.includeLegacy
        );
        contentViolationCount = violations.length;
        if (violations.length) {
          contentConflictNotice = characterContentConflictNotice(draft.name, violations, ruleset);
        }
      }
    }
    const computedSummary = characterSummary(draft, contextForCharacter(row, draft));
    const summary =
      contentViolationCount > 0
        ? {
            ...computedSummary,
            validationErrors: (computedSummary.validationErrors ?? 0) + contentViolationCount,
          }
        : computedSummary;
    const updatedAt = now();
    const campaignId = row.campaign_id;
    const remainingCompanions = new Set(draft.companions.map((companion) => companion.id));
    const removedIds = existingDraft.companions
      .map((companion) => companion.id)
      .filter((companionId) => !remainingCompanions.has(companionId));
    const removedTokens: TokenRow[] = [];
    let initiativeChanged = false;
    const saved = transaction(() => {
      const update =
        !force && expectedRevision !== null
          ? db
              .prepare(
                "UPDATE characters SET name = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND revision = ?"
              )
              .run(
                draft.name,
                JSON.stringify(draft),
                JSON.stringify(summary),
                updatedAt,
                id,
                expectedRevision
              )
          : db
              .prepare(
                "UPDATE characters SET name = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
              )
              .run(draft.name, JSON.stringify(draft), JSON.stringify(summary), updatedAt, id);
      if (!Number(update.changes)) return false;
      if (campaignId && removedIds.length) {
        const tokens = db
          .prepare(
            `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
           WHERE s.campaign_id = ? AND t.owner_id = ? AND t.companion_id IN (${removedIds.map(() => "?").join(", ")})`
          )
          .all(campaignId, row.user_id, ...removedIds) as TokenRow[];
        const unlink = db.prepare(
          "UPDATE tokens SET companion_id = NULL, owner_id = NULL, updated_at = ? WHERE id = ?"
        );
        for (const token of tokens) unlink.run(updatedAt, token.id);
        removedTokens.push(...tokens);
        const initiative = tokens.length ? unlinkedInitiative(campaignId, tokens) : null;
        if (initiative !== null) {
          db.prepare(
            "UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?"
          ).run(initiative, updatedAt, campaignId);
          initiativeChanged = true;
        }
      }
      return true;
    });
    if (!saved) {
      const current = getCharacter(id) ?? row;
      const owner = getUser(current.user_id);
      return reply.code(409).send({
        error: "This character changed somewhere else. Reload before saving.",
        character: serializeCharacter(current, owner?.display_name ?? "", {
          canEdit: true,
          canView: true,
          canAdvance: canAdvanceCharacter(current, request.user.id),
        }),
      });
    }
    const updated = getCharacter(id);
    const owner = getUser(updated!.user_id);
    syncCharacterDraft(app, row, draft, summary);
    if (campaignId) {
      for (const before of removedTokens) {
        const after = db.prepare("SELECT * FROM tokens WHERE id = ?").get(before.id) as TokenRow;
        emitTokenUpdatedFromApp(app, campaignId, before, after);
      }
      if (initiativeChanged)
        broadcastCampaignInitiative(app.io as unknown as TypedServer, campaignId);
    }
    if (overrideChanged) {
      const changedFeatIds = [
        ...new Set([...Object.keys(beforeOverrides), ...Object.keys(afterOverrides)]),
      ]
        .filter((featId) => beforeOverrides[featId] !== afterOverrides[featId])
        .slice(0, 20);
      const details = changedFeatIds.map((featId) =>
        featId in afterOverrides
          ? `${featId} allowed${afterOverrides[featId] ? ` (${afterOverrides[featId]})` : ""}`
          : `${featId} override removed`
      );
      logAudit({
        action: "character.prerequisite_override",
        actor: request.user,
        targetType: "character",
        targetId: id,
        detail: `${draft.name}: ${details.join("; ")}`.slice(0, 2000),
        request,
      });
    }
    if (row.campaign_id) {
      const actorRole = getCampaignRole(row.campaign_id, request.user.id);
      const currencyChanged =
        existingDraft.currency.gp !== draft.currency.gp ||
        existingDraft.currency.sp !== draft.currency.sp ||
        existingDraft.currency.cp !== draft.currency.cp;
      if (actorRole === "player" && currencyChanged) {
        try {
          sendGmChatNotice(app, {
            campaignId: row.campaign_id,
            authorName: "Purse",
            content: purseChangeNotice(draft.name, existingDraft.currency, draft.currency),
          });
        } catch {
          // The character save is authoritative; a chat notice must not undo it.
        }
      }
      if (actorRole === "player" && contentConflictNotice) {
        try {
          const notice = safeString(contentConflictNotice, "", 2000);
          // One private notice per distinct rules conflict keeps play-state saves
          // from flooding the GM while the player is still adjusting the sheet.
          const alreadyNoticed = db
            .prepare(
              "SELECT id FROM messages WHERE campaign_id = ? AND author_name = ? AND type = 'system' AND visibility = 'gm' AND content = ? LIMIT 1"
            )
            .get(row.campaign_id, "Rules", notice);
          if (!alreadyNoticed) {
            sendGmChatNotice(app, {
              campaignId: row.campaign_id,
              authorName: "Rules",
              content: notice,
            });
          }
        } catch {
          // The character save is authoritative; a chat notice must not undo it.
        }
      }
      touchCampaign(row.campaign_id);
    }
    return reply.send({
      character: serializeCharacter(updated!, owner?.display_name ?? "", {
        canEdit: true,
        canView: true,
        canAdvance: canAdvanceCharacter(updated!, request.user.id),
      }),
    });
  });

  app.post("/api/characters/:id/heroic-recovery", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const character = getCharacter(id);
    if (!character) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(character, request.user.id)) {
      return reply.code(403).send({ error: "You can't use Heroic Recovery for that character." });
    }
    let draft: CharacterDraft;
    try {
      draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    } catch {
      return reply.code(400).send({ error: "That character's draft could not be read." });
    }
    const result = applyHeroicRecovery(draft);
    if (!result.applied) {
      const message =
        result.reason === "dead"
          ? "That character is dead."
          : result.reason === "not-dying"
            ? "That character is not dying."
            : "That character has no Hero Points to spend.";
      return reply.code(400).send({ error: message });
    }
    const summary = characterSummary(result.draft, contextForCharacter(character, result.draft));
    db.prepare(
      "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(result.draft), JSON.stringify(summary), now(), character.id);
    syncCharacterDraft(app, character, result.draft, summary);
    if (character.campaign_id) touchCampaign(character.campaign_id);
    logAudit({
      action: "character.heroic_recovery",
      actor: request.user,
      targetType: "character",
      targetId: character.id,
      detail: `${result.draft.name}: spent ${result.spent} Hero Point${
        result.spent === 1 ? "" : "s"
      }`,
      request,
    });
    const updated = getCharacter(character.id)!;
    const owner = getUser(updated.user_id);
    return reply.send({
      character: serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: true,
        canView: true,
        canAdvance: canAdvanceCharacter(updated, request.user.id),
      }),
      spent: result.spent,
      notes: result.notes,
    });
  });

  app.post("/api/characters/:id/refocus", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const character = getCharacter(id);
    if (!character) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(character, request.user.id)) {
      return reply.code(403).send({ error: "You can't Refocus for that character." });
    }
    let draft: CharacterDraft;
    try {
      draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    } catch {
      return reply.code(400).send({ error: "That character's draft could not be read." });
    }
    if (character.campaign_id && campaignHasActiveEncounter(character.campaign_id)) {
      return reply.code(400).send({
        error:
          "Refocus is a 10-minute exploration activity and can't be used during an active encounter. End combat first.",
      });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const derived = computeCharacter(draft, contextForCharacter(character, draft));
    const result = applyRefocus(draft, derived, {
      destroyThrall: body.destroyThrall === true,
    });
    if (!result.ok) {
      const message =
        result.reason === "dead"
          ? "That character is dead and can't Refocus."
          : result.reason === "incapacitated"
            ? "That character can't Refocus while dying or unconscious."
            : result.reason === "no-focus-pool"
              ? "That character has no focus pool to Refocus."
              : result.reason === "thrall-unavailable"
                ? "Only a character with Grave Spells can destroy a thrall while Refocusing."
                : result.reason === "full"
                  ? "Focus points are already full."
                  : "That character can't Refocus right now.";
      return reply.code(400).send({ error: message });
    }
    const summary = characterSummary(result.draft, contextForCharacter(character, result.draft));
    const persist = () => {
      db.prepare(
        "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
      ).run(JSON.stringify(result.draft), JSON.stringify(summary), now(), character.id);
    };
    if (result.thrallDestroyed) {
      const campaignId = character.campaign_id;
      const timestamp = now();
      const rows = db
        .prepare(
          `SELECT t.id, t.thrall FROM tokens t JOIN scenes s ON s.id = t.scene_id
           WHERE s.campaign_id = ? AND t.thrall IS NOT NULL AND t.hp_current > 0
           ORDER BY t.created_at, t.id`
        )
        .all(campaignId) as { id: string; thrall: string }[];
      const thrall = rows.find((row) => {
        const data = normalizeThrallTokenData(parseJson(row.thrall, null));
        return data?.ownerCharacterId === character.id && data.expiresAt > timestamp;
      });
      if (!thrall || !campaignId) {
        return reply
          .code(400)
          .send({ error: "Grave Spells requires one of this character's living thralls." });
      }
      deleteCampaignTokens(app.io as unknown as TypedServer, app, campaignId, [thrall.id], {
        automatic: true,
        persist,
      });
    } else {
      persist();
    }
    syncCharacterDraft(app, character, result.draft, summary);
    if (character.campaign_id) {
      touchCampaign(character.campaign_id);
      const campaign = getCampaign(character.campaign_id);
      if (campaign) broadcastCampaignSummary(app, campaign);
    }
    logAudit({
      action: "character.refocus",
      actor: request.user,
      targetType: "character",
      targetId: character.id,
      detail: `${result.draft.name} Refocused (${REFOCUS_MINUTES} minutes): focus ${result.focusBefore} -> ${result.focusAfter}${result.curseboundReduced ? `, Cursebound ${result.curseboundBefore} -> ${result.curseboundAfter}` : ""}`,
      request,
    });
    const updated = getCharacter(character.id)!;
    const owner = getUser(updated.user_id);
    return reply.send({
      character: serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: canEditCharacter(updated, request.user.id),
        canView: true,
        canAdvance: canAdvanceCharacter(updated, request.user.id),
      }),
      minutes: REFOCUS_MINUTES,
      focusBefore: result.focusBefore,
      focusAfter: result.focusAfter,
      focusMax: result.focusMax,
      restored: result.restored,
      fullRefill: result.fullRefill,
      bonusSource: result.bonusSource,
      curseboundBefore: result.curseboundBefore,
      curseboundAfter: result.curseboundAfter,
      curseboundReduced: result.curseboundReduced,
      notes: result.notes,
    });
  });

  app.post("/api/characters/:id/recovery", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const healer = getCharacter(id);
    if (!healer) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(healer, request.user.id)) {
      return reply.code(403).send({ error: "You can't use recovery for that character." });
    }
    let healerDraft: CharacterDraft;
    try {
      healerDraft = normalizeCharacterDraft(JSON.parse(healer.data), healer.name);
    } catch {
      return reply.code(400).send({ error: "That character's draft could not be read." });
    }
    const healerDerived = computeCharacter(healerDraft, contextForCharacter(healer, healerDraft));
    const medicine = healerDerived.skills.find((skill) => skill.id === "medicine");

    const body = (request.body ?? {}) as Record<string, unknown>;
    const activity = safeString(body.activity, "treat-wounds", 40) as RecoveryActivity;
    if (!RECOVERY_ACTIVITIES.includes(activity)) {
      return reply.code(400).send({ error: "Choose a recovery activity." });
    }
    // Stabilize is an untrained Medicine action; the other recovery activities
    // require at least trained proficiency.
    if (activity !== "stabilize" && (!medicine || medicine.rank < 1)) {
      return reply.code(400).send({
        error: "Train Medicine before using Treat Wounds or Battle Medicine.",
      });
    }
    if (activity === "battle-medicine" && !hasRecoveryFeat(healerDerived, "Battle Medicine")) {
      return reply.code(400).send({ error: "Battle Medicine requires the Battle Medicine feat." });
    }
    const targetId = safeString(body.targetId, healer.id, 120) || healer.id;
    const target = targetId === healer.id ? healer : getCharacter(targetId);
    if (!target) return reply.code(404).send({ error: "That recovery target was not found." });
    if (target.id !== healer.id) {
      if (!healer.campaign_id || target.campaign_id !== healer.campaign_id) {
        return reply
          .code(400)
          .send({ error: "You can only treat another character in the same campaign." });
      }
      if (!getMembership(target.campaign_id, request.user.id)) {
        return reply.code(403).send({ error: "You're not a member of that campaign." });
      }
    }
    let targetDraft: CharacterDraft;
    try {
      targetDraft = normalizeCharacterDraft(JSON.parse(target.data), target.name);
    } catch {
      return reply.code(400).send({ error: "That recovery target's draft could not be read." });
    }
    if (targetDraft.play.conditions.some((entry) => entry.name.toLowerCase() === "dead")) {
      return reply.code(400).send({ error: "That character is dead and cannot be treated." });
    }

    const dying = targetDraft.play.conditions.reduce((value, entry) => {
      return entry.name.toLowerCase().replace(/\s+\d+$/, "") === "dying"
        ? Math.max(value, conditionNumericValue(entry) ?? 0)
        : value;
    }, 0);
    if (activity === "stabilize" && dying <= 0) {
      return reply.code(400).send({ error: "Stabilize requires a dying creature." });
    }
    // Stabilize is untrained and its DC is 5 + the recovery-roll DC. Use the
    // target's recovery DC so Toughness reduces the Stabilize DC too.
    const allowedDcs =
      activity === "stabilize"
        ? [5 + recoveryDcForDraft(targetDraft, dying)]
        : recoveryDcsForRank(medicine?.rank ?? 0, activity);
    const requestedDc =
      body.dc === undefined || body.dc === null
        ? allowedDcs[0]
        : safeInt(body.dc, allowedDcs[0], 1, 100);
    if (!allowedDcs.includes(requestedDc)) {
      return reply.code(400).send({
        error: `${recoveryActivityLabel(activity)} at DC ${requestedDc} is not valid here. Choose ${allowedDcs.join(", ")}.`,
      });
    }
    if (activity === "treat-wounds" && targetDraft.play.treatWoundsImmune) {
      return reply.code(400).send({
        error: `${target.name} is already immune to Treat Wounds. Wait an hour, take a long rest, or clear the immunity.`,
      });
    }
    const actionTime = now();
    if (
      activity === "battle-medicine" &&
      isImmuneToBattleMedicine(targetDraft, healer.id, actionTime)
    ) {
      return reply.code(400).send({
        error: `${target.name} is already immune to ${healer.name}'s Battle Medicine.`,
      });
    }

    const label = `${recoveryActivityLabel(activity)} on ${target.name}`;
    const check = rollFormula(`1d20${signed(medicine?.mod ?? 0)}`, {
      dc: requestedDc,
      label: `${label} (Medicine)`,
    });
    const degree = check.degree ?? "failure";
    const healingFormula =
      activity === "stabilize" || degree === "failure" || degree === "critical-failure"
        ? null
        : recoveryHealingFormula(requestedDc, degree === "critical-success");
    const healingRoll = healingFormula
      ? rollFormula(healingFormula, { label: `${label} healing` })
      : null;
    const damageRoll =
      activity === "treat-wounds" && degree === "critical-failure"
        ? rollFormula("1d8", { label: `${label} critical failure damage` })
        : null;
    const targetDerived = computeCharacter(targetDraft, contextForCharacter(target, targetDraft));
    // Robust Health belongs to the target, not the healer, and grants HP
    // equal to the target's level.
    const robustHealth = hasRecoveryFeat(targetDerived, "Robust Health");
    const continualRecovery = hasRecoveryFeat(healerDerived, "Continual Recovery");
    const applied = applyRecoveryToDraft({
      draft: targetDraft,
      maxHp: targetDerived.maxHp,
      level: targetDraft.level,
      activity,
      degree,
      healing: healingRoll?.total ?? 0,
      damage: damageRoll?.total ?? 0,
      healerId: healer.id,
      robustHealth,
      continualRecovery,
      now: actionTime,
    });
    targetDraft = applied.draft;
    const summary = summarize(targetDraft, target.campaign_id);
    db.prepare(
      "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(targetDraft), JSON.stringify(summary), now(), target.id);
    syncCharacterDraft(app, target, targetDraft, summary);
    if (target.campaign_id) {
      touchCampaign(target.campaign_id);
      const campaign = getCampaign(target.campaign_id);
      if (campaign) broadcastCampaignSummary(app, campaign);
    }
    logAudit({
      action: "character.recovery",
      actor: request.user,
      targetType: "character",
      targetId: target.id,
      detail: `${healer.name} used ${recoveryActivityLabel(activity)} on ${target.name}: ${degree}${applied.healed ? `, healed ${applied.healed} HP` : ""}${applied.damage ? `, dealt ${applied.damage} damage` : ""}`,
      request,
    });
    const updated = getCharacter(target.id)!;
    const owner = getUser(updated.user_id);
    return reply.send({
      character: serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: canEditCharacter(updated, request.user.id),
        canView: true,
        canAdvance: canAdvanceCharacter(updated, request.user.id),
      }),
      targetId: target.id,
      targetName: target.name,
      activity,
      dc: requestedDc,
      degree,
      roll: check,
      healingRoll,
      damageRoll,
      healed: applied.healed,
      damage: applied.damage,
      notes: applied.notes,
    });
  });

  app.post("/api/characters/:id/recovery/clear", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const character = getCharacter(id);
    if (!character) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(character, request.user.id)) {
      return reply
        .code(403)
        .send({ error: "You can't clear recovery immunities for that character." });
    }
    let draft: CharacterDraft;
    try {
      draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    } catch {
      return reply.code(400).send({ error: "That character's draft could not be read." });
    }
    const cleared = clearRecoveryImmunities(draft);
    const summary = summarize(cleared, character.campaign_id);
    db.prepare(
      "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(cleared), JSON.stringify(summary), now(), character.id);
    syncCharacterDraft(app, character, cleared, summary);
    if (character.campaign_id) {
      touchCampaign(character.campaign_id);
      const campaign = getCampaign(character.campaign_id);
      if (campaign) broadcastCampaignSummary(app, campaign);
    }
    const updated = getCharacter(character.id)!;
    const owner = getUser(updated.user_id);
    return reply.send({
      character: serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: true,
        canView: true,
        canAdvance: canAdvanceCharacter(updated, request.user.id),
      }),
    });
  });

  app.post("/api/characters/:id/move-campaign", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const source = getCharacter(id);
    if (!source) return reply.code(404).send({ error: "Character not found." });
    if (source.user_id !== request.user.id) {
      return reply
        .code(403)
        .send({ error: "Only the character's owner can move it between campaigns." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const targetId = safeString(body.campaignId, "", 120) || safeString(body.toCampaignId, "", 120);
    if (!targetId) return reply.code(400).send({ error: "Choose a destination campaign." });
    const target = getCampaign(targetId);
    if (!target) return reply.code(404).send({ error: "Destination campaign not found." });
    if (!getMembership(target.id, request.user.id)) {
      return reply
        .code(403)
        .send({ error: "You can only move a character to a campaign you belong to." });
    }
    if (source.campaign_id === target.id) {
      return reply.code(400).send({ error: "That character is already in that campaign." });
    }
    const expectedRevision =
      typeof body.expectedRevision === "number" && Number.isFinite(body.expectedRevision)
        ? Math.round(body.expectedRevision)
        : null;
    if (expectedRevision === null) {
      return reply.code(400).send({
        error: "Include expectedRevision with the move.",
      });
    }
    if (Number(source.revision) !== expectedRevision) {
      return reply.code(409).send({
        error: "This character changed somewhere else. Reload before moving it.",
        character: serializeCharacter(source, request.user.displayName, {
          canEdit: true,
          canView: true,
          canAdvance: canAdvanceCharacter(source, request.user.id),
        }),
      });
    }

    let draft: CharacterDraft;
    try {
      draft = normalizeCharacterDraft(parseJson(source.data, {}), source.name);
    } catch {
      return reply.code(400).send({ error: "That character's draft could not be read." });
    }
    const ruleset = normalizeCampaignRuleset(target.ruleset);
    draft.contentMode = rulesetContentMode(ruleset);
    draft.includeLegacy = rulesetIncludesLegacy(ruleset);
    const targetContext = contextForCampaign(target.id, draft);
    const violations = characterContentViolations(
      draft,
      targetContext,
      draft.contentMode,
      draft.includeLegacy
    );
    if (violations.length) {
      return reply.code(409).send({
        error: characterContentViolationMessage(violations, ruleset),
        violations,
      });
    }
    const summary = characterSummary(draft, targetContext);
    const conflicts = companionIdConflicts(
      target.id,
      draft.companions.map((companion) => companion.id)
    );
    if (conflicts.length) {
      return reply.code(409).send({
        error:
          "That companion ID is already used by another character in the destination campaign. Remove or re-add the companion before moving.",
      });
    }
    const sourceCampaignId = source.campaign_id;
    const sourceCampaign = sourceCampaignId ? getCampaign(sourceCampaignId) : null;
    const companionIds = draft.companions.map((companion) => companion.id).filter(Boolean);
    const linkedTokens = sourceCampaignId
      ? (db
          .prepare(
            `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
             WHERE s.campaign_id = ?
               AND (t.character_id = ?${
                 companionIds.length
                   ? ` OR (t.owner_id = ? AND t.companion_id IN (${companionIds.map(() => "?").join(", ")}))`
                   : ""
               })`
          )
          .all(
            sourceCampaignId,
            source.id,
            ...(companionIds.length ? [source.user_id, ...companionIds] : [])
          ) as TokenRow[])
      : [];
    const initiativeJson = sourceCampaignId
      ? unlinkedInitiative(sourceCampaignId, linkedTokens, source.id)
      : null;

    const updatedAt = now();
    const moved = transaction(() => {
      const update = db
        .prepare(
          `UPDATE characters
           SET campaign_id = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1
           WHERE id = ? AND revision = ?`
        )
        .run(
          target.id,
          JSON.stringify(draft),
          JSON.stringify(summary),
          updatedAt,
          source.id,
          expectedRevision
        );
      if (Number(update.changes ?? 0) === 0) return false;
      if (linkedTokens.length) {
        db.prepare(
          `UPDATE tokens
           SET character_id = NULL, companion_id = NULL, owner_id = NULL, updated_at = ?
           WHERE id IN (${linkedTokens.map(() => "?").join(", ")})`
        ).run(updatedAt, ...linkedTokens.map((token) => token.id));
      }
      if (sourceCampaignId && initiativeJson !== null) {
        db.prepare(
          "UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?"
        ).run(initiativeJson, updatedAt, sourceCampaignId);
      }
      return true;
    });
    if (!moved) {
      const current = getCharacter(source.id) ?? source;
      return reply.code(409).send({
        error: "This character changed somewhere else. Reload before moving it.",
        character: serializeCharacter(current, request.user.displayName, {
          canEdit: true,
          canView: true,
          canAdvance: canAdvanceCharacter(current, request.user.id),
        }),
      });
    }

    const updated = getCharacter(source.id)!;
    const serialized = serializeCharacter(updated, request.user.displayName, {
      canEdit: true,
      canView: true,
      canAdvance: canAdvanceCharacter(updated, request.user.id),
    });
    if (sourceCampaignId) {
      touchCampaign(sourceCampaignId);
      broadcastCampaignSummary(app, getCampaign(sourceCampaignId)!);
      app.broadcastCampaign(sourceCampaignId, "character:removed", { characterId: source.id });
      for (const beforeToken of linkedTokens) {
        const afterToken = db.prepare("SELECT * FROM tokens WHERE id = ?").get(beforeToken.id) as
          TokenRow | undefined;
        if (afterToken) emitTokenUpdatedFromApp(app, sourceCampaignId, beforeToken, afterToken);
      }
      if (initiativeJson !== null) {
        broadcastCampaignInitiative(app.io as unknown as TypedServer, sourceCampaignId);
      }
    }
    touchCampaign(target.id);
    app.broadcastCampaign(target.id, "character:created", {
      character: { ...serialized, permissions: undefined },
    });
    broadcastCampaignSummary(app, getCampaign(target.id)!);
    app.io?.to(userRoom(request.user.id)).emit("character:moved", {
      character: serialized,
      fromCampaignId: sourceCampaignId,
      toCampaignId: target.id,
      unlinkedTokens: linkedTokens.length,
    });
    logAudit({
      action: "character.move_campaign",
      actor: request.user,
      targetType: "character",
      targetId: source.id,
      detail: `${draft.name}: ${sourceCampaign?.name ?? "Unassigned"} -> ${target.name}; unlinked ${linkedTokens.length} token${linkedTokens.length === 1 ? "" : "s"} in the source campaign`,
      request,
    });
    return reply.send({
      character: serialized,
      fromCampaignId: sourceCampaignId,
      toCampaignId: target.id,
      unlinkedTokens: linkedTokens.length,
    });
  });

  app.post("/api/characters/:id/transfer", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const source = getCharacter(id);
    if (!source) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(source, request.user.id)) {
      return reply.code(403).send({ error: "You can't give items from that character." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const targetId = safeString(body.toCharacterId, "", 120);
    if (!targetId) return reply.code(400).send({ error: "Choose who receives the transfer." });
    if (targetId === id) return reply.code(400).send({ error: "Choose another character." });
    const target = getCharacter(targetId);
    if (!target) return reply.code(404).send({ error: "That character was not found." });
    if (source.campaign_id && target.campaign_id !== source.campaign_id) {
      return reply
        .code(400)
        .send({ error: "Items can only be transferred between characters in the same campaign." });
    }
    if (!source.campaign_id) {
      return reply
        .code(400)
        .send({ error: "Assign both characters to a campaign before transferring items." });
    }
    if (!canViewCharacter(target, request.user.id)) {
      return reply.code(403).send({ error: "You can't give items to that character." });
    }

    const expectedRevision =
      typeof body.expectedRevision === "number" && Number.isFinite(body.expectedRevision)
        ? Math.round(body.expectedRevision)
        : null;
    const force = body.force === true;
    if (!force && expectedRevision === null) {
      return reply.code(400).send({
        error:
          "Include expectedRevision with the transfer, or set force to overwrite deliberately.",
      });
    }
    if (!force && expectedRevision !== null && Number(source.revision) !== expectedRevision) {
      const owner = getUser(source.user_id);
      return reply.code(409).send({
        error: "This character changed somewhere else. Reload before transferring.",
        character: serializeCharacter(source, owner?.display_name ?? "", {
          canEdit: true,
          canView: true,
        }),
      });
    }

    // The stored row is the source of truth. A client-supplied draft could
    // fabricate items or coins and mint them into another character.
    let sourceDraft = parseDraft(parseJson(source.data, {}), source.name);
    let targetDraft = parseDraft(parseJson(target.data, {}), target.name);
    let transferred = false;

    if (typeof body.itemId === "string" && body.itemId.trim()) {
      const itemId = body.itemId.trim().slice(0, 200);
      const owned = sourceDraft.equipment.find((entry) => entry.itemId === itemId);
      if (!owned)
        return reply.code(400).send({ error: "That item is not in this character's pack." });
      const quantity = Math.max(
        1,
        Math.min(owned.quantity, Math.floor(Number(body.quantity) || 1))
      );
      const definition = equipment.find((entry) => entry.id === itemId) ?? null;
      if (definition?.type === "kit") {
        if (owned.quantity !== 1 || quantity !== 1) {
          return reply
            .code(400)
            .send({ error: "Kits must be transferred whole and cannot be stacked." });
        }
        if (targetDraft.equipment.some((entry) => entry.itemId === itemId)) {
          return reply.code(400).send({ error: "That character already carries this kit." });
        }
      }
      if (remainingStackSpace(targetDraft, itemId) < quantity) {
        return reply
          .code(400)
          .send({ error: `That stack cannot hold ${quantity} more of that item.` });
      }
      const result = removeItemQuantity(sourceDraft, itemId, quantity);
      if (!result.moved) return reply.code(400).send({ error: "That item is not in this pack." });
      sourceDraft = result.draft;
      targetDraft = addItemToDraft(targetDraft, result.moved);
      if (itemId.startsWith("custom:")) {
        const custom = sourceDraft.customItems.find((candidate) => candidate.id === itemId);
        if (custom && !targetDraft.customItems.some((candidate) => candidate.id === itemId)) {
          targetDraft = {
            ...targetDraft,
            customItems: [...targetDraft.customItems, custom],
          };
        }
        if (!sourceDraft.equipment.some((candidate) => candidate.itemId === itemId)) {
          sourceDraft = {
            ...sourceDraft,
            customItems: sourceDraft.customItems.filter((candidate) => candidate.id !== itemId),
          };
        }
      }
      transferred = true;
    }

    const rawCurrency = body.currency;
    let amountCp = 0;
    if (rawCurrency && typeof rawCurrency === "object") {
      const currency = rawCurrency as Record<string, unknown>;
      amountCp = currencyToCp({
        gp: Number(currency.gp) || 0,
        sp: Number(currency.sp) || 0,
        cp: Number(currency.cp) || 0,
      });
    }
    if (amountCp > 0) {
      const remaining = spendCurrency(sourceDraft.currency, amountCp);
      if (!remaining)
        return reply.code(400).send({ error: "That character doesn't have that many coins." });
      sourceDraft = { ...sourceDraft, currency: remaining };
      targetDraft = {
        ...targetDraft,
        currency: addCurrency(targetDraft.currency, amountCp),
      };
      transferred = true;
    }
    if (!transferred) {
      return reply.code(400).send({ error: "Choose an item or an amount of coins to transfer." });
    }

    // A transfer is play history, not character creation.
    sourceDraft.wealthBudgetCp = null;
    targetDraft.wealthBudgetCp = null;
    const sourceSummary = summarize(sourceDraft, source.campaign_id);
    const targetSummary = summarize(targetDraft, target.campaign_id);
    const updatedAt = now();
    db.exec("BEGIN");
    try {
      db.prepare(
        "UPDATE characters SET name = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
      ).run(
        sourceDraft.name,
        JSON.stringify(sourceDraft),
        JSON.stringify(sourceSummary),
        updatedAt,
        source.id
      );
      db.prepare(
        "UPDATE characters SET name = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
      ).run(
        targetDraft.name,
        JSON.stringify(targetDraft),
        JSON.stringify(targetSummary),
        updatedAt,
        target.id
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    syncCharacterDraft(app, source, sourceDraft, sourceSummary);
    syncCharacterDraft(app, target, targetDraft, targetSummary);
    touchCampaign(source.campaign_id);

    const updatedSource = getCharacter(source.id)!;
    const updatedTarget = getCharacter(target.id)!;
    const sourceOwner = getUser(updatedSource.user_id);
    const targetOwner = getUser(updatedTarget.user_id);
    return reply.send({
      from: serializeCharacter(updatedSource, sourceOwner?.display_name ?? "", {
        canEdit: true,
        canView: true,
        canAdvance: canAdvanceCharacter(updatedSource, request.user.id),
      }),
      to: serializeCharacter(updatedTarget, targetOwner?.display_name ?? "", {
        canEdit: canEditCharacter(updatedTarget, request.user.id),
        canView: true,
        canAdvance: canAdvanceCharacter(updatedTarget, request.user.id),
      }),
    });
  });

  app.post("/api/characters/:id/context", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canViewCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't view that character." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const draft = body.draft
      ? parseDraft(body.draft, row.name)
      : parseDraft(parseJson(row.data, {}), row.name);
    const context = contextForCharacter(row, draft);
    return reply.send({ context });
  });

  app.post("/api/characters/:id/items", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't edit that character's gear." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const itemId = safeString(body.itemId, "", 120);
    const item = equipment.find((entry) => entry.id === itemId) ?? null;
    if (!item) return reply.code(404).send({ error: "That item is not in the compendium." });
    if (item.price.cpTotal <= 0) {
      return reply.code(400).send({ error: "That item has no purchase price." });
    }
    const quantity = Math.max(1, Math.min(999, Math.round(Number(body.quantity) || 1)));
    const mode = body.mode === "grant" ? "grant" : "buy";
    const campaign = row.campaign_id ? getCampaign(row.campaign_id) : null;

    const draft = parseDraft(parseJson(row.data, {}), row.name);
    const ruleset = campaign ? normalizeCampaignRuleset(campaign.ruleset) : null;
    const contentMode = ruleset ? rulesetContentMode(ruleset) : draft.contentMode;
    const includeLegacy = ruleset ? rulesetIncludesLegacy(ruleset) : draft.includeLegacy;
    const sourcePacks = normalizeCampaignSourcePacks(parseJson(campaign?.source_packs, []));
    if (!itemAllowedByContent(item, contentMode, includeLegacy, sourcePacks)) {
      return reply
        .code(400)
        .send({ error: "That item is not available under this campaign's ruleset." });
    }
    if (item.type === "kit" && quantity !== 1) {
      return reply.code(400).send({
        error: "Buy kits one at a time so their contents can be tracked separately.",
      });
    }
    if (item.type === "kit" && draft.equipment.some((entry) => entry.itemId === itemId)) {
      return reply.code(400).send({
        error: "You already carry this kit. Use the Contents panel on your sheet to unpack it.",
      });
    }
    if (remainingStackSpace(draft, itemId) < quantity) {
      return reply.code(400).send({
        error: `That stack already holds ${
          MAX_ITEM_QUANTITY - remainingStackSpace(draft, itemId)
        }; it cannot take ${quantity} more.`,
      });
    }
    const costCp = Math.max(0, Math.round(item.price.cpTotal)) * quantity;
    if (mode === "buy") {
      const currency = spendCurrency(draft.currency, costCp);
      if (!currency) {
        return reply.code(400).send({
          error: `Not enough coins for ${quantity}× ${item.name} (${formatCopper(costCp)}).`,
        });
      }
      draft.currency = currency;
    }
    const nextDraft = addItemToDraft(draft, {
      itemId,
      quantity,
      equipped: false,
      invested: false,
      runes: [],
    });
    const summary = characterSummary(nextDraft, contextForCharacter(row, nextDraft));
    db.prepare(
      "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(nextDraft), JSON.stringify(summary), now(), id);
    syncCharacterDraft(app, row, nextDraft, summary);
    if (row.campaign_id) {
      if (mode === "grant" && getCampaignRole(row.campaign_id, request.user.id) === "player") {
        try {
          sendGmChatNotice(app, {
            campaignId: row.campaign_id,
            authorName: "Gear",
            content: itemGrantNotice(nextDraft.name, item.name, quantity),
          });
        } catch {
          // The inventory update is authoritative; a chat notice must not undo it.
        }
      }
      touchCampaign(row.campaign_id);
    }
    const updated = getCharacter(id)!;
    if (row.campaign_id) {
      app.broadcastCampaign(row.campaign_id, "character:updated", {
        characterId: id,
        summary,
        name: nextDraft.name,
        data: nextDraft,
        revision: Number(updated?.revision ?? row.revision + 1),
      });
    }
    const owner = getUser(row.user_id);
    return reply.code(201).send({
      character: serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: canEditCharacter(updated, request.user.id),
        canView: true,
        canAdvance: canAdvanceCharacter(updated, request.user.id),
      }),
      costCp: mode === "buy" ? costCp : 0,
      mode,
    });
  });

  app.post("/api/campaigns/:id/awards", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const actor = request.user;
    const { id } = request.params as { id: string };
    const campaign = getCampaign(id);
    if (!campaign) return reply.code(404).send({ error: "Campaign not found." });
    if (getCampaignRole(id, actor.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can award treasure." });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    // Never guess a target. A client that sends an unrecognized value (for
    // example an old client that sent the character id as `target`) must get an
    // error instead of accidentally awarding the whole party.
    const requestedTarget = safeString(body.target, "", 20);
    if (requestedTarget !== "party" && requestedTarget !== "character") {
      return reply
        .code(400)
        .send({ error: "Choose whether to award to the party or a single character." });
    }
    const target = requestedTarget;
    const kind = body.kind === "item" ? "item" : "gold";
    const rows = db
      .prepare("SELECT * FROM characters WHERE campaign_id = ? ORDER BY created_at ASC, id ASC")
      .all(id) as CharacterRow[];
    if (!rows.length) {
      return reply
        .code(400)
        .send({ error: "Add a character to the party before awarding treasure." });
    }

    let targets = rows;
    if (target === "character") {
      const characterId = safeString(body.characterId, "", 120);
      const row = rows.find((entry) => entry.id === characterId);
      if (!row) return reply.code(400).send({ error: "Choose a character in this campaign." });
      targets = [row];
    }

    let amountCp = 0;
    let awardedItem: { id: string; name: string } | null = null;
    let quantity = 1;
    if (kind === "gold") {
      const raw = body.currency;
      if (!raw || typeof raw !== "object") {
        return reply.code(400).send({ error: "Enter a gold, silver, or copper amount." });
      }
      const currency = raw as Record<string, unknown>;
      amountCp = currencyToCp({
        gp: Number(currency.gp) || 0,
        sp: Number(currency.sp) || 0,
        cp: Number(currency.cp) || 0,
      });
      if (amountCp <= 0) {
        return reply.code(400).send({ error: "Enter a gold, silver, or copper amount." });
      }
      if (amountCp > 10_000_000_000) {
        return reply.code(400).send({ error: "That award is too large." });
      }
    } else {
      const itemId = safeString(body.itemId, "", 120);
      const item = equipment.find((entry) => entry.id === itemId) ?? null;
      if (!item) return reply.code(404).send({ error: "That item is not in the compendium." });
      const ruleset = normalizeCampaignRuleset(campaign.ruleset);
      if (
        !itemAllowedByContent(
          item,
          rulesetContentMode(ruleset),
          rulesetIncludesLegacy(ruleset),
          normalizeCampaignSourcePacks(parseJson(campaign.source_packs, []))
        )
      ) {
        return reply
          .code(400)
          .send({ error: "That item is not available under this campaign's ruleset." });
      }
      awardedItem = { id: item.id, name: item.name };
      quantity = Math.max(1, Math.min(999, Math.round(Number(body.quantity) || 1)));
    }

    if (kind === "item") {
      const awardedDefinition = equipment.find((entry) => entry.id === awardedItem!.id) ?? null;
      if (awardedDefinition?.type === "kit" && quantity !== 1) {
        return reply
          .code(400)
          .send({ error: "Award kits one at a time so their contents stay separate." });
      }
      for (const target of targets) {
        const targetDraft = parseDraft(parseJson(target.data, {}), target.name);
        if (
          awardedDefinition?.type === "kit" &&
          targetDraft.equipment.some((entry) => entry.itemId === awardedItem!.id)
        ) {
          return reply.code(400).send({ error: `${target.name} already carries this kit.` });
        }
        if (remainingStackSpace(targetDraft, awardedItem!.id) < quantity) {
          return reply.code(400).send({
            error: `${target.name}'s stack cannot hold ${quantity} more of that item.`,
          });
        }
      }
    }
    const shares = kind === "gold" ? splitCurrencyEvenly(amountCp, targets.length) : [];
    const updates: { row: CharacterRow; draft: CharacterDraft; summary: CharacterSummary }[] = [];
    const updatedAt = now();
    db.exec("BEGIN");
    try {
      targets.forEach((row, index) => {
        const draft = parseDraft(parseJson(row.data, {}), row.name);
        draft.wealthBudgetCp = null;
        const nextDraft =
          kind === "gold"
            ? { ...draft, currency: addCurrency(draft.currency, shares[index] ?? 0) }
            : addItemToDraft(draft, {
                itemId: awardedItem!.id,
                quantity,
                equipped: false,
                invested: false,
                runes: [],
              });
        const summary = summarize(nextDraft, id);
        db.prepare(
          "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
        ).run(JSON.stringify(nextDraft), JSON.stringify(summary), updatedAt, row.id);
        updates.push({ row, draft: nextDraft, summary });
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    for (const update of updates) {
      syncCharacterDraft(app, update.row, update.draft, update.summary);
    }
    touchCampaign(id);
    const afterRevisions = new Map(
      (
        db
          .prepare(
            `SELECT id, revision FROM characters WHERE id IN (${targets.map(() => "?").join(", ")})`
          )
          .all(...targets.map((target) => target.id)) as { id: string; revision: number }[]
      ).map((entry) => [entry.id, entry.revision])
    );
    const undo = characterUndoSnapshot(
      targets,
      afterRevisions,
      kind === "gold" ? "gold award" : "item award"
    );
    if (undo) offerUndo(app, id, undo);
    const updatedCampaign = getCampaign(id);
    if (updatedCampaign) broadcastCampaignSummary(app, updatedCampaign);

    const characters = updates.map((update) => {
      const updated = getCharacter(update.row.id)!;
      const owner = getUser(updated.user_id);
      return serializeCharacter(updated, owner?.display_name ?? "", {
        canEdit: canEditCharacter(updated, actor.id),
        canView: true,
        canAdvance: canAdvanceCharacter(updated, actor.id),
      });
    });
    const message =
      kind === "gold"
        ? target === "party"
          ? `Awarded ${formatCopper(amountCp)} to the party, split across ${targets.length} character${targets.length === 1 ? "" : "s"}.`
          : `Awarded ${formatCopper(amountCp)} to ${updates[0]?.draft.name ?? "the character"}.`
        : target === "party"
          ? `Awarded ${quantity}× ${awardedItem!.name} to each party member.`
          : `Awarded ${quantity}× ${awardedItem!.name} to ${updates[0]?.draft.name ?? "the character"}.`;
    logAudit({
      action: "campaign.award_treasure",
      actor,
      targetType: "campaign",
      targetId: id,
      detail: message,
      request,
    });
    return reply.code(201).send({
      message,
      characters,
      target,
      kind,
      amountCp: kind === "gold" ? amountCp : 0,
      eachAmountCp: kind === "gold" ? (shares[0] ?? 0) : 0,
      quantity: kind === "item" ? quantity : 0,
      itemId: awardedItem?.id ?? null,
    });
  });

  app.post("/api/characters/:id/duplicate", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (row.user_id !== request.user.id && !canEditCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't duplicate that character." });
    }
    const draft = normalizeCharacterDraft(parseJson(row.data, {}), row.name);
    draft.name = `${draft.name} (copy)`;
    for (const companion of draft.companions) companion.id = newId("comp");
    if (draft.portraitUrl) draft.portraitUrl = null;
    if (row.campaign_id) {
      const campaign = getCampaign(row.campaign_id);
      if (campaign) {
        const ruleset = normalizeCampaignRuleset(campaign.ruleset);
        draft.contentMode = rulesetContentMode(ruleset);
        draft.includeLegacy = rulesetIncludesLegacy(ruleset);
      }
    }
    const newCharacterId = newId("char");
    const ts = now();
    const summary = summarize(draft, row.campaign_id);
    db.prepare(
      "INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      newCharacterId,
      request.user.id,
      row.campaign_id,
      draft.name,
      JSON.stringify(draft),
      JSON.stringify(summary),
      ts,
      ts
    );
    if (row.campaign_id) {
      logAudit({
        action: "character.duplicate",
        actor: request.user,
        targetType: "character",
        targetId: newCharacterId,
        detail: `Duplicated ${row.name} as ${draft.name} in the same campaign; copied ${
          draft.equipment.length
        } inventory stack(s) and ${formatCopper(currencyToCp(draft.currency))}.`,
        request,
      });
    }
    const created = getCharacter(newCharacterId)!;
    const serialized = serializeCharacter(created, request.user.displayName, {
      canEdit: true,
      canView: true,
      canAdvance: canAdvanceCharacter(created, request.user.id),
    });
    if (row.campaign_id) {
      touchCampaign(row.campaign_id);
      app.broadcastCampaign(row.campaign_id, "character:created", {
        character: { ...serialized, permissions: undefined },
      });
    }
    return reply.code(201).send({ character: serialized });
  });

  app.delete("/api/characters/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canEditCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't delete that character." });
    }
    const draft = parseDraft(parseJson(row.data, {}), row.name);
    const companionIds = draft.companions.map((companion) => companion.id).filter(Boolean);
    const characterTokens = row.campaign_id
      ? (db
          .prepare(
            `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
             WHERE s.campaign_id = ? AND t.character_id = ?`
          )
          .all(row.campaign_id, id) as TokenRow[])
      : [];
    const companionTokens = row.campaign_id
      ? row.campaign_id && companionIds.length
        ? (db
            .prepare(
              `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
               WHERE s.campaign_id = ? AND t.owner_id = ? AND t.companion_id IN (${companionIds
                 .map(() => "?")
                 .join(", ")})`
            )
            .all(row.campaign_id, row.user_id, ...companionIds) as TokenRow[])
        : []
      : [];
    const linkedTokens = [...characterTokens, ...companionTokens];
    db.prepare("DELETE FROM characters WHERE id = ?").run(id);
    if (row.campaign_id) {
      if (companionTokens.length) {
        db.prepare(
          `UPDATE tokens SET companion_id = NULL, owner_id = NULL, updated_at = ? WHERE id IN (${companionTokens
            .map(() => "?")
            .join(", ")})`
        ).run(now(), ...companionTokens.map((token) => token.id));
      }
      touchCampaign(row.campaign_id);
      app.broadcastCampaign(row.campaign_id, "character:removed", { characterId: id });
      for (const beforeToken of linkedTokens) {
        const token = db.prepare("SELECT * FROM tokens WHERE id = ?").get(beforeToken.id) as
          TokenRow | undefined;
        if (token) {
          emitTokenUpdatedFromApp(app, row.campaign_id, beforeToken, token);
        }
      }
    }
    return reply.send({ ok: true });
  });

  app.post("/api/characters/:id/compute", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCharacter(id);
    if (!row) return reply.code(404).send({ error: "Character not found." });
    if (!canViewCharacter(row, request.user.id)) {
      return reply.code(403).send({ error: "You can't view that character." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const draft = body.draft
      ? parseDraft(body.draft, row.name)
      : parseDraft(parseJson(row.data, {}), row.name);
    const context = contextForCharacter(row, draft);
    return reply.send({ derived: computeCharacter(draft, context) });
  });
}

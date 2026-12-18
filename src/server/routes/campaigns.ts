import type { FastifyInstance } from "fastify";
import type { CampaignSession, CharacterDraft, CharacterSummary } from "../../shared/types";
import fs from "node:fs";
import path from "node:path";
import {
  assignCampaignMemberColor,
  campaignCharacterCount,
  campaignCharacters,
  campaignJoinRequests,
  campaignMemberCount,
  campaignMembers,
  canEditCharacter,
  getCampaign,
  getCharacter,
  getJoinRequest,
  getMembership,
  getUser,
} from "../access";
import {
  db,
  createDefaultScene,
  transaction,
  type AudioTrackRow,
  type CampaignFactionRow,
  type CampaignKnowledgeRow,
  type CampaignChapterRow,
  type CampaignNpcRow,
  type CampaignRow,
  type CampaignSessionRow,
  type CampaignSessionZeroRow,
  type CharacterRow,
  type EncounterRow,
  type JournalRow,
  type MessageRow,
  type SceneRow,
  type TokenRow,
} from "../db";
import {
  serializeAudioTrack,
  serializeArchivedToken,
  serializeCampaignFaction,
  serializeCampaignKnowledge,
  serializeCampaignChapter,
  serializeCampaignNpc,
  serializeCampaignSession,
  serializeCampaignSummary,
  serializeCampaignSessionZero,
  serializeCharacter,
  serializeEncounter,
  serializeInitiative,
  serializeJoinRequest,
  serializeJournal,
  serializeMember,
  serializeMessage,
  serializeScene,
  serializeToken,
  touchCampaign,
} from "../serialize";
import { loadCampaignSceneStates, tokenEventsFor } from "../tokenEvents";
import { emitSceneTokenChanges, emitTokenUpdatedFromApp } from "../tokenBroadcasts";
import {
  broadcastCampaignInitiative,
  campaignUserRoom,
  removeCampaignPresence,
  updateCampaignPresenceRole,
  type TypedServer,
  userRoom,
} from "../socket";
import { syncCharacterDraft } from "./characters";
import { characterUndoSnapshot, clearUndoOffer, offerUndo } from "../undo";
import { globalAssetReferences } from "../assets";
import { broadcastCampaignSummary } from "../campaignEvents";
import { broadcastCampaignSchedule, serializeCampaignSchedule } from "../campaignSchedule";
import {
  buildCampaignRecap,
  buildNextSessionIcs,
  isRsvpStatus,
  normalizeScheduleInput,
} from "../../shared/sessionSchedule";
import {
  characterContentViolationMessage,
  characterContentViolations,
  isCampaignRuleset,
  isCampaignSourcePack,
  normalizeCampaignRuleset,
  normalizeCampaignSourcePacks,
  rulesetContentMode,
  rulesetIncludesLegacy,
} from "../../shared/content";
import {
  characterSummary,
  computeCharacter,
  isPreparedCasterClass,
  normalizeCharacterDraft,
} from "../../shared/rules";
import { levelUpCurrentHp } from "../../shared/levelup";
import { normalizeMapLayers, SIMPLE_MAP_LAYERS } from "../../shared/mapLayers";
import { applyLongRest, type LongRestResult } from "../../shared/rest";
import {
  isJournalKind,
  normalizeJournalAttachments,
  normalizeJournalKind,
  normalizeQuestStatus,
} from "../../shared/journal";
import { resetHeroPoints } from "../../shared/heroPoints";
import { collectUploadUrls } from "../../shared/campaignArchive";
import { compendiumManifest, contextForDraft } from "../compendium";
import { contextForCampaign, contextForCharacter } from "../campaignContext";
import { importCampaign } from "../campaignImport";
import { campaignImportBodyLimit } from "../campaignImportLimits";
import demoCampaign from "../demoCampaign.json";
import { logAudit } from "../audit";
import {
  inviteCode,
  newId,
  now,
  parseJson,
  safeString,
  sanitizeUserText,
  uploadsDir,
} from "../util";

function campaignCounts(row: CampaignRow) {
  return {
    memberCount: campaignMemberCount(row.id),
    characterCount: campaignCharacterCount(row.id),
  };
}

function roleFor(row: CampaignRow, userId: string): "gm" | "player" | null {
  if (row.gm_id === userId) return "gm";
  return getMembership(row.id, userId)?.role ?? null;
}

function unassignCampaignCharacters(
  app: FastifyInstance,
  campaignId: string,
  userId: string
): void {
  const rows = db
    .prepare("SELECT id, data FROM characters WHERE campaign_id = ? AND user_id = ?")
    .all(campaignId, userId) as { id: string; data: string }[];
  if (!rows.length) return;
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(",");
  const companionIds = [
    ...new Set(
      rows.flatMap((row) => {
        const parsed = parseJson<{ companions?: unknown }>(row.data, {});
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
      })
    ),
  ];
  const companionClause = companionIds.length
    ? ` OR (t.owner_id = ? AND t.companion_id IN (${companionIds.map(() => "?").join(",")}))`
    : "";
  const linkedTokens = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE s.campaign_id = ? AND (t.character_id IN (${placeholders})${companionClause})`
    )
    .all(
      campaignId,
      ...ids,
      ...(companionIds.length ? [userId, ...companionIds] : [])
    ) as TokenRow[];
  db.prepare(
    `UPDATE tokens SET character_id = NULL, companion_id = NULL, owner_id = NULL, updated_at = ?
     WHERE character_id IN (${placeholders})${
       companionIds.length
         ? ` OR (owner_id = ? AND companion_id IN (${companionIds.map(() => "?").join(",")}))`
         : ""
     }`
  ).run(now(), ...ids, ...(companionIds.length ? [userId, ...companionIds] : []));
  db.prepare(
    `UPDATE characters SET campaign_id = NULL, updated_at = ?, revision = revision + 1
     WHERE id IN (${placeholders})`
  ).run(now(), ...ids);
  for (const row of rows) {
    app.broadcastCampaign(campaignId, "character:removed", { characterId: row.id });
  }
  for (const token of linkedTokens) {
    const refreshed = db.prepare("SELECT * FROM tokens WHERE id = ?").get(token.id) as
      TokenRow | undefined;
    if (refreshed) {
      emitTokenUpdatedFromApp(app, campaignId, token, refreshed);
    }
  }
}

function ejectUserSockets(
  app: FastifyInstance,
  campaignId: string,
  userId: string,
  disconnect = false
): void {
  for (const socket of app.io.sockets.sockets.values()) {
    const data = socket.data as { user?: { id?: string }; campaigns?: Set<string> };
    if (data.user?.id !== userId) continue;
    socket.leave(`campaign:${campaignId}`);
    socket.leave(`gm:${campaignId}`);
    socket.leave(campaignUserRoom(campaignId, userId));
    // A REST leave keeps the socket connected, so clear its in-memory
    // membership too; otherwise the old campaign keeps sending it events.
    data.campaigns?.delete(campaignId);
    if (disconnect) socket.disconnect(true);
  }
  removeCampaignPresence(app.io as unknown as TypedServer, campaignId, userId);
}

/** Keep a connected member's role rooms in step after a GM transfer. */
function syncUserCampaignRooms(
  app: FastifyInstance,
  campaignId: string,
  userId: string,
  role: "gm" | "player"
): void {
  for (const socket of app.io.sockets.sockets.values()) {
    const data = socket.data as { user?: { id?: string }; campaigns?: Set<string> };
    if (data.user?.id !== userId) continue;
    socket.join(`campaign:${campaignId}`);
    socket.join(campaignUserRoom(campaignId, userId));
    if (role === "gm") socket.join(`gm:${campaignId}`);
    else socket.leave(`gm:${campaignId}`);
    data.campaigns?.add(campaignId);
  }
  updateCampaignPresenceRole(app.io as unknown as TypedServer, campaignId, userId, role);
}

function broadcastJournalCreated(
  app: FastifyInstance,
  campaignId: string,
  entry: ReturnType<typeof serializeJournal>
): void {
  app.broadcastCampaign(campaignId, "journal:created", entry, entry.visible ? "all" : "gm");
}

function broadcastJournalUpdated(
  app: FastifyInstance,
  campaignId: string,
  entry: ReturnType<typeof serializeJournal>,
  wasVisible: boolean
): void {
  if (entry.visible) {
    app.broadcastCampaign(campaignId, "journal:updated", entry);
    return;
  }
  app.broadcastCampaign(campaignId, "journal:updated", entry, "gm");
  if (wasVisible) {
    app.broadcastCampaign(campaignId, "journal:deleted", { entryId: entry.id }, "players");
  }
}

function broadcastJournalDeleted(
  app: FastifyInstance,
  campaignId: string,
  entryId: string,
  wasVisible: boolean
): void {
  app.broadcastCampaign(campaignId, "journal:deleted", { entryId }, wasVisible ? "all" : "gm");
}

function joinRequestValidation(campaignId: string, character: CharacterRow | null) {
  if (!character) return [];
  try {
    const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    return computeCharacter(draft, contextForCampaign(campaignId, draft)).validation;
  } catch {
    return [];
  }
}

function joinRequestViews(campaignId: string) {
  return campaignJoinRequests(campaignId).map((request) => {
    const character = request.character_id ? getCharacter(request.character_id) : null;
    return serializeJoinRequest(request, joinRequestValidation(campaignId, character));
  });
}

/** Advance one campaign character and keep linked tokens in sync. */
function advanceCharacterLevel(
  app: FastifyInstance,
  campaign: CampaignRow,
  character: CharacterRow
) {
  let draft;
  try {
    draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
  } catch {
    return null;
  }
  if (draft.level >= 20) return null;
  const context = contextForCampaign(campaign.id, draft);
  const before = characterSummary(draft, context);
  draft.level += 1;
  const after = characterSummary(draft, contextForCampaign(campaign.id, draft));
  // A wounded character gains the new maximum's HP increase, not just a
  // higher cap that leaves them further below full.
  draft.play.hp = levelUpCurrentHp(draft.play.hp, before.hp, after.hp);
  const summary = characterSummary(draft, contextForCampaign(campaign.id, draft));
  db.prepare(
    "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
  ).run(JSON.stringify(draft), JSON.stringify(summary), now(), character.id);

  const linkedTokens = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE t.character_id = ? AND s.campaign_id = ?`
    )
    .all(character.id, campaign.id) as TokenRow[];
  for (const token of linkedTokens) {
    const nextHp = Math.min(draft.play.hp ?? summary.hp, summary.hp);
    db.prepare(
      "UPDATE tokens SET name = ?, hp_max = ?, hp_current = ?, ac = ?, updated_at = ? WHERE id = ?"
    ).run(draft.name, summary.hp, nextHp, summary.ac, now(), token.id);
    const updatedToken = db.prepare("SELECT * FROM tokens WHERE id = ?").get(token.id) as TokenRow;
    tokenEventsFor(app, campaign.id).updated(serializeToken(updatedToken), Boolean(token.hidden));
  }

  app.broadcastCampaign(campaign.id, "character:updated", {
    characterId: character.id,
    summary,
    name: draft.name,
    data: draft,
    revision: Number(
      (
        db.prepare("SELECT revision FROM characters WHERE id = ?").get(character.id) as
          { revision: number } | undefined
      )?.revision ?? 0
    ),
  });
  return summary;
}

function campaignSessions(campaignId: string): CampaignSession[] {
  return (
    db
      .prepare(
        `SELECT * FROM campaign_sessions
         WHERE campaign_id = ?
         ORDER BY number ASC, started_at ASC`
      )
      .all(campaignId) as CampaignSessionRow[]
  ).map(serializeCampaignSession);
}

function broadcastCampaignSessions(app: FastifyInstance, campaignId: string): CampaignSession[] {
  const sessions = campaignSessions(campaignId);
  app.broadcastCampaign(campaignId, "sessions:updated", sessions);
  return sessions;
}

function refreshVariantSummaries(app: FastifyInstance, campaign: CampaignRow): void {
  const rows = db
    .prepare("SELECT * FROM characters WHERE campaign_id = ?")
    .all(campaign.id) as CharacterRow[];
  for (const character of rows) {
    let draft;
    try {
      draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    } catch {
      continue;
    }
    const summary = characterSummary(draft, contextForCampaign(campaign.id, draft));
    db.prepare(
      "UPDATE characters SET summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(JSON.stringify(summary), now(), character.id);
    const linkedTokens = db
      .prepare(
        `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
         WHERE t.character_id = ? AND s.campaign_id = ?`
      )
      .all(character.id, campaign.id) as TokenRow[];
    for (const token of linkedTokens) {
      const nextHp = Math.min(draft.play.hp ?? summary.hp, summary.hp);
      db.prepare(
        "UPDATE tokens SET hp_max = ?, hp_current = ?, ac = ?, updated_at = ? WHERE id = ?"
      ).run(summary.hp, nextHp, summary.ac, now(), token.id);
      const updatedToken = db
        .prepare("SELECT * FROM tokens WHERE id = ?")
        .get(token.id) as TokenRow;
      tokenEventsFor(app, campaign.id).updated(serializeToken(updatedToken), Boolean(token.hidden));
    }
    app.broadcastCampaign(campaign.id, "character:updated", {
      characterId: character.id,
      summary,
      name: draft.name,
      data: draft,
      revision: Number(
        (
          db.prepare("SELECT revision FROM characters WHERE id = ?").get(character.id) as
            { revision: number } | undefined
        )?.revision ?? 0
      ),
    });
  }
}

export async function registerCampaignRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/campaigns", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const rows = db
      .prepare(
        `SELECT c.*, u.display_name AS gm_name FROM campaigns c
         JOIN campaign_members m ON m.campaign_id = c.id
         JOIN users u ON u.id = c.gm_id
         WHERE m.user_id = ?
         ORDER BY COALESCE(c.last_played_at, c.updated_at) DESC`
      )
      .all(request.user.id) as (CampaignRow & { gm_name: string })[];
    return reply.send({
      campaigns: rows.map((row) => {
        const role = roleFor(row, request.user!.id) ?? "player";
        return {
          ...serializeCampaignSummary(row, role, campaignCounts(row), row.gm_name),
        };
      }),
    });
  });

  app.post("/api/campaigns", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = safeString(body.name, "", 80);
    if (name.length < 2) return reply.code(400).send({ error: "Give your campaign a name." });
    const description = sanitizeUserText(body.description, 2000);
    if (body.ruleset !== undefined && !isCampaignRuleset(body.ruleset)) {
      return reply.code(400).send({ error: "Choose a valid campaign ruleset." });
    }
    const ruleset = isCampaignRuleset(body.ruleset) ? body.ruleset : "core";
    if (
      body.sourcePacks !== undefined &&
      (!Array.isArray(body.sourcePacks) || !body.sourcePacks.every(isCampaignSourcePack))
    ) {
      return reply.code(400).send({ error: "Choose valid campaign source packs." });
    }
    const sourcePacks = normalizeCampaignSourcePacks(body.sourcePacks);
    let code = inviteCode();
    for (let attempt = 0; attempt < 10; attempt++) {
      const exists = db.prepare("SELECT id FROM campaigns WHERE invite_code = ?").get(code);
      if (!exists) break;
      code = inviteCode();
    }
    const id = newId("camp");
    const ts = now();
    const ownerId = request.user.id;
    transaction(() => {
      db.prepare(
        "INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, source_packs, created_at, updated_at, last_played_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(id, name, description, ownerId, code, ruleset, JSON.stringify(sourcePacks), ts, ts, ts);
      db.prepare(
        "UPDATE campaigns SET free_archetype = ?, automatic_bonus_progression = ? WHERE id = ?"
      ).run(
        body.freeArchetype === true ? 1 : 0,
        body.automaticBonusProgression === true ? 1 : 0,
        id
      );
      db.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, 'gm', ?, ?)"
      ).run(id, ownerId, ts, assignCampaignMemberColor(id));
      createDefaultScene(id, ownerId);
    });
    const row = getCampaign(id)!;
    logAudit({
      action: "campaign.create",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `${name} (${ruleset})`,
      request,
    });
    return reply.code(201).send({
      campaign: serializeCampaignSummary(row, "gm", campaignCounts(row), request.user.displayName),
    });
  });

  app.post(
    "/api/campaigns/import",
    { bodyLimit: campaignImportBodyLimit() },
    async (request, reply) => {
      if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
      const startedAt = Date.now();
      try {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const result = importCampaign(request.user.id, request.body, {
          linkMembers: body.linkMembers === true,
        });
        const durationMs = Date.now() - startedAt;
        const row = getCampaign(result.campaignId);
        if (!row)
          return reply.code(500).send({ error: "The imported campaign could not be opened." });
        logAudit({
          action: "campaign.import",
          actor: request.user,
          targetType: "campaign",
          targetId: result.campaignId,
          detail: `${row.name} (${result.stats.characters} characters, ${durationMs} ms)`,
          request,
        });
        request.log.info(
          { campaignId: result.campaignId, durationMs, ...result.stats },
          "campaign import completed"
        );
        if (durationMs >= 2_000) {
          request.log.warn(
            { campaignId: result.campaignId, durationMs },
            "campaign import held the server"
          );
        }
        return reply.code(201).send({
          campaign: serializeCampaignSummary(
            row,
            "gm",
            campaignCounts(row),
            request.user.displayName
          ),
          stats: result.stats,
        });
      } catch (error) {
        request.log.warn(
          { err: error, durationMs: Date.now() - startedAt },
          "campaign import failed"
        );
        return reply.code(400).send({
          error: error instanceof Error ? error.message : "That campaign could not be imported.",
        });
      }
    }
  );

  app.post("/api/campaigns/demo", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const existing = db
      .prepare("SELECT * FROM campaigns WHERE gm_id = ? AND name = ? LIMIT 1")
      .get(request.user.id, "The Sunken Vault (demo)") as CampaignRow | undefined;
    if (existing) {
      return reply.send({
        campaign: serializeCampaignSummary(
          existing,
          "gm",
          campaignCounts(existing),
          request.user.displayName
        ),
      });
    }
    try {
      const result = importCampaign(request.user.id, demoCampaign);
      const row = getCampaign(result.campaignId);
      if (!row) return reply.code(500).send({ error: "The demo campaign could not be opened." });
      logAudit({
        action: "campaign.demo",
        actor: request.user,
        targetType: "campaign",
        targetId: result.campaignId,
        detail: row.name,
        request,
      });
      return reply.code(201).send({
        campaign: serializeCampaignSummary(
          row,
          "gm",
          campaignCounts(row),
          request.user.displayName
        ),
      });
    } catch (error) {
      request.log.warn({ err: error }, "demo campaign creation failed");
      return reply.code(500).send({
        error: error instanceof Error ? error.message : "The demo campaign could not be created.",
      });
    }
  });

  app.post("/api/campaigns/join", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    const code = safeString(body.code, "", 80).trim().toUpperCase();
    if (!code) return reply.code(400).send({ error: "Enter an invite code." });

    // Allow the join form to receive a pasted invite link as well as a bare code.
    const normalizedCode = code.includes("/JOIN/")
      ? code.split("/JOIN/").pop()!.split(/[/?#]/)[0]
      : code;
    const row = db
      .prepare("SELECT * FROM campaigns WHERE UPPER(invite_code) = ?")
      .get(normalizedCode) as CampaignRow | undefined;
    if (!row) return reply.code(404).send({ error: "No campaign has that invite code." });

    const characterId = typeof body.characterId === "string" ? body.characterId : null;
    let character = characterId ? getCharacter(characterId) : null;
    if (characterId) {
      if (!character || character.user_id !== request.user.id) {
        return reply.code(403).send({ error: "You can only bring a character you own." });
      }
      if (character.campaign_id && character.campaign_id !== row.id) {
        return reply
          .code(409)
          .send({ error: "That character already belongs to another campaign." });
      }
    }

    let preparedData: string | null = null;
    let preparedSummary: string | null = null;
    if (character && character.campaign_id !== row.id) {
      try {
        const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
        const ruleset = normalizeCampaignRuleset(row.ruleset);
        draft.contentMode = rulesetContentMode(ruleset);
        draft.includeLegacy = rulesetIncludesLegacy(ruleset);
        const violations = characterContentViolations(
          draft,
          contextForCampaign(row.id, draft),
          rulesetContentMode(ruleset),
          rulesetIncludesLegacy(ruleset)
        );
        if (violations.length) {
          return reply
            .code(409)
            .send({ error: characterContentViolationMessage(violations, ruleset) });
        }
        preparedData = JSON.stringify(draft);
        preparedSummary = JSON.stringify(
          characterSummary(draft, contextForCampaign(row.id, draft))
        );
      } catch {
        // Keep the existing draft if it is malformed; the builder will normalize it.
      }
    }

    const existing = getMembership(row.id, request.user.id);
    if (!existing) {
      db.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, 'player', ?, ?)"
      ).run(row.id, request.user.id, now(), assignCampaignMemberColor(row.id));
    }
    const role = roleFor(getCampaign(row.id)!, request.user.id) ?? "player";
    // A join can come from an already-open tab. Put its sockets in the campaign
    // room now so the new member's own client sees the membership broadcast.
    syncUserCampaignRooms(app, row.id, request.user.id, role);

    let serializedCharacter = null as ReturnType<typeof serializeCharacter> | null;
    if (character && character.campaign_id !== row.id) {
      const data = preparedData ?? character.data;
      db.prepare(
        "UPDATE characters SET campaign_id = ?, data = ?, summary = COALESCE(?, summary), updated_at = ? WHERE id = ?"
      ).run(row.id, data, preparedSummary, now(), character.id);
      character = getCharacter(character.id);
      serializedCharacter = character
        ? serializeCharacter(character, request.user.displayName, { canEdit: true, canView: true })
        : null;
      if (serializedCharacter) {
        app.broadcastCampaign(row.id, "character:created", {
          character: { ...serializedCharacter, permissions: undefined },
        });
      }
    }

    touchCampaign(row.id);

    if (!existing) {
      logAudit({
        action: "campaign.join",
        actor: request.user,
        targetType: "campaign",
        targetId: row.id,
        detail: row.name,
        request,
      });
    }

    const updatedCampaign = getCampaign(row.id)!;
    broadcastCampaignSummary(app, updatedCampaign);
    return reply.send({
      campaign: serializeCampaignSummary(
        updatedCampaign,
        role,
        campaignCounts(updatedCampaign),
        getUser(updatedCampaign.gm_id)?.display_name ?? ""
      ),
      character: serializedCharacter,
    });
  });

  app.get("/api/campaigns/:id/join-requests", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const campaign = getCampaign(id);
    if (!campaign) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(campaign, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can review join requests." });
    }
    return reply.send({ requests: joinRequestViews(id) });
  });

  app.post("/api/campaigns/:id/join-requests/:requestId/approve", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, requestId } = request.params as { id: string; requestId: string };
    const campaign = getCampaign(id);
    if (!campaign) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(campaign, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can approve join requests." });
    }
    const joinRequest = getJoinRequest(requestId);
    if (!joinRequest || joinRequest.campaign_id !== id) {
      return reply.code(404).send({ error: "Join request not found." });
    }
    if (joinRequest.status !== "pending") {
      return reply.code(409).send({ error: "That join request has already been resolved." });
    }
    const character = joinRequest.character_id ? getCharacter(joinRequest.character_id) : null;
    if (!character || character.user_id !== joinRequest.user_id) {
      return reply.code(409).send({
        error: "That character is no longer available. Decline the request instead.",
      });
    }
    if (character.campaign_id && character.campaign_id !== id) {
      return reply.code(409).send({ error: "That character already belongs to another campaign." });
    }

    let preparedData: string | null = null;
    try {
      const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
      const ruleset = normalizeCampaignRuleset(campaign.ruleset);
      draft.contentMode = rulesetContentMode(ruleset);
      draft.includeLegacy = rulesetIncludesLegacy(ruleset);
      const violations = characterContentViolations(
        draft,
        contextForCampaign(id, draft),
        rulesetContentMode(ruleset),
        rulesetIncludesLegacy(ruleset)
      );
      if (violations.length) {
        return reply
          .code(409)
          .send({ error: characterContentViolationMessage(violations, ruleset) });
      }
      preparedData = JSON.stringify(draft);
    } catch {
      // Keep the imported draft if it cannot be normalized.
    }

    const ts = now();
    if (!getMembership(id, joinRequest.user_id)) {
      db.prepare(
        "INSERT OR IGNORE INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, 'player', ?, ?)"
      ).run(id, joinRequest.user_id, ts, assignCampaignMemberColor(id));
    }

    const data = preparedData ?? character.data;
    let summary = parseJson(character.summary, null) as ReturnType<typeof characterSummary> | null;
    try {
      const draft = normalizeCharacterDraft(JSON.parse(data), character.name);
      summary = characterSummary(draft, contextForCampaign(id, draft));
    } catch {
      // Keep the imported summary if normalization fails.
    }
    db.prepare(
      "UPDATE characters SET campaign_id = ?, data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
    ).run(id, data, summary === null ? null : JSON.stringify(summary), ts, character.id);
    db.prepare(
      "UPDATE campaign_join_requests SET status = 'approved', resolved_at = ?, resolved_by = ? WHERE id = ?"
    ).run(ts, request.user.id, joinRequest.id);

    touchCampaign(id);
    const updated = getCharacter(character.id);
    const player = getUser(joinRequest.user_id);
    const serialized = updated
      ? serializeCharacter(updated, player?.display_name ?? "", {
          canEdit: true,
          canView: true,
          canAdvance: false,
        })
      : null;
    if (serialized) {
      app.broadcastCampaign(id, "character:created", {
        character: { ...serialized, permissions: undefined },
      });
    }
    app.broadcastCampaign(
      id,
      "join-request:updated",
      { requestId: joinRequest.id, status: "approved" },
      "gm"
    );
    app.io
      .to(userRoom(joinRequest.user_id))
      .emit("join-request:updated", { requestId: joinRequest.id, status: "approved" });
    broadcastCampaignSummary(app, campaign);
    logAudit({
      action: "campaign.join_request.approve",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `${character.name} (${player?.display_name ?? "player"})`,
      request,
    });
    return reply.send({
      requestId: joinRequest.id,
      status: "approved",
      character: serialized,
    });
  });

  app.post("/api/campaigns/:id/join-requests/:requestId/decline", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, requestId } = request.params as { id: string; requestId: string };
    const campaign = getCampaign(id);
    if (!campaign) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(campaign, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can decline join requests." });
    }
    const joinRequest = getJoinRequest(requestId);
    if (!joinRequest || joinRequest.campaign_id !== id) {
      return reply.code(404).send({ error: "Join request not found." });
    }
    if (joinRequest.status !== "pending") {
      return reply.code(409).send({ error: "That join request has already been resolved." });
    }
    const character = joinRequest.character_id ? getCharacter(joinRequest.character_id) : null;
    db.prepare(
      "UPDATE campaign_join_requests SET status = 'declined', resolved_at = ?, resolved_by = ? WHERE id = ?"
    ).run(now(), request.user.id, joinRequest.id);
    app.broadcastCampaign(
      id,
      "join-request:updated",
      { requestId: joinRequest.id, status: "declined" },
      "gm"
    );
    app.io
      .to(userRoom(joinRequest.user_id))
      .emit("join-request:updated", { requestId: joinRequest.id, status: "declined" });
    broadcastCampaignSummary(app, campaign);
    logAudit({
      action: "campaign.join_request.decline",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: character?.name ?? "Character",
      request,
    });
    return reply.send({ requestId: joinRequest.id, status: "declined" });
  });

  app.delete("/api/campaigns/:id/join-requests/mine", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    if (!getCampaign(id)) return reply.code(404).send({ error: "Campaign not found." });
    const existing = getMembership(id, request.user.id);
    if (existing) {
      return reply.code(409).send({ error: "You are already a member of this campaign." });
    }
    const pending = db
      .prepare(
        "SELECT id FROM campaign_join_requests WHERE campaign_id = ? AND user_id = ? AND status = 'pending'"
      )
      .get(id, request.user.id) as { id: string } | undefined;
    if (!pending) {
      return reply.code(404).send({ error: "You do not have a pending request." });
    }
    db.prepare(
      "DELETE FROM campaign_join_requests WHERE campaign_id = ? AND user_id = ? AND status = 'pending'"
    ).run(id, request.user.id);
    app.broadcastCampaign(
      id,
      "join-request:updated",
      { requestId: null, status: "withdrawn" },
      "gm"
    );
    app.io
      .to(userRoom(request.user.id))
      .emit("join-request:updated", { requestId: pending.id, status: "withdrawn" });
    logAudit({
      action: "campaign.join_request.withdraw",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: "join request withdrawn",
      request,
    });
    return reply.send({ ok: true });
  });

  app.get("/api/campaigns/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    const role = roleFor(row, request.user.id);
    if (!role) return reply.code(403).send({ error: "You're not a member of that campaign." });
    const gm = getUser(row.gm_id);
    const members = campaignMembers(id).map((member) =>
      serializeMember(member, member.role, member.joined_at)
    );
    const characters = campaignCharacters(id).map((character) =>
      serializeCharacter(character, character.owner_name, {
        canEdit: canEditCharacter(character, request.user!.id),
        canView: true,
      })
    );
    return reply.send({
      campaign: serializeCampaignSummary(row, role, campaignCounts(row), gm?.display_name ?? ""),
      members,
      characters,
      joinRequests: role === "gm" ? joinRequestViews(id) : [],
      sessions: campaignSessions(id),
      schedule: serializeCampaignSchedule(id),
    });
  });

  app.get("/api/campaigns/:id/export", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can export the campaign." });
    }

    const members = campaignMembers(id).map((member) =>
      serializeMember(member, member.role, member.joined_at)
    );
    const characters = campaignCharacters(id).map((character) =>
      serializeCharacter(character, character.owner_name, { canEdit: true, canView: true })
    );
    const scenes = (
      db
        .prepare(
          "SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC"
        )
        .all(id) as SceneRow[]
    ).map(serializeScene);
    const tokens = (
      db
        .prepare(
          `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
           WHERE s.campaign_id = ? ORDER BY t.sort_order ASC, t.created_at ASC`
        )
        .all(id) as TokenRow[]
    ).map((token) => serializeArchivedToken(token));
    const messages = (
      db
        .prepare("SELECT * FROM messages WHERE campaign_id = ? ORDER BY created_at ASC")
        .all(id) as MessageRow[]
    ).map(serializeMessage);
    const journal = (
      db
        .prepare(
          `SELECT j.*, u.display_name AS author_name FROM journal_entries j
           LEFT JOIN users u ON u.id = j.created_by
           WHERE j.campaign_id = ? ORDER BY j.created_at ASC`
        )
        .all(id) as (JournalRow & { author_name: string | null })[]
    ).map(serializeJournal);
    const encounters = (
      db
        .prepare(
          "SELECT * FROM encounters WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC"
        )
        .all(id) as EncounterRow[]
    ).map(serializeEncounter);
    const sessionZeroRow = db
      .prepare("SELECT * FROM campaign_session_zero WHERE campaign_id = ?")
      .get(id) as CampaignSessionZeroRow | undefined;
    const sessionZero = serializeCampaignSessionZero(sessionZeroRow ?? null, id, true);
    const npcs = (
      db
        .prepare(
          "SELECT * FROM campaign_npcs WHERE campaign_id = ? ORDER BY sort_order ASC, name ASC"
        )
        .all(id) as CampaignNpcRow[]
    ).map((row) => serializeCampaignNpc(row));
    const factions = (
      db
        .prepare(
          "SELECT * FROM campaign_factions WHERE campaign_id = ? ORDER BY sort_order ASC, name ASC"
        )
        .all(id) as CampaignFactionRow[]
    ).map((row) => serializeCampaignFaction(row));
    const knowledge = (
      db
        .prepare(
          "SELECT * FROM campaign_knowledge WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC"
        )
        .all(id) as CampaignKnowledgeRow[]
    ).map(serializeCampaignKnowledge);
    const chapters = (
      db
        .prepare(
          "SELECT * FROM campaign_chapters WHERE campaign_id = ? ORDER BY sort_order ASC, level_start ASC, created_at ASC"
        )
        .all(id) as CampaignChapterRow[]
    ).map((chapter) => serializeCampaignChapter(chapter));
    const sessions = campaignSessions(id);
    const audioTracks = (
      db
        .prepare(
          "SELECT * FROM campaign_audio_tracks WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC"
        )
        .all(id) as AudioTrackRow[]
    ).map(serializeAudioTrack);
    const state = db.prepare("SELECT * FROM campaign_state WHERE campaign_id = ?").get(id) as
      | { active_scene_id: string | null; initiative: string; round: number; turn_index: number }
      | undefined;
    const assets = collectUploadUrls({
      scenes,
      tokens,
      characters,
      journal,
      npcs,
      audioTracks,
    });

    const payload: Record<string, unknown> = {
      format: "runehall-campaign",
      version: 1,
      exportedAt: new Date().toISOString(),
      compendium: {
        generatedAt: compendiumManifest.generatedAt ?? null,
        sourceCommit: compendiumManifest.sourceCommit ?? null,
      },
      campaign: serializeCampaignSummary(
        row,
        "gm",
        campaignCounts(row),
        getUser(row.gm_id)?.display_name ?? ""
      ),
      members,
      characters,
      scenes,
      tokens,
      encounters,
      sessionZero,
      npcs,
      factions,
      knowledge,
      chapters,
      sessions,
      schedule: serializeCampaignSchedule(id),
      messages,
      journal,
      audioTracks,
      assets,
      state: {
        activeSceneId: state?.active_scene_id ?? null,
        initiative: serializeInitiative(parseJson(state?.initiative, [])),
        round: state?.round ?? 1,
        turnIndex: state?.turn_index ?? 0,
      },
      note: "Image and audio files are referenced by URL. Use `npm run backup` to archive the database and data/uploads together. Private player notes are never included in campaign exports.",
    };
    const selfContained =
      (request.query as { selfContained?: string } | undefined)?.selfContained === "1";
    if (selfContained) {
      const allowedExtensions = new Set([
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".gif",
        ".avif",
        ".mp3",
        ".ogg",
        ".wav",
        ".m4a",
        ".webm",
      ]);
      const embeddedAssets: Record<string, string> = {};
      const referencedUploads = new Set<string>();
      for (const match of JSON.stringify(payload).matchAll(/\/uploads\/([A-Za-z0-9._-]+)/g)) {
        referencedUploads.add(match[1]);
      }
      const memberIds = (
        db.prepare("SELECT user_id FROM campaign_members WHERE campaign_id = ?").all(id) as {
          user_id: string;
        }[]
      ).map((member) => member.user_id);
      const ownedAssets = new Set(
        (
          db
            .prepare(
              `SELECT filename FROM uploaded_assets
               WHERE campaign_id = ?
                  OR (campaign_id IS NULL AND uploaded_by IN (${memberIds.map(() => "?").join(",") || "NULL"}))`
            )
            .all(id, ...memberIds) as { filename: string }[]
        ).map((row) => row.filename)
      );
      let totalBytes = 0;
      for (const filename of referencedUploads) {
        if (!ownedAssets.has(filename)) continue;
        if (!allowedExtensions.has(path.extname(filename).toLowerCase())) continue;
        const filePath = path.join(uploadsDir(), filename);
        if (!fs.existsSync(filePath)) continue;
        const data = fs.readFileSync(filePath);
        totalBytes += data.length;
        if (totalBytes > 50 * 1024 * 1024) {
          return reply.code(413).send({
            error:
              "This campaign's uploads exceed 50 MB. Use `npm run backup` for a full database and uploads archive.",
          });
        }
        embeddedAssets[`/uploads/${filename}`] = data.toString("base64");
      }
      payload.embeddedAssets = embeddedAssets;
      payload.note =
        "Self-contained export: uploaded images and audio are embedded as base64. Import this file to restore the campaign without the original uploads folder. Private player notes are never included.";
    }
    const safeName = row.name.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "campaign";
    const suffix = selfContained ? ".runehall.self-contained.json" : ".runehall.json";
    return reply
      .header("Content-Disposition", `attachment; filename="${safeName}${suffix}"`)
      .send(payload);
  });

  app.patch("/api/campaigns/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can change campaign settings." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = safeString(body.name, row.name, 80);
    const description =
      body.description === undefined ? row.description : sanitizeUserText(body.description, 2000);
    if (body.ruleset !== undefined && !isCampaignRuleset(body.ruleset)) {
      return reply.code(400).send({ error: "Choose a valid campaign ruleset." });
    }
    const ruleset =
      body.ruleset === undefined ? normalizeCampaignRuleset(row.ruleset) : body.ruleset;
    if (
      body.sourcePacks !== undefined &&
      (!Array.isArray(body.sourcePacks) || !body.sourcePacks.every(isCampaignSourcePack))
    ) {
      return reply.code(400).send({ error: "Choose valid campaign source packs." });
    }
    const previousSourcePacks = normalizeCampaignSourcePacks(parseJson(row.source_packs, []));
    const sourcePacks = normalizeCampaignSourcePacks(body.sourcePacks ?? previousSourcePacks);
    const contentChanged =
      ruleset !== normalizeCampaignRuleset(row.ruleset) ||
      JSON.stringify(sourcePacks) !== JSON.stringify(previousSourcePacks);
    const freeArchetype =
      body.freeArchetype === undefined ? Boolean(row.free_archetype) : body.freeArchetype === true;
    const automaticBonusProgression =
      body.automaticBonusProgression === undefined
        ? Boolean(row.automatic_bonus_progression)
        : body.automaticBonusProgression === true;
    const playerItemGrant =
      body.playerItemGrant === undefined
        ? Boolean(row.player_item_grant)
        : body.playerItemGrant === true;
    const mapLayersEnabled =
      body.mapLayersEnabled === undefined
        ? row.map_layers_enabled === undefined
          ? true
          : Boolean(row.map_layers_enabled)
        : body.mapLayersEnabled === true;
    const mapLayers =
      body.mapLayers === undefined
        ? normalizeMapLayers(parseJson(row.map_layers, SIMPLE_MAP_LAYERS), SIMPLE_MAP_LAYERS)
        : normalizeMapLayers(body.mapLayers, SIMPLE_MAP_LAYERS);
    const variantsChanged =
      freeArchetype !== Boolean(row.free_archetype) ||
      automaticBonusProgression !== Boolean(row.automatic_bonus_progression);
    const previousMapLayersEnabled =
      row.map_layers_enabled === undefined ? true : Boolean(row.map_layers_enabled);
    const previousMapLayers = normalizeMapLayers(
      parseJson(row.map_layers, SIMPLE_MAP_LAYERS),
      SIMPLE_MAP_LAYERS
    );
    const mapLayersChanged =
      mapLayersEnabled !== previousMapLayersEnabled ||
      JSON.stringify(mapLayers) !== JSON.stringify(previousMapLayers);
    const beforeMapStates = mapLayersChanged ? loadCampaignSceneStates(id) : [];
    db.prepare(
      "UPDATE campaigns SET name = ?, description = ?, ruleset = ?, source_packs = ?, free_archetype = ?, automatic_bonus_progression = ?, player_item_grant = ?, map_layers_enabled = ?, map_layers = ?, updated_at = ? WHERE id = ?"
    ).run(
      name,
      description,
      ruleset,
      JSON.stringify(sourcePacks),
      freeArchetype ? 1 : 0,
      automaticBonusProgression ? 1 : 0,
      playerItemGrant ? 1 : 0,
      mapLayersEnabled ? 1 : 0,
      JSON.stringify(mapLayers),
      now(),
      id
    );
    if (contentChanged) {
      const contentMode = rulesetContentMode(ruleset);
      const legacyAllowed = rulesetIncludesLegacy(ruleset);
      const characterRows = db
        .prepare("SELECT * FROM characters WHERE campaign_id = ?")
        .all(id) as CharacterRow[];
      for (const character of characterRows) {
        let draft: CharacterDraft;
        let summary: CharacterSummary;
        try {
          draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
          draft.contentMode = contentMode;
          draft.includeLegacy = legacyAllowed;
          const context = contextForCampaign(id, draft);
          const violations = characterContentViolations(draft, context, contentMode, legacyAllowed);
          const computed = characterSummary(draft, context);
          // Out-of-scope choices are preserved for the owner to repair, but
          // they count as validation errors in the recomputed summary.
          summary = {
            ...computed,
            validationErrors: (computed.validationErrors ?? 0) + violations.length,
          };
        } catch {
          // Keep an unreadable draft untouched; its owner can repair it in the builder.
          continue;
        }
        db.prepare(
          "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
        ).run(JSON.stringify(draft), JSON.stringify(summary), now(), character.id);
        const linkedTokens = db
          .prepare(
            `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
             WHERE t.character_id = ? AND s.campaign_id = ?`
          )
          .all(character.id, id) as TokenRow[];
        for (const token of linkedTokens) {
          const nextHp = Math.min(draft.play.hp ?? summary.hp, summary.hp);
          db.prepare(
            "UPDATE tokens SET name = ?, hp_max = ?, hp_current = ?, ac = ?, updated_at = ? WHERE id = ?"
          ).run(draft.name, summary.hp, nextHp, summary.ac, now(), token.id);
          const refreshed = db.prepare("SELECT * FROM tokens WHERE id = ?").get(token.id) as
            TokenRow | undefined;
          if (refreshed) {
            tokenEventsFor(app, id).updated(serializeToken(refreshed), Boolean(refreshed.hidden));
          }
        }
        app.broadcastCampaign(id, "character:updated", {
          characterId: character.id,
          summary,
          name: draft.name,
          data: draft,
          revision: Number(
            (
              db.prepare("SELECT revision FROM characters WHERE id = ?").get(character.id) as
                { revision: number } | undefined
            )?.revision ?? character.revision
          ),
        });
      }
    }
    if (mapLayersChanged) {
      const afterMapStates = loadCampaignSceneStates(id);
      const afterById = new Map(afterMapStates.map((state) => [state.scene.id, state]));
      for (const beforeState of beforeMapStates) {
        const afterState = afterById.get(beforeState.scene.id);
        if (afterState) {
          emitSceneTokenChanges(app.io as unknown as TypedServer, id, beforeState, afterState);
        }
      }
      broadcastCampaignInitiative(app.io as unknown as TypedServer, id);
    }
    const updated = getCampaign(id)!;
    if (variantsChanged && !contentChanged) refreshVariantSummaries(app, updated);
    broadcastCampaignSummary(app, updated);
    logAudit({
      action: "campaign.update",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `${name} (${ruleset}; free archetype ${
        freeArchetype ? "on" : "off"
      }; automatic bonus progression ${automaticBonusProgression ? "on" : "off"}; player gear grant ${
        playerItemGrant ? "on" : "off"
      }; advanced map layers ${mapLayersEnabled ? "on" : "off"})`,
      request,
    });
    return reply.send({
      campaign: serializeCampaignSummary(updated, "gm", campaignCounts(updated)),
    });
  });

  app.delete("/api/campaigns/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can delete the campaign." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const confirmName = safeString(body.confirmName, "", 80).trim();
    if (confirmName !== row.name) {
      return reply.code(400).send({
        error: `Type the campaign name "${row.name}" exactly to confirm permanent deletion.`,
      });
    }
    const campaignAssets = (
      db.prepare("SELECT filename FROM uploaded_assets WHERE campaign_id = ?").all(id) as {
        filename: string;
      }[]
    ).map((asset) => asset.filename);
    app.broadcastCampaign(id, "campaign:deleted", { campaignId: id });
    db.prepare("DELETE FROM campaigns WHERE id = ?").run(id);
    clearUndoOffer(app, id);
    if (campaignAssets.length) {
      const references = globalAssetReferences();
      for (const filename of campaignAssets) {
        if (references.has(filename)) continue;
        // Delete the row before the file so a crash leaves an orphan file for
        // cleanup-assets, not a library entry pointing at a missing file.
        db.prepare("DELETE FROM uploaded_assets WHERE filename = ?").run(filename);
        try {
          fs.rmSync(path.join(uploadsDir(), filename), { force: true });
        } catch (error) {
          request.log.warn({ err: error, filename }, "could not remove campaign upload");
        }
      }
    }
    logAudit({
      action: "campaign.delete",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: row.name,
      request,
    });
    return reply.send({ ok: true });
  });

  app.post("/api/campaigns/:id/transfer", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can transfer the campaign." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const targetId = safeString(body.userId, "", 120);
    if (!targetId) return reply.code(400).send({ error: "Choose a campaign member." });
    if (targetId === row.gm_id) {
      return reply.code(400).send({ error: "That member is already the GM." });
    }
    const membership = getMembership(id, targetId);
    if (!membership) {
      return reply
        .code(400)
        .send({ error: "The new GM must already be a member of this campaign." });
    }
    const ts = now();
    transaction(() => {
      db.prepare("UPDATE campaigns SET gm_id = ?, updated_at = ? WHERE id = ?").run(
        targetId,
        ts,
        id
      );
      db.prepare(
        "UPDATE campaign_members SET role = 'player' WHERE campaign_id = ? AND user_id = ?"
      ).run(id, row.gm_id);
      db.prepare(
        "UPDATE campaign_members SET role = 'gm' WHERE campaign_id = ? AND user_id = ?"
      ).run(id, targetId);
    });
    // Role rooms are joined at socket connect time, so swap them immediately
    // rather than waiting for either GM to reconnect.
    syncUserCampaignRooms(app, id, row.gm_id, "player");
    syncUserCampaignRooms(app, id, targetId, "gm");
    touchCampaign(id);
    logAudit({
      action: "campaign.transfer",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `Transferred GM from ${getUser(row.gm_id)?.display_name ?? row.gm_id} to ${getUser(targetId)?.display_name ?? targetId}`,
      request,
    });
    broadcastCampaignSummary(app, getCampaign(id)!);
    const updatedCampaign = getCampaign(id)!;
    return reply.send({
      campaign: serializeCampaignSummary(
        updatedCampaign,
        "gm",
        campaignCounts(updatedCampaign),
        getUser(updatedCampaign.gm_id)?.display_name ?? ""
      ),
    });
  });

  app.post("/api/campaigns/:id/leave", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!getMembership(id, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    if (row.gm_id === request.user.id) {
      return reply
        .code(400)
        .send({ error: "The GM can't leave the campaign. Transfer or delete it instead." });
    }
    db.prepare("DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?").run(
      id,
      request.user.id
    );
    db.prepare(
      "DELETE FROM campaign_join_requests WHERE campaign_id = ? AND user_id = ? AND status = 'pending'"
    ).run(id, request.user.id);
    unassignCampaignCharacters(app, id, request.user.id);
    ejectUserSockets(app, id, request.user.id);
    broadcastCampaignSummary(app, getCampaign(id) ?? row);
    touchCampaign(id);
    return reply.send({ ok: true });
  });

  app.delete("/api/campaigns/:id/members/:userId", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, userId } = request.params as { id: string; userId: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can remove members." });
    }
    if (userId === row.gm_id) return reply.code(400).send({ error: "The GM can't be removed." });
    db.prepare("DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?").run(
      id,
      userId
    );
    db.prepare(
      "DELETE FROM campaign_join_requests WHERE campaign_id = ? AND user_id = ? AND status = 'pending'"
    ).run(id, userId);
    unassignCampaignCharacters(app, id, userId);
    ejectUserSockets(app, id, userId, true);
    // The removed player should not be able to reuse the old invite code.
    let code = inviteCode();
    for (let attempt = 0; attempt < 10; attempt++) {
      if (!db.prepare("SELECT id FROM campaigns WHERE invite_code = ?").get(code)) break;
      code = inviteCode();
    }
    db.prepare("UPDATE campaigns SET invite_code = ?, updated_at = ? WHERE id = ?").run(
      code,
      now(),
      id
    );
    broadcastCampaignSummary(app, getCampaign(id)!);
    touchCampaign(id);
    logAudit({
      action: "campaign.member_remove",
      actor: request.user,
      targetType: "campaign_member",
      targetId: userId,
      detail: `${row.name} / ${userId}`,
      request,
    });
    return reply.send({ ok: true, inviteCode: code });
  });

  app.post("/api/campaigns/:id/regenerate-code", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can change the invite code." });
    }
    let code = inviteCode();
    for (let attempt = 0; attempt < 10; attempt++) {
      if (!db.prepare("SELECT id FROM campaigns WHERE invite_code = ?").get(code)) break;
      code = inviteCode();
    }
    db.prepare("UPDATE campaigns SET invite_code = ?, updated_at = ? WHERE id = ?").run(
      code,
      now(),
      id
    );
    const updated = getCampaign(id)!;
    broadcastCampaignSummary(app, updated);
    touchCampaign(id);
    logAudit({
      action: "campaign.invite_regenerate",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: "invite code regenerated",
      request,
    });
    return reply.send({
      inviteCode: code,
      campaign: serializeCampaignSummary(
        updated,
        "gm",
        campaignCounts(updated),
        getUser(updated.gm_id)?.display_name ?? ""
      ),
    });
  });

  app.get("/api/campaigns/:id/sessions", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!roleFor(row, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    return reply.send({ sessions: campaignSessions(id) });
  });

  /**
   * The GM starts a session. This is the table's session boundary: it creates
   * the log entry and restores the PF2e start-of-session Hero Point.
   */
  app.post("/api/campaigns/:id/sessions/start", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can start a session." });
    }
    const active = db
      .prepare("SELECT * FROM campaign_sessions WHERE campaign_id = ? AND status = 'active'")
      .get(id) as CampaignSessionRow | undefined;
    if (active) {
      return reply.code(409).send({ error: "A session is already running. End it first." });
    }

    const ts = now();
    const sessionId = newId("sess");
    const next = db
      .prepare(
        "SELECT COALESCE(MAX(number), 0) + 1 AS number FROM campaign_sessions WHERE campaign_id = ?"
      )
      .get(id) as { number: number };
    const number = Math.max(1, Math.round(next.number));
    const characterRows = campaignCharacters(id);
    const updates: { row: CharacterRow; draft: CharacterDraft; summary: CharacterSummary }[] = [];
    transaction(() => {
      db.prepare(
        `INSERT INTO campaign_sessions
         (id, campaign_id, number, title, summary, status, started_at, ended_at, started_by, ended_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, '', 'active', ?, NULL, ?, NULL, ?, ?)`
      ).run(sessionId, id, number, `Session ${number}`, ts, request.user!.id, ts, ts);
      for (const character of characterRows) {
        let draft;
        try {
          draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
        } catch {
          continue;
        }
        if (draft.play.heroPoints === 1) continue;
        draft.play.heroPoints = resetHeroPoints();
        const summary = characterSummary(draft, contextForCampaign(id, draft));
        db.prepare(
          "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
        ).run(JSON.stringify(draft), JSON.stringify(summary), ts, character.id);
        updates.push({ row: character, draft, summary });
      }
      touchCampaign(id);
    });

    for (const update of updates) {
      app.broadcastCampaign(id, "character:updated", {
        characterId: update.row.id,
        summary: update.summary,
        name: update.draft.name,
        data: update.draft,
        revision: Number(
          (
            db.prepare("SELECT revision FROM characters WHERE id = ?").get(update.row.id) as
              { revision: number } | undefined
          )?.revision ?? 0
        ),
      });
    }
    const session = serializeCampaignSession(
      db
        .prepare("SELECT * FROM campaign_sessions WHERE id = ?")
        .get(sessionId) as CampaignSessionRow
    );
    const sessions = broadcastCampaignSessions(app, id);
    broadcastCampaignSummary(app, getCampaign(id)!);
    logAudit({
      action: "campaign.session_start",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `Session ${number} started; reset Hero Points for ${updates.length} characters`,
      request,
    });
    return reply.code(201).send({
      session,
      sessions,
      characters: campaignCharacters(id).map((character) =>
        serializeCharacter(character, character.owner_name, { canEdit: true, canView: true })
      ),
    });
  });

  /** The GM ends the active session and records its log summary. */
  app.post("/api/campaigns/:id/sessions/end", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can end a session." });
    }
    const active = db
      .prepare("SELECT * FROM campaign_sessions WHERE campaign_id = ? AND status = 'active'")
      .get(id) as CampaignSessionRow | undefined;
    if (!active) {
      return reply.code(409).send({ error: "There is no active session to end." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const title = safeString(body.title, active.title || `Session ${active.number}`, 140);
    const summary = sanitizeUserText(body.summary, 20_000);
    const ts = now();
    db.prepare(
      `UPDATE campaign_sessions
       SET title = ?, summary = ?, status = 'ended', ended_at = ?, ended_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(title, summary, ts, request.user.id, ts, active.id);
    touchCampaign(id);
    const session = serializeCampaignSession(
      db
        .prepare("SELECT * FROM campaign_sessions WHERE id = ?")
        .get(active.id) as CampaignSessionRow
    );
    const sessions = broadcastCampaignSessions(app, id);
    broadcastCampaignSummary(app, getCampaign(id)!);
    logAudit({
      action: "campaign.session_end",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `Session ${active.number} ended${summary ? " with a summary" : ""}`,
      request,
    });
    return reply.send({ session, sessions });
  });

  /** Edit a session's log fields after the fact. */
  app.patch("/api/campaigns/:id/sessions/:sessionId", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, sessionId } = request.params as { id: string; sessionId: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can edit the session log." });
    }
    const existing = db
      .prepare("SELECT * FROM campaign_sessions WHERE id = ? AND campaign_id = ?")
      .get(sessionId, id) as CampaignSessionRow | undefined;
    if (!existing) return reply.code(404).send({ error: "Session not found." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    const title = safeString(body.title, existing.title, 140);
    const summary =
      body.summary === undefined ? existing.summary : sanitizeUserText(body.summary, 20_000);
    const ts = now();
    db.prepare(
      "UPDATE campaign_sessions SET title = ?, summary = ?, updated_at = ? WHERE id = ?"
    ).run(title, summary, ts, sessionId);
    const session = serializeCampaignSession(
      db
        .prepare("SELECT * FROM campaign_sessions WHERE id = ?")
        .get(sessionId) as CampaignSessionRow
    );
    const sessions = broadcastCampaignSessions(app, id);
    return reply.send({ session, sessions });
  });

  app.get("/api/campaigns/:id/schedule", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!roleFor(row, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    return reply.send({ schedule: serializeCampaignSchedule(id) });
  });

  app.put("/api/campaigns/:id/schedule", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can schedule the next session." });
    }
    const normalized = normalizeScheduleInput(request.body);
    const ts = now();
    db.prepare(
      `INSERT INTO campaign_schedule
         (campaign_id, next_session_at, duration_minutes, note, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(campaign_id) DO UPDATE SET
         next_session_at = excluded.next_session_at,
         duration_minutes = excluded.duration_minutes,
         note = excluded.note,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`
    ).run(
      id,
      normalized.nextSessionAt,
      normalized.durationMinutes,
      normalized.note,
      ts,
      request.user.id
    );
    touchCampaign(id);
    logAudit({
      action: "campaign.schedule_update",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: normalized.nextSessionAt
        ? `Next session ${new Date(normalized.nextSessionAt).toISOString()}`
        : "Next session cleared",
      request,
    });
    const schedule = broadcastCampaignSchedule(app, id);
    return reply.send({ schedule });
  });

  app.put("/api/campaigns/:id/schedule/rsvp", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!roleFor(row, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (status === null || status === "clear" || status === undefined) {
      db.prepare("DELETE FROM campaign_schedule_rsvps WHERE campaign_id = ? AND user_id = ?").run(
        id,
        request.user.id
      );
    } else if (isRsvpStatus(status)) {
      db.prepare(
        `INSERT INTO campaign_schedule_rsvps (campaign_id, user_id, status, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(campaign_id, user_id) DO UPDATE SET
           status = excluded.status,
           updated_at = excluded.updated_at`
      ).run(id, request.user.id, status, now());
    } else {
      return reply.code(400).send({ error: "Choose yes, maybe, or no." });
    }
    const schedule = broadcastCampaignSchedule(app, id);
    return reply.send({ schedule });
  });

  app.get("/api/campaigns/:id/schedule.ics", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!roleFor(row, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    const schedule = serializeCampaignSchedule(id);
    if (!schedule.nextSessionAt) {
      return reply.code(404).send({ error: "No next session is scheduled." });
    }
    const ics = buildNextSessionIcs({
      campaignId: id,
      campaignName: row.name,
      campaignDescription: row.description,
      nextSessionAt: schedule.nextSessionAt,
      durationMinutes: schedule.durationMinutes,
      note: schedule.note,
    });
    return reply
      .header("Content-Type", "text/calendar; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="next-session.ics"')
      .send(ics);
  });

  app.get("/api/campaigns/:id/recap", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (!roleFor(row, request.user.id)) {
      return reply.code(403).send({ error: "You're not a member of that campaign." });
    }
    const recap = buildCampaignRecap({
      campaignName: row.name,
      campaignDescription: row.description,
      schedule: serializeCampaignSchedule(id),
      sessions: campaignSessions(id),
    });
    return reply
      .header("Content-Type", "text/markdown; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename="${row.name.replace(/[^a-z0-9-_ ]/gi, "").trim() || "campaign"}-recap.md"`
      )
      .send(recap);
  });

  app.post("/api/campaigns/:id/level-up", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can advance characters." });
    }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const characterId = typeof body.characterId === "string" ? body.characterId : null;
    const characterRows = characterId
      ? (db
          .prepare("SELECT * FROM characters WHERE campaign_id = ? AND id = ?")
          .all(id, characterId) as CharacterRow[])
      : (db.prepare("SELECT * FROM characters WHERE campaign_id = ?").all(id) as CharacterRow[]);
    if (!characterRows.length) {
      return reply.code(characterId ? 404 : 400).send({
        error: characterId
          ? "That character is not in this campaign."
          : "There are no characters in this campaign yet.",
      });
    }

    let leveled = 0;
    let atMaxLevel = 0;
    let skipped = 0;
    for (const character of characterRows) {
      const summary = advanceCharacterLevel(app, row, character);
      if (summary) {
        leveled += 1;
        continue;
      }
      try {
        const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
        if (draft.level >= 20) atMaxLevel += 1;
        else skipped += 1;
      } catch {
        skipped += 1;
      }
    }

    touchCampaign(id);
    const afterRevisions = new Map(
      (
        db.prepare("SELECT id, revision FROM characters WHERE campaign_id = ?").all(id) as {
          id: string;
          revision: number;
        }[]
      ).map((entry) => [entry.id, entry.revision])
    );
    const undo = characterUndoSnapshot(
      characterRows,
      afterRevisions,
      characterId ? "level grant" : "party level grant"
    );
    if (undo) offerUndo(app, id, undo);
    const characters = campaignCharacters(id).map((character) =>
      serializeCharacter(character, character.owner_name, {
        canEdit: true,
        canView: true,
      })
    );
    logAudit({
      action: "campaign.level_up",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: characterId
        ? `${characterRows[0]?.name ?? "Character"}: ${leveled ? "advanced" : atMaxLevel ? "at max level" : "skipped"}`
        : `${leveled} advanced, ${atMaxLevel} at max, ${skipped} skipped`,
      request,
    });
    return reply.send({ leveled, atMaxLevel, skipped, characters });
  });

  /**
   * The GM's between-session reset. This applies the same rules as the sheet's
   * Long rest to every character, then advances the world date by one day so
   * daily resources and downtime stay in step.
   */
  app.post("/api/campaigns/:id/long-rest", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const row = getCampaign(id);
    if (!row) return reply.code(404).send({ error: "Campaign not found." });
    if (roleFor(row, request.user.id) !== "gm") {
      return reply.code(403).send({ error: "Only the GM can rest the party." });
    }
    const characterRows = db
      .prepare("SELECT * FROM characters WHERE campaign_id = ?")
      .all(id) as CharacterRow[];
    if (!characterRows.length) {
      return reply.code(400).send({ error: "There are no characters in this campaign yet." });
    }

    let rested = 0;
    let skipped = 0;
    let healed = 0;
    let conditionsRemoved = 0;
    let conditionsReduced = 0;
    let slotsRestored = 0;
    let focusRestored = 0;
    let preparationsPending = 0;
    for (const character of characterRows) {
      let result: LongRestResult;
      let summary: CharacterSummary;
      try {
        const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
        const context = contextForCharacter(character, draft);
        result = applyLongRest(draft, computeCharacter(draft, context), {
          preparedCaster: isPreparedCasterClass(context.classData?.name),
        });
        summary = characterSummary(result.draft, contextForCharacter(character, result.draft));
      } catch {
        skipped += 1;
        continue;
      }
      db.prepare(
        "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
      ).run(JSON.stringify(result.draft), JSON.stringify(summary), now(), character.id);
      syncCharacterDraft(app, character, result.draft, summary);

      rested += 1;
      healed += result.summary.healed;
      conditionsRemoved += result.summary.removedConditions.length;
      conditionsReduced += result.summary.reducedConditions.length;
      slotsRestored += result.summary.slotsRestored;
      focusRestored += Math.max(0, result.summary.focusAfter - result.summary.focusBefore);
      if (summary.spellPreparationsPending) preparationsPending += 1;
    }

    touchCampaign(id);
    broadcastCampaignSummary(app, getCampaign(id)!);
    const afterRevisions = new Map(
      (
        db.prepare("SELECT id, revision FROM characters WHERE campaign_id = ?").all(id) as {
          id: string;
          revision: number;
        }[]
      ).map((entry) => [entry.id, entry.revision])
    );
    const undo = characterUndoSnapshot(characterRows, afterRevisions, "party long rest");
    if (undo) offerUndo(app, id, undo);
    const characters = campaignCharacters(id).map((character) =>
      serializeCharacter(character, character.owner_name, {
        canEdit: true,
        canView: true,
      })
    );
    logAudit({
      action: "campaign.long_rest",
      actor: request.user,
      targetType: "campaign",
      targetId: id,
      detail: `${rested} rested, ${healed} HP healed, ${conditionsRemoved} conditions removed, ${conditionsReduced} reduced, ${skipped} skipped`,
      request,
    });
    return reply.send({
      rested,
      skipped,
      healed,
      conditionsRemoved,
      conditionsReduced,
      slotsRestored,
      focusRestored,
      preparationsPending,
      characters,
    });
  });

  app.get("/api/campaigns/:id/journal", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const role = getMembership(id, request.user.id)?.role;
    if (!role) return reply.code(403).send({ error: "You're not a member of that campaign." });
    const rows = db
      .prepare(
        `SELECT j.*, u.display_name AS author_name FROM journal_entries j
         LEFT JOIN users u ON u.id = j.created_by
         WHERE j.campaign_id = ? ${role === "player" ? "AND j.visible = 1" : ""}
         ORDER BY j.updated_at DESC`
      )
      .all(id) as (import("../db").JournalRow & { author_name: string | null })[];
    return reply.send({ entries: rows.map(serializeJournal) });
  });

  app.post("/api/campaigns/:id/journal", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id } = request.params as { id: string };
    const role = getMembership(id, request.user.id)?.role;
    if (role !== "gm")
      return reply.code(403).send({ error: "Only the GM can write journal entries." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (body.kind !== undefined && !isJournalKind(body.kind)) {
      return reply.code(400).send({ error: "Choose a journal entry or a handout." });
    }
    const title = safeString(body.title, "Untitled entry", 140);
    const content = sanitizeUserText(body.content, 100_000);
    const visible = body.visible !== false;
    const kind = isJournalKind(body.kind) ? body.kind : "note";
    const attachments = normalizeJournalAttachments(body.attachments);
    const questStatus = kind === "handout" ? normalizeQuestStatus(body.questStatus) : "none";
    const entryId = newId("journal");
    const ts = now();
    db.prepare(
      `INSERT INTO journal_entries
        (id, campaign_id, title, content, visible, kind, attachments, quest_status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entryId,
      id,
      title,
      content,
      visible ? 1 : 0,
      kind,
      JSON.stringify(attachments),
      questStatus,
      request.user.id,
      ts,
      ts
    );
    const row = db
      .prepare(
        `SELECT j.*, u.display_name AS author_name FROM journal_entries j
         LEFT JOIN users u ON u.id = j.created_by WHERE j.id = ?`
      )
      .get(entryId) as import("../db").JournalRow & { author_name: string | null };
    touchCampaign(id);
    broadcastJournalCreated(app, id, serializeJournal(row));
    return reply.code(201).send({ entry: serializeJournal(row) });
  });

  app.put("/api/campaigns/:id/journal/:entryId", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, entryId } = request.params as { id: string; entryId: string };
    const role = getMembership(id, request.user.id)?.role;
    if (role !== "gm")
      return reply.code(403).send({ error: "Only the GM can edit journal entries." });
    const existing = db
      .prepare("SELECT * FROM journal_entries WHERE id = ? AND campaign_id = ?")
      .get(entryId, id) as import("../db").JournalRow | undefined;
    if (!existing) return reply.code(404).send({ error: "Journal entry not found." });
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (body.kind !== undefined && !isJournalKind(body.kind)) {
      return reply.code(400).send({ error: "Choose a journal entry or a handout." });
    }
    const title = safeString(body.title, existing.title, 140);
    const content =
      body.content === undefined ? existing.content : sanitizeUserText(body.content, 100_000);
    const visible = body.visible === undefined ? Boolean(existing.visible) : body.visible !== false;
    const kind =
      body.kind === undefined
        ? normalizeJournalKind(existing.kind)
        : normalizeJournalKind(body.kind);
    const attachments =
      body.attachments === undefined
        ? normalizeJournalAttachments(parseJson(existing.attachments, []))
        : normalizeJournalAttachments(body.attachments);
    const existingStatus = normalizeQuestStatus(existing.quest_status);
    const questStatus =
      kind === "handout"
        ? body.questStatus === undefined
          ? existingStatus
          : normalizeQuestStatus(body.questStatus)
        : "none";
    db.prepare(
      "UPDATE journal_entries SET title = ?, content = ?, visible = ?, kind = ?, attachments = ?, quest_status = ?, updated_at = ? WHERE id = ?"
    ).run(
      title,
      content,
      visible ? 1 : 0,
      kind,
      JSON.stringify(attachments),
      questStatus,
      now(),
      entryId
    );
    const row = db
      .prepare(
        `SELECT j.*, u.display_name AS author_name FROM journal_entries j
         LEFT JOIN users u ON u.id = j.created_by WHERE j.id = ?`
      )
      .get(entryId) as import("../db").JournalRow & { author_name: string | null };
    touchCampaign(id);
    broadcastJournalUpdated(app, id, serializeJournal(row), Boolean(existing.visible));
    return reply.send({ entry: serializeJournal(row) });
  });

  app.post("/api/campaigns/:id/journal/:entryId/duplicate", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, entryId } = request.params as { id: string; entryId: string };
    const role = getMembership(id, request.user.id)?.role;
    if (role !== "gm") {
      return reply.code(403).send({ error: "Only the GM can duplicate journal entries." });
    }
    const existing = db
      .prepare("SELECT * FROM journal_entries WHERE id = ? AND campaign_id = ?")
      .get(entryId, id) as JournalRow | undefined;
    if (!existing) return reply.code(404).send({ error: "Journal entry not found." });
    const duplicateId = newId("journal");
    const ts = now();
    db.prepare(
      `INSERT INTO journal_entries
        (id, campaign_id, title, content, visible, kind, attachments, quest_status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      duplicateId,
      id,
      `${existing.title} (copy)`.slice(0, 140),
      existing.content,
      existing.visible,
      normalizeJournalKind(existing.kind),
      existing.attachments,
      normalizeQuestStatus(existing.quest_status),
      request.user.id,
      ts,
      ts
    );
    const row = db
      .prepare(
        `SELECT j.*, u.display_name AS author_name FROM journal_entries j
         LEFT JOIN users u ON u.id = j.created_by WHERE j.id = ?`
      )
      .get(duplicateId) as JournalRow & { author_name: string | null };
    touchCampaign(id);
    broadcastJournalCreated(app, id, serializeJournal(row));
    return reply.code(201).send({ entry: serializeJournal(row) });
  });

  app.delete("/api/campaigns/:id/journal/:entryId", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
    const { id, entryId } = request.params as { id: string; entryId: string };
    const role = getMembership(id, request.user.id)?.role;
    if (role !== "gm")
      return reply.code(403).send({ error: "Only the GM can delete journal entries." });
    const existing = db
      .prepare("SELECT * FROM journal_entries WHERE id = ? AND campaign_id = ?")
      .get(entryId, id) as JournalRow | undefined;
    db.prepare("DELETE FROM journal_entries WHERE id = ? AND campaign_id = ?").run(entryId, id);
    touchCampaign(id);
    broadcastJournalDeleted(app, id, entryId, Boolean(existing?.visible));
    return reply.send({ ok: true });
  });
}

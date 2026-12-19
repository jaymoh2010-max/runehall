import type { Server, Socket } from "socket.io";
import type { FastifyInstance } from "fastify";
import {
  canEditCharacter,
  getCampaignRole,
  getCharacter,
  getMembership,
  getUser,
  memberPointerColor,
} from "./access";
import { monsters, spells } from "./compendium";
import { isEligibleSummon } from "../shared/summons";
import { contextForCharacter } from "./campaignContext";
import {
  db,
  transaction,
  type CampaignRow,
  type CharacterRow,
  type MessageRow,
  type SceneRow,
  type TokenRow,
} from "./db";
import { SESSION_COOKIE, userFromCookieHeader } from "./auth";
import {
  now,
  newId,
  safeInt,
  safeString,
  parseJson,
  parseCookies,
  sha256,
  clamp,
  sanitizeUserText,
} from "./util";
import { characterSummary, computeCharacter, normalizeCharacterDraft } from "../shared/rules";
import { rollFormula, upgradeDegreeOfSuccess, validateFormula } from "../shared/dice";
import { messageForViewer } from "../shared/chat";
import {
  conditionsFromSheet,
  normalizeTokenConditions,
  sheetConditionsFromToken,
  syncLifeConditions,
  tickConditionsWithNotes,
} from "../shared/tokens";
import {
  applyDyingRecovery,
  applyHeroicRecovery,
  applyHpEditToDraft,
  applyHpEditToState,
  recoveryDcForDraft,
} from "../shared/damage";
import { applyDamageDefenses, applyDamageDefensesToParts } from "../shared/damageDefenses";
import { applyConditionChanges, conditionModifiers } from "../shared/conditions";
import { effectivePointerColor, pointerInitials } from "../shared/pointer";
import { sceneFogCells } from "../shared/fog";
import {
  beginInitiativeTurn,
  delayInitiativeEntry,
  filterInitiativeForPlayers,
  renameInitiativeEntries,
  returnFromDelay,
  rollInitiativeForEntry,
  sortInitiativeEntries,
} from "../shared/initiative";
import { initiativeVersion, staleTokenFields } from "../shared/staleEdits";
import { redactTokenForPlayers } from "../shared/tokenVisibility";
import {
  nextSustainedExpiry,
  normalizeAoeTemplate,
  normalizeAoeTemplates,
  unexpiredAoeTemplates,
} from "../shared/templates";
import { normalizeWalls } from "../shared/walls";
import { normalizeSceneProps } from "../shared/props";
import { normalizeMapLayers, SIMPLE_MAP_LAYERS } from "../shared/mapLayers";
import {
  canEraseDrawing,
  DRAWING_LIMIT,
  normalizeSceneDrawing,
  normalizeSceneDrawings,
} from "../shared/drawings";
import { normalizeLightColor, normalizeTokenVisionMode } from "../shared/lighting";
import {
  CREATE_THRALL_SPELL_ID,
  normalizeThrallTokenData,
  THRALL_DURATION_MS,
  thrallProfileForCharacter,
} from "../shared/thralls";
import { tokenFootprintCells } from "../shared/fogVisibility";
import { mountBlockReason, type MountToken } from "../shared/mounting";
import {
  normalizeTokenTurnEffects,
  suppressTokenRegeneration,
  tokenHasRegenerationSuppressed,
} from "../shared/tokenTurnEffects";
import {
  characterRegenerationActive,
  characterTokenTurnEffects,
  clearRegenerationSuppression,
  normalizeDamageType,
  normalizeDamageTypeList,
} from "../shared/characterTurnEffects";
import {
  dyingValue,
  resolveEndOfTurn,
  resolveStartOfTurn,
  resolveTokenEndOfTurn,
} from "../shared/turnAutomation";
import { resolveAfflictionTurnEnd } from "../shared/afflictions";
import type {
  CharacterDraft,
  CharacterSummary,
  ChatMessage,
  ClientToServerEvents,
  InitiativeEntry,
  PendingStartChoice,
  PresenceUser,
  PublicUser,
  RollDamageInfo,
  RollFollowUps,
  RollKind,
  RollResult,
  RollTarget,
  ServerToClientEvents,
  ThrallTokenData,
  Token,
} from "../shared/types";
import { applyRollCardEffect } from "./rollApply";
import { heroPointReroll } from "./heroReroll";
import { companionTokenStats, writeCompanionHpFromToken } from "./companionSync";
import {
  serializeAudioState,
  serializeInitiative,
  serializeMessage,
  serializeScene,
  serializeSceneForPlayers,
  serializeToken,
  touchCampaign,
} from "./serialize";
import {
  hiddenTokenIdsForPlayer,
  loadCampaignSceneStates,
  loadSceneVisibilityState,
  playerUserIds,
  sceneVisible,
  tokenAudienceTarget,
  tokenBroadcaster,
  tokenVisibleToPlayers,
  visiblePlayerIdsForStateToken,
  type SceneVisibilityState,
} from "./tokenEvents";
import { emitSceneTokenChanges, type TokenChange } from "./tokenBroadcasts";
import { room, gmRoom, userRoom, campaignUserRoom } from "./rooms";
import {
  clearTurnUndo,
  loadTurnUndo,
  saveTurnUndo,
  stampTurnUndo,
  type TurnUndoCharacterSnapshot,
  type TurnUndoKind,
  type TurnUndoSnapshot,
  type TurnUndoTokenSnapshot,
} from "./turnUndo";
import { applyUndo } from "./undoApply";
import { canUseUploadReference } from "./uploadAccess";
import { clearUndo, clearUndoOffer, loadUndo, offerUndo, type TokenMoveRow } from "./undo";
import { logAudit } from "./audit";

interface SocketData {
  user: PublicUser;
  sessionHash: string;
  campaigns: Set<string>;
}

export type TypedServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const presence = new Map<string, Map<string, PresenceUser>>();

export { userRoom, campaignUserRoom };

function socketTokenEvents(io: TypedServer, campaignId: string) {
  const emitTo = (roomName: string, event: string, payload: unknown) => {
    (io.to(roomName) as unknown as { emit: (name: string, value: unknown) => void }).emit(
      event,
      payload
    );
  };
  const emitToPlayers = (event: string, payload: unknown) => {
    (
      io.to(room(campaignId)).except(gmRoom(campaignId)) as unknown as {
        emit: (name: string, value: unknown) => void;
      }
    ).emit(event, payload);
  };
  return tokenBroadcaster(
    (event, payload, target = "all") => {
      if (target === "gm") emitTo(gmRoom(campaignId), event, payload);
      else if (target === "players") emitToPlayers(event, payload);
      else if (typeof target === "object") {
        if ("users" in target) {
          for (const userId of [...new Set(target.users)]) {
            emitTo(campaignUserRoom(campaignId, userId), event, payload);
          }
        } else {
          emitTo(campaignUserRoom(campaignId, target.user), event, payload);
        }
      } else emitTo(room(campaignId), event, payload);
    },
    sceneVisible,
    tokenVisibleToPlayers,
    {
      audienceFor: (token) => tokenAudienceTarget(campaignId, token),
    }
  );
}

/**
 * Push the per-player token visibility diff for a scene state transition and
 * refresh the filtered initiative order.
 */
export function emitSceneVisibilityChange(
  io: TypedServer,
  campaignId: string,
  before: SceneVisibilityState | null,
  after: SceneVisibilityState | null
): void {
  emitSceneTokenChanges(io, campaignId, before, after);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
}

function presenceList(campaignId: string): PresenceUser[] {
  return [...(presence.get(campaignId)?.values() ?? [])];
}

function clearGeneralUndo(io: TypedServer, campaignId: string): void {
  clearUndo(campaignId);
  io.to(gmRoom(campaignId)).emit("campaign:undo-available", { label: null });
}

function emitPresence(io: TypedServer, campaignId: string): void {
  io.to(room(campaignId)).emit("presence:update", presenceList(campaignId));
}

function sendError(socket: TypedSocket, message: string): void {
  socket.emit("error:toast", { message });
}

function requireGm(socket: TypedSocket, campaignId: string): boolean {
  if (getCampaignRole(campaignId, socket.data.user.id) !== "gm") {
    sendError(socket, "Only the GM can do that.");
    return false;
  }
  return true;
}

/**
 * Register a socket listener that cannot take the process down. A stale or
 * malformed client payload is reported back to its sender instead of becoming
 * an uncaught exception that disconnects the whole table.
 */
const socketEventBuckets = new WeakMap<object, { count: number; resetAt: number }>();

function socketSessionActive(socket: TypedSocket): boolean {
  if (!socket.data.sessionHash) return false;
  const row = db
    .prepare(
      `SELECT 1 AS active FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.user_id = ? AND s.expires_at > ?
         AND u.disabled_at IS NULL`
    )
    .get(socket.data.sessionHash, socket.data.user.id, now()) as { active: number } | undefined;
  return Boolean(row?.active);
}

function onSocket<E extends keyof ClientToServerEvents>(
  socket: TypedSocket,
  event: E,
  handler: ClientToServerEvents[E]
): void {
  const guarded = ((...args: unknown[]) => {
    const timestamp = Date.now();
    let bucket = socketEventBuckets.get(socket);
    if (!bucket || timestamp >= bucket.resetAt) {
      bucket = { count: 0, resetAt: timestamp + 10_000 };
      socketEventBuckets.set(socket, bucket);
    }
    bucket.count += 1;
    if (bucket.count > 600) {
      sendError(socket, "Too many table actions. Wait a moment and try again.");
      return;
    }
    try {
      (handler as unknown as (...values: unknown[]) => void)(...args);
    } catch (error) {
      console.error(`[socket] ${String(event)} failed`, error);
      sendError(socket, "That action could not be completed. Refresh and try again.");
    }
  }) as ClientToServerEvents[E];
  socket.on(event, guarded as never);
}

function sceneBelongs(sceneId: string, campaignId: string): SceneRow | null {
  const row = db
    .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
    .get(sceneId, campaignId) as SceneRow | undefined;
  return row ?? null;
}

const ROLL_KINDS: RollKind[] = ["attack", "damage", "heal", "check", "other"];

function sanitizeRollMetadata(
  rawKind: unknown,
  rawDamage: unknown
): { rollKind?: RollKind; damage?: RollDamageInfo } {
  const rollKind = ROLL_KINDS.includes(rawKind as RollKind) ? (rawKind as RollKind) : undefined;
  let damage: RollDamageInfo | undefined;
  if (rawDamage && typeof rawDamage === "object" && !Array.isArray(rawDamage)) {
    const raw = rawDamage as Record<string, unknown>;
    const info: RollDamageInfo = {};
    const damageType = safeString(raw.damageType, "", 40).trim().toLowerCase();
    if (damageType) info.damageType = damageType;
    if (typeof raw.material === "string") {
      info.material = safeString(raw.material, "", 40).trim().toLowerCase() || null;
    }
    for (const key of [
      "critical",
      "nonlethal",
      "area",
      "magical",
      "precision",
      "splash",
    ] as const) {
      if (typeof raw[key] === "boolean") info[key] = raw[key] as boolean;
    }
    if (Object.keys(info).length) damage = info;
  }
  return { rollKind, damage };
}

/** Validate the damage/crit follow-ups a sheet attaches to an attack roll. */
function sanitizeRollFollowUp(raw: unknown): RollFollowUps | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const result: RollFollowUps = {};
  for (const key of ["damage", "critical"] as const) {
    const entry = source[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const value = entry as Record<string, unknown>;
    const formula = safeString(value.formula, "", 300).trim();
    if (!formula || !validateFormula(formula).ok) continue;
    const label =
      safeString(value.label, "", 120).trim() ||
      (key === "critical" ? "Critical damage" : "Damage");
    const { damage } = sanitizeRollMetadata("damage", value.damage);
    result[key] = { formula, label, ...(damage ? { damage } : {}) };
  }
  return result.damage || result.critical ? result : undefined;
}

function resolveRollTargets(
  campaignId: string,
  userId: string,
  role: "gm" | "player",
  rawIds: unknown
): RollTarget[] {
  const ids = Array.isArray(rawIds)
    ? [
        ...new Set(
          rawIds
            .filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
            .map((id) => safeString(id, "", 120))
        ),
      ].slice(0, 20)
    : [];
  if (!ids.length) return [];
  const hidden = role === "gm" ? new Set<string>() : hiddenTokenIdsForPlayer(campaignId, userId);
  const placeholders = ids.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE s.campaign_id = ? AND t.id IN (${placeholders})`
    )
    .all(campaignId, ...ids) as TokenRow[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is TokenRow => Boolean(row) && !hidden.has(row!.id))
    .map((row) => ({ tokenId: row.id, name: row.name }));
}

function tokenRow(tokenId: string): TokenRow | null {
  return (
    (db.prepare("SELECT * FROM tokens WHERE id = ?").get(tokenId) as TokenRow | undefined) ?? null
  );
}

function tokenWithOwner(row: TokenRow): Token {
  const owner = row.owner_id ? getUser(row.owner_id) : null;
  return serializeToken(row, owner?.display_name ?? undefined);
}

function tokenMoveRow(row: TokenRow): TokenMoveRow {
  return {
    id: row.id,
    x: row.x,
    y: row.y,
    mountedOnId: row.mounted_on_id,
    hidden: Boolean(row.hidden),
  };
}

function mountTokenFor(row: TokenRow): MountToken {
  return {
    id: row.id,
    name: row.name,
    sceneId: row.scene_id,
    size: row.size,
    ownerId: row.owner_id,
    mountedOnId: row.mounted_on_id,
  };
}

function mountedRiders(tokenId: string): TokenRow[] {
  return db.prepare("SELECT * FROM tokens WHERE mounted_on_id = ?").all(tokenId) as TokenRow[];
}

/** Character save events carry the full draft so the table stays in sync. */
function characterUpdatedPayload(
  characterId: string,
  draft: CharacterDraft,
  summary: CharacterSummary
) {
  const row = db.prepare("SELECT revision FROM characters WHERE id = ?").get(characterId) as
    { revision: number } | undefined;
  return {
    characterId,
    summary,
    name: draft.name,
    data: draft,
    revision: Number(row?.revision ?? 0),
  };
}

function addPresence(socket: TypedSocket, campaignId: string, role: "gm" | "player"): void {
  if (!presence.has(campaignId)) presence.set(campaignId, new Map());
  presence.get(campaignId)!.set(socket.id, {
    userId: socket.data.user.id,
    socketId: socket.id,
    displayName: socket.data.user.displayName,
    role,
    avatarUrl: socket.data.user.avatarUrl,
    color: memberPointerColor(campaignId, socket.data.user.id) ?? effectivePointerColor(role, ""),
  });
}

function removePresence(socket: TypedSocket, campaignId: string): void {
  presence.get(campaignId)?.delete(socket.id);
  if (presence.get(campaignId)?.size === 0) presence.delete(campaignId);
}

function ensureState(campaignId: string) {
  let state = db.prepare("SELECT * FROM campaign_state WHERE campaign_id = ?").get(campaignId) as
    | {
        campaign_id: string;
        active_scene_id: string | null;
        initiative: string;
        round: number;
        turn_index: number;
      }
    | undefined;
  if (state) return state;
  const firstScene = db
    .prepare("SELECT id FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC LIMIT 1")
    .get(campaignId) as { id: string } | undefined;
  db.prepare(
    "INSERT INTO campaign_state (campaign_id, active_scene_id, initiative, round, turn_index, updated_at) VALUES (?, ?, '[]', 1, 0, ?)"
  ).run(campaignId, firstScene?.id ?? null, now());
  state = db
    .prepare("SELECT * FROM campaign_state WHERE campaign_id = ?")
    .get(campaignId) as typeof state;
  return state!;
}

function broadcastInitiative(
  io: TypedServer,
  campaignId: string,
  state: ReturnType<typeof ensureState>
): void {
  const fullEntries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  const undo = loadTurnUndo(campaignId);
  const hiddenSceneIds = new Set(
    (
      db.prepare("SELECT id FROM scenes WHERE campaign_id = ? AND visible = 0").all(campaignId) as {
        id: string;
      }[]
    ).map((row) => row.id)
  );
  // Players never see a hidden or fog-hidden combatant. Each player gets their
  // own order so their own token can stay visible inside fog, matching the
  // table snapshot. The GM still receives the authoritative full order.
  const members = db
    .prepare("SELECT user_id, role FROM campaign_members WHERE campaign_id = ?")
    .all(campaignId) as { user_id: string; role: "gm" | "player" }[];
  // Load and parse the campaign's scenes once for every player's filter.
  const sceneStates = members.some((member) => member.role !== "gm")
    ? loadCampaignSceneStates(campaignId)
    : [];
  for (const member of members) {
    if (member.role === "gm") continue;
    const playerOrder = filterInitiativeForPlayers(
      fullEntries,
      hiddenTokenIdsForPlayer(campaignId, member.user_id, sceneStates),
      state.turn_index,
      hiddenSceneIds
    );
    io.to(campaignUserRoom(campaignId, member.user_id)).emit("initiative:updated", {
      entries: playerOrder.entries,
      round: state.round,
      turnIndex: playerOrder.turnIndex,
      canUndoTurn: false,
      undoTurnLabel: null,
      undoTurnKind: null,
    });
  }
  io.to(gmRoom(campaignId)).emit("initiative:updated", {
    entries: fullEntries,
    round: state.round,
    turnIndex: state.turn_index,
    canUndoTurn: Boolean(undo),
    undoTurnLabel: undo?.label ?? null,
    undoTurnKind: undo?.kind ?? null,
    version: initiativeVersion(state.initiative, state.round, state.turn_index),
  });
}

function broadcastSceneTemplates(
  io: TypedServer,
  campaignId: string,
  sceneId: string,
  templates: ReturnType<typeof normalizeAoeTemplates>
): void {
  if (sceneVisible(sceneId)) {
    io.to(room(campaignId))
      .except(gmRoom(campaignId))
      .emit("scene:templates", {
        sceneId,
        templates: templates.filter((entry) => !entry.hidden),
      });
  }
  io.to(gmRoom(campaignId)).emit("scene:templates", { sceneId, templates });
}

function broadcastSceneDrawings(
  io: TypedServer,
  campaignId: string,
  sceneId: string,
  drawings: ReturnType<typeof normalizeSceneDrawings>
): void {
  if (sceneVisible(sceneId)) {
    io.to(room(campaignId))
      .except(gmRoom(campaignId))
      .emit("scene:drawings", { sceneId, drawings });
  }
  io.to(gmRoom(campaignId)).emit("scene:drawings", { sceneId, drawings });
}

/** Remove spell areas whose round duration ended, across every scene. */
function expireCampaignTemplates(io: TypedServer, campaignId: string, round: number): void {
  const state = ensureState(campaignId);
  const scenes = db
    .prepare("SELECT * FROM scenes WHERE campaign_id = ?")
    .all(campaignId) as SceneRow[];
  let changed = false;
  for (const scene of scenes) {
    const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
    const kept = unexpiredAoeTemplates(templates, round);
    if (kept.length === templates.length) continue;
    changed = true;
    db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(kept),
      now(),
      scene.id
    );
    if (scene.id === state.active_scene_id) {
      broadcastSceneTemplates(io, campaignId, scene.id, kept);
    }
  }
  if (changed) touchCampaign(campaignId);
}

export function broadcastCampaignInitiative(io: TypedServer, campaignId: string): void {
  broadcastInitiative(io, campaignId, ensureState(campaignId));
}

function initiativeBonusForToken(row: TokenRow): number {
  if (row.character_id) {
    const character = getCharacter(row.character_id);
    if (character) {
      try {
        const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
        return computeCharacter(draft, contextForCharacter(character, draft)).initiative;
      } catch {}
    }
  }
  const conditions = normalizeTokenConditions(parseJson(row.conditions, []));
  const conditionPerception = conditionModifiers(conditions, { level: 1 }).perception;
  const monster = row.monster_id
    ? (monsters.find((entry) => entry.id === row.monster_id) ?? null)
    : null;
  return (row.initiative_bonus ?? monster?.perception ?? 0) + conditionPerception;
}

/** Recompute a pending roll's bonus from the token as it is right now. */
function initiativeBonusForEntry(entry: InitiativeEntry): number {
  const row = entry.tokenId ? tokenRow(entry.tokenId) : null;
  return row ? initiativeBonusForToken(row) : (entry.perception ?? 0);
}

function initiativeEntryForToken(row: TokenRow, value?: number): InitiativeEntry {
  const rolled = value ?? rollFormula("1d20", {}).d20 ?? 10;
  const bonus = initiativeBonusForToken(row);
  const total = value ?? rolled + bonus;
  return {
    id: newId("init"),
    tokenId: row.id,
    name: row.name,
    initiative: total,
    color: row.color,
    ownerId: row.owner_id,
    sceneId: row.scene_id,
    groupId: row.group_id,
    perception: bonus,
    movementUsed: 0,
    diagonalSteps: 0,
    actionsUsed: 0,
    reactionsUsed: 0,
  };
}

function initiativeEntryForGroup(rows: TokenRow[]): InitiativeEntry {
  const anchor = rows[0];
  const rolled = rollFormula("1d20", {}).d20 ?? 10;
  const bonus = initiativeBonusForToken(anchor);
  const baseName = anchor.group_name || anchor.name;
  return {
    id: newId("init"),
    tokenId: anchor.id,
    name: `${baseName} ×${rows.length}`.slice(0, 80),
    initiative: rolled + bonus,
    color: anchor.color,
    ownerId: anchor.owner_id,
    sceneId: anchor.scene_id,
    groupId: anchor.group_id,
    perception: bonus,
    movementUsed: 0,
    diagonalSteps: 0,
    actionsUsed: 0,
    reactionsUsed: 0,
  };
}

function groupTokens(sceneId: string, groupId: string): TokenRow[] {
  return db
    .prepare(
      "SELECT * FROM tokens WHERE scene_id = ? AND group_id = ? ORDER BY sort_order ASC, created_at ASC"
    )
    .all(sceneId, groupId) as TokenRow[];
}

/** A player-owned combatant waits for its owner to roll initiative. */
function pendingInitiativeEntryForToken(row: TokenRow): InitiativeEntry {
  const bonus = initiativeBonusForToken(row);
  return {
    id: newId("init"),
    tokenId: row.id,
    name: row.name,
    initiative: 0,
    color: row.color,
    ownerId: row.owner_id,
    sceneId: row.scene_id,
    groupId: row.group_id,
    perception: bonus,
    pending: true,
    movementUsed: 0,
    diagonalSteps: 0,
    actionsUsed: 0,
    reactionsUsed: 0,
  };
}

function canPromptInitiative(row: TokenRow, campaignId: string): boolean {
  if (!row.owner_id) return false;
  const ownerRole = getCampaignRole(campaignId, row.owner_id);
  return ownerRole === "player" || (ownerRole === "gm" && Boolean(row.character_id));
}

function pendingInitiativeEntryForGroup(rows: TokenRow[]): InitiativeEntry {
  const anchor = rows[0];
  const bonus = initiativeBonusForToken(anchor);
  return {
    id: newId("init"),
    tokenId: anchor.id,
    name: `${anchor.group_name || anchor.name} ×${rows.length}`.slice(0, 80),
    initiative: 0,
    color: anchor.color,
    ownerId: anchor.owner_id,
    sceneId: anchor.scene_id,
    groupId: anchor.group_id,
    perception: bonus,
    pending: true,
    movementUsed: 0,
    diagonalSteps: 0,
    actionsUsed: 0,
    reactionsUsed: 0,
  };
}

function initiativeEntryForCombatToken(
  row: TokenRow,
  campaignId: string,
  pendingTokenIds?: Set<string>
): InitiativeEntry {
  if (canPromptInitiative(row, campaignId)) {
    // `undefined` preserves the original "prompt every player" behavior.
    const shouldWait = pendingTokenIds === undefined || pendingTokenIds.has(row.id);
    if (shouldWait) return pendingInitiativeEntryForToken(row);
  }
  return initiativeEntryForToken(row);
}

function initiativeEntriesForTokens(
  tokens: TokenRow[],
  campaignId?: string,
  pendingTokenIds?: Set<string>
): InitiativeEntry[] {
  const groups = new Map<string, TokenRow[]>();
  const singles: TokenRow[] = [];
  for (const token of tokens) {
    if (!token.group_id) {
      singles.push(token);
      continue;
    }
    const members = groups.get(token.group_id) ?? [];
    members.push(token);
    groups.set(token.group_id, members);
  }
  return [
    ...singles.map((token) =>
      campaignId
        ? initiativeEntryForCombatToken(token, campaignId, pendingTokenIds)
        : initiativeEntryForToken(token)
    ),
    ...[...groups.values()].map((members) => {
      if (members.length <= 1) {
        return campaignId
          ? initiativeEntryForCombatToken(members[0], campaignId, pendingTokenIds)
          : initiativeEntryForToken(members[0]);
      }
      const promptsGroup =
        Boolean(campaignId) &&
        (pendingTokenIds === undefined
          ? false
          : members.some((member) => pendingTokenIds.has(member.id)) &&
            canPromptInitiative(members[0], campaignId!));
      return promptsGroup
        ? pendingInitiativeEntryForGroup(members)
        : initiativeEntryForGroup(members);
    }),
  ];
}

function sortInitiative(entries: InitiativeEntry[]): InitiativeEntry[] {
  return sortInitiativeEntries(entries);
}

function createToken(
  socket: TypedSocket,
  io: TypedServer,
  campaignId: string,
  sceneId: string,
  incoming: Partial<Token>,
  summon?: { key: string; ownerId: string; monster: (typeof monsters)[number] }
): Token | null {
  const scene = sceneBelongs(sceneId, campaignId);
  if (!scene) {
    sendError(socket, "That scene does not exist.");
    return null;
  }
  const role = getCampaignRole(campaignId, socket.data.user.id);
  if (!role) return null;
  const isGm = role === "gm";
  if (!isGm && scene.visible === 0) {
    sendError(socket, "That scene is GM-only.");
    return null;
  }
  const incomingCompanionId =
    typeof incoming.companionId === "string" ? safeString(incoming.companionId, "", 120) : "";
  const incomingCharacterId =
    typeof incoming.characterId === "string" ? safeString(incoming.characterId, "", 120) : "";
  if (incomingCompanionId && incomingCharacterId) {
    sendError(socket, "Choose either a character token or a companion token, not both.");
    return null;
  }
  if (!isGm && !incomingCompanionId && !incomingCharacterId && !summon) {
    sendError(socket, "Choose one of your characters.");
    return null;
  }
  let companion: { ownerCharacter: CharacterRow; companion: Record<string, unknown> } | null = null;
  if (incomingCompanionId) {
    const rows = (
      isGm
        ? db.prepare("SELECT * FROM characters WHERE campaign_id = ?").all(campaignId)
        : db
            .prepare("SELECT * FROM characters WHERE campaign_id = ? AND user_id = ?")
            .all(campaignId, socket.data.user.id)
    ) as CharacterRow[];
    const matches: { ownerCharacter: CharacterRow; companion: Record<string, unknown> }[] = [];
    for (const row of rows) {
      let parsed: { companions?: Array<Record<string, unknown>> };
      try {
        parsed = parseJson(row.data, {});
      } catch {
        continue;
      }
      const found = Array.isArray(parsed.companions)
        ? parsed.companions.find(
            (entry) => entry && typeof entry.id === "string" && entry.id === incomingCompanionId
          )
        : null;
      if (found) matches.push({ ownerCharacter: row, companion: found });
    }
    if (matches.length !== 1) {
      sendError(
        socket,
        matches.length > 1
          ? "That companion ID is ambiguous. Remove and re-add it from the character sheet."
          : "That companion is no longer on its character sheet."
      );
      return null;
    }
    companion = matches[0];
    if (!isGm && companion.ownerCharacter.user_id !== socket.data.user.id) {
      sendError(socket, "You can only place your own companion.");
      return null;
    }
  }
  let character = null as ReturnType<typeof getCharacter>;
  if (incomingCharacterId) {
    character = getCharacter(incomingCharacterId);
    if (
      !character ||
      (character.campaign_id
        ? character.campaign_id !== campaignId
        : character.user_id !== socket.data.user.id)
    ) {
      sendError(socket, "That character is not part of this campaign.");
      return null;
    }
    if (!isGm && character.user_id !== socket.data.user.id) {
      sendError(socket, "You can only place your own character.");
      return null;
    }
    if (!isGm) {
      const existing = db
        .prepare("SELECT id FROM tokens WHERE scene_id = ? AND character_id = ?")
        .get(sceneId, character.id) as { id: string } | undefined;
      if (existing) {
        sendError(socket, "That character is already on this scene.");
        return null;
      }
    }
  }
  if (companion) {
    const existing = db
      .prepare("SELECT id FROM tokens WHERE scene_id = ? AND companion_id = ?")
      .get(sceneId, incomingCompanionId) as { id: string } | undefined;
    if (existing) {
      sendError(socket, "That companion is already on this scene.");
      return null;
    }
  }
  const companionName =
    companion && typeof companion.companion.name === "string" ? companion.companion.name : "";
  const name =
    summon?.monster.name ??
    (isGm
      ? safeString(incoming.name, companionName || character?.name || "Token", 80)
      : companionName || character?.name || "Token");
  const companionStats = companion
    ? companionTokenStats({
        hpMax: typeof companion.companion.hpMax === "number" ? companion.companion.hpMax : null,
        hpCurrent:
          typeof companion.companion.hpCurrent === "number" ? companion.companion.hpCurrent : null,
        ac: typeof companion.companion.ac === "number" ? companion.companion.ac : null,
        monsterId:
          typeof companion.companion.monsterId === "string" ? companion.companion.monsterId : null,
      })
    : null;
  // Companions take their footprint from the linked statblock so a Large
  // summon or mount is placed at its real size; a GM can still override it.
  const defaultSize = summon?.monster.sizeCells ?? companionStats?.size ?? 1;
  const size =
    isGm && incoming.size !== undefined && incoming.size !== null
      ? clamp(safeInt(incoming.size, defaultSize, 1, 6), 1, 6)
      : defaultSize;
  const x = clamp(Number(incoming.x) || scene.grid_size / 2, 0, scene.width);
  const y = clamp(Number(incoming.y) || scene.grid_size / 2, 0, scene.height);
  let hpMax: number | null = summon?.monster.hp ?? (isGm ? (incoming.hpMax ?? null) : null);
  let hpCurrent: number | null =
    summon?.monster.hp ?? (isGm ? (incoming.hpCurrent ?? hpMax) : null);
  let ac: number | null = summon?.monster.ac ?? (isGm ? (incoming.ac ?? null) : null);
  if (companionStats) {
    if (hpMax === null) hpMax = companionStats.hpMax;
    if (ac === null) ac = companionStats.ac;
    if (hpCurrent === null) hpCurrent = companionStats.hpCurrent ?? hpMax;
  }
  let ownerId =
    summon?.ownerId ??
    (companion
      ? companion.ownerCharacter.user_id
      : isGm
        ? typeof incoming.ownerId === "string"
          ? incoming.ownerId
          : (character?.user_id ?? null)
        : socket.data.user.id);
  if (ownerId) {
    if (!getMembership(campaignId, ownerId)) ownerId = null;
  }
  if (character?.summary) {
    try {
      const summary = JSON.parse(character.summary) as {
        hp?: number;
        currentHp?: number;
        ac?: number;
      };
      if (hpMax === null && typeof summary.hp === "number") hpMax = summary.hp;
      if (ac === null && typeof summary.ac === "number") ac = summary.ac;
      // A token created for a wounded character starts at the sheet's current
      // HP, not at full. An explicit hpCurrent from the GM still wins.
      if (hpCurrent === null) {
        hpCurrent = typeof summary.currentHp === "number" ? summary.currentHp : hpMax;
      }
    } catch {}
  }
  const id = newId("tok");
  const ts = now();
  const initiativeBonus =
    isGm && incoming.initiativeBonus !== null && incoming.initiativeBonus !== undefined
      ? safeInt(incoming.initiativeBonus, 0, -100, 1000)
      : null;
  const visionRadius = isGm ? clamp(safeInt(incoming.visionRadius, 60, 0, 240), 0, 240) : 60;
  const lightRadius = isGm ? clamp(safeInt(incoming.lightRadius, 0, 0, 240), 0, 240) : 0;
  const lightColor = isGm ? normalizeLightColor(incoming.lightColor) : normalizeLightColor(null);
  const visionMode = isGm
    ? normalizeTokenVisionMode(incoming.visionMode)
    : normalizeTokenVisionMode(undefined);
  const groupId = isGm && incoming.groupId ? safeString(incoming.groupId, "", 80) || null : null;
  const groupName = isGm && groupId ? safeString(incoming.groupName, name, 80) : null;
  const turnEffects = character
    ? characterTokenTurnEffects(
        normalizeCharacterDraft(parseJson(character.data, {}), character.name).play
      )
    : normalizeTokenTurnEffects(incoming.turnEffects);
  const monsterId =
    summon?.monster.id ??
    (companion
      ? typeof companion.companion.monsterId === "string"
        ? safeString(companion.companion.monsterId, "", 120) || null
        : null
      : isGm
        ? typeof incoming.monsterId === "string" && incoming.monsterId
          ? safeString(incoming.monsterId, "", 120) || null
          : null
        : null);
  const companionId = companion ? incomingCompanionId : null;
  const beforeVisibilityState = loadSceneVisibilityState(sceneId);
  db.prepare(
    `INSERT INTO tokens (id, scene_id, name, image_url, character_id, companion_id, monster_id, owner_id, x, y, size, vision_radius, light_radius, light_color, vision_mode, color, hp_current, hp_max, ac, initiative_bonus, group_id, group_name, conditions, turn_effects, hidden, locked, sort_order, created_at, updated_at, summon)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    sceneId,
    name,
    isGm && incoming.imageUrl ? safeString(incoming.imageUrl, "", 500) : null,
    character?.id ?? null,
    companionId,
    monsterId,
    ownerId,
    x,
    y,
    size,
    visionRadius,
    lightRadius,
    lightColor,
    visionMode,
    isGm ? safeString(incoming.color, "#c8a96b", 30) : "#c8a96b",
    hpCurrent,
    hpMax,
    ac,
    initiativeBonus,
    groupId,
    groupName,
    JSON.stringify(isGm ? normalizeTokenConditions(incoming.conditions) : []),
    JSON.stringify(turnEffects),
    isGm && incoming.hidden ? 1 : 0,
    isGm && incoming.locked ? 1 : 0,
    Date.now(),
    ts,
    ts,
    summon?.key ?? null
  );
  const row = tokenRow(id)!;
  const token = tokenWithOwner(row);
  const afterVisibilityState = loadSceneVisibilityState(sceneId);
  const visibilityChanged = afterVisibilityState
    ? emitSceneTokenChanges(io, campaignId, beforeVisibilityState, afterVisibilityState, [
        { kind: "created", row },
      ])
    : false;
  if (!afterVisibilityState) {
    socketTokenEvents(io, campaignId).created(token);
  }
  if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
  addTokenToSetup(io, campaignId, row);
  touchCampaign(campaignId);
  return token;
}

function nearbySpawnPositions(
  scene: SceneRow,
  tokens: TokenRow[],
  count: number,
  caster: TokenRow | null,
  size = 1
): { x: number; y: number }[] | null {
  const grid = Math.max(1, scene.grid_size);
  const footprintScene = {
    fogEnabled: false,
    revealed: [] as string[],
    gridSize: grid,
    gridOffsetX: scene.grid_offset_x,
    gridOffsetY: scene.grid_offset_y,
  };
  const occupied = new Set<string>();
  for (const token of tokens) {
    for (const cell of tokenFootprintCells(footprintScene, {
      x: token.x,
      y: token.y,
      size: token.size,
    })) {
      occupied.add(cell);
    }
  }
  const originX = caster ? caster.x : scene.width / 2;
  const originY = caster ? caster.y : scene.height / 2;
  const originCol = Math.floor((originX - scene.grid_offset_x) / grid);
  const originRow = Math.floor((originY - scene.grid_offset_y) / grid);
  // These spells have a 30-foot range; the grid maps five feet per square.
  const rangeCells = 6;
  const candidates: { x: number; y: number; cells: string[]; distance: number }[] = [];
  for (let dc = -rangeCells; dc <= rangeCells; dc += 1) {
    for (let dr = -rangeCells; dr <= rangeCells; dr += 1) {
      const col = originCol + dc;
      const row = originRow + dr;
      const half = (size * grid) / 2;
      const x = scene.grid_offset_x + col * grid + half;
      const y = scene.grid_offset_y + row * grid + half;
      if (x - half < 0 || x + half > scene.width || y - half < 0 || y + half > scene.height)
        continue;
      const distance = Math.hypot(x - originX, y - originY);
      if (distance > rangeCells * grid + 0.01) continue;
      const cells = tokenFootprintCells(footprintScene, { x, y, size });
      if (cells.some((cell) => occupied.has(cell))) continue;
      candidates.push({ x, y, cells, distance });
    }
  }
  candidates.sort(
    (left, right) => left.distance - right.distance || left.y - right.y || left.x - right.x
  );
  const picked: { x: number; y: number }[] = [];
  for (const candidate of candidates) {
    if (picked.length >= count) break;
    if (candidate.cells.some((cell) => occupied.has(cell))) continue;
    for (const cell of candidate.cells) occupied.add(cell);
    picked.push({ x: candidate.x, y: candidate.y });
  }
  return picked.length === count ? picked : null;
}

function createSpellSummon(
  socket: TypedSocket,
  io: TypedServer,
  {
    campaignId,
    characterId,
    spellId,
    castId,
    monsterId,
    rank,
  }: {
    campaignId: string;
    characterId: string;
    spellId: string;
    castId: string;
    monsterId: string;
    rank: number;
  }
): { ok: boolean; error?: string } {
  const fail = (error: string) => ({ ok: false, error });
  const role = getCampaignRole(campaignId, socket.data.user.id);
  const character = getCharacter(characterId);
  if (
    !role ||
    !character ||
    character.campaign_id !== campaignId ||
    !canEditCharacter(character, socket.data.user.id)
  ) {
    return fail("You can only place summons for a character you control in this campaign.");
  }
  const draft = normalizeCharacterDraft(parseJson(character.data, {}), character.name);
  const spell = spells.find((entry) => entry.id === spellId);
  const active = draft.play.sustainedSpells.find((entry) => entry.spellId === spellId);
  const cast = [...draft.spells.castLog].reverse().find((entry) => entry.spellId === spellId);
  if (
    !spell ||
    rank < spell.rank ||
    active?.rank !== rank ||
    active.id !== castId ||
    cast?.castRank !== rank
  ) {
    return fail("Cast and sustain this spell before placing a creature.");
  }
  const monster = monsters.find((entry) => entry.id === monsterId);
  if (!monster || !isEligibleSummon(spellId, rank, monster)) {
    return fail("That creature does not match the spell’s traits or rank.");
  }
  const key = JSON.stringify([characterId, spellId, castId]);
  const existing = db.prepare("SELECT monster_id FROM tokens WHERE summon = ?").get(key) as
    Pick<TokenRow, "monster_id"> | undefined;
  if (existing?.monster_id === monsterId) return { ok: true };
  if (existing) {
    return fail("This sustained spell already has a creature on the table.");
  }
  const sceneId = ensureState(campaignId).active_scene_id;
  const scene = sceneId ? sceneBelongs(sceneId, campaignId) : null;
  if (!scene || (role !== "gm" && !scene.visible)) {
    return fail("Open a visible scene before placing a summon.");
  }
  const rows = db.prepare("SELECT * FROM tokens WHERE scene_id = ?").all(scene.id) as TokenRow[];
  const caster = rows.find(
    (row) => row.character_id === characterId && (role === "gm" || !row.hidden)
  );
  if (!caster) return fail("Place your caster on the active scene first.");
  const position = nearbySpawnPositions(scene, rows, 1, caster, monster.sizeCells)?.[0];
  if (!position) return fail("There is no free space for that creature within 30 feet.");
  return createToken(socket, io, campaignId, scene.id, position, {
    key,
    ownerId: character.user_id,
    monster,
  })
    ? { ok: true }
    : fail("The creature could not be placed.");
}

function createThrallTokens(
  socket: TypedSocket,
  io: TypedServer,
  campaignId: string,
  rawCharacterId: unknown,
  rawCount: unknown,
  rawSize: unknown
): { ok: boolean; tokens?: Token[]; error?: string } {
  if (!getMembership(campaignId, socket.data.user.id)) {
    return { ok: false, error: "You're not a member of that campaign." };
  }
  const characterId = safeString(rawCharacterId, "", 120);
  const character = characterId ? getCharacter(characterId) : null;
  if (!character || character.campaign_id !== campaignId) {
    return { ok: false, error: "That character is not part of this campaign." };
  }
  if (!canEditCharacter(character, socket.data.user.id)) {
    return { ok: false, error: "You can't create thralls for that character." };
  }
  let draft;
  try {
    draft = normalizeCharacterDraft(parseJson(character.data, {}), character.name);
  } catch {
    return { ok: false, error: "That character's sheet could not be read." };
  }
  const context = contextForCharacter(character, draft);
  const derived = computeCharacter(draft, context);
  const profile = thrallProfileForCharacter({
    draft,
    context,
    derived,
    characterId: character.id,
    characterName: character.name,
    userId: character.user_id,
  });
  if (!profile) {
    return { ok: false, error: "Only a necromancer with Create Thrall can create thralls." };
  }
  const count = clamp(
    safeInt(rawCount, Math.min(2, profile.maxPerCast), 1, profile.maxPerCast),
    1,
    profile.maxPerCast
  );
  const size: ThrallTokenData["size"] = rawSize === "small" ? "small" : "medium";
  const role = getCampaignRole(campaignId, socket.data.user.id);
  if (!role) return { ok: false, error: "You're not a member of that campaign." };
  const state = ensureState(campaignId);
  let scene = state.active_scene_id ? sceneBelongs(state.active_scene_id, campaignId) : null;
  if (!scene) {
    scene =
      (db
        .prepare(
          "SELECT * FROM scenes WHERE campaign_id = ? AND visible = 1 ORDER BY sort_order ASC, created_at ASC LIMIT 1"
        )
        .get(campaignId) as SceneRow | undefined) ?? null;
  }
  if (!scene) {
    return { ok: false, error: "Open a scene on the table before creating thralls." };
  }
  if (role !== "gm" && scene.visible === 0) {
    return { ok: false, error: "The active scene is GM-only." };
  }
  const existing = db
    .prepare("SELECT * FROM tokens WHERE scene_id = ?")
    .all(scene.id) as TokenRow[];
  const caster =
    existing.find((token) => token.character_id === character.id && !token.hidden) ??
    existing.find((token) => token.character_id === character.id) ??
    null;
  const positions = nearbySpawnPositions(scene, existing, count, caster);
  if (!positions) {
    return {
      ok: false,
      error: `There is not enough unoccupied space within 30 feet for ${count} thrall${
        count === 1 ? "" : "s"
      }.`,
    };
  }
  const ts = now();
  const ownerId = getMembership(campaignId, character.user_id)
    ? character.user_id
    : socket.data.user.id;
  const thrallData: ThrallTokenData = {
    ...profile,
    size,
    createdAt: ts,
    expiresAt: ts + THRALL_DURATION_MS,
    sourceSpellId: CREATE_THRALL_SPELL_ID,
  };
  const beforeVisibility = loadSceneVisibilityState(scene.id);
  const ids: string[] = [];
  transaction(() => {
    for (const [index, position] of positions.entries()) {
      const id = newId("tok");
      ids.push(id);
      db.prepare(
        `INSERT INTO tokens
         (id, scene_id, name, image_url, character_id, companion_id, monster_id, owner_id, x, y, size, vision_radius, light_radius, light_color, vision_mode, color, hp_current, hp_max, ac, initiative_bonus, group_id, group_name, conditions, turn_effects, hidden, locked, sort_order, created_at, updated_at, thrall)
         VALUES (?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, 1, 0, 0, ?, 'normal', ?, 1, 1, NULL, NULL, NULL, NULL, '[]', '{}', 0, 0, ?, ?, ?, ?)`
      ).run(
        id,
        scene.id,
        "Thrall",
        ownerId,
        position.x,
        position.y,
        normalizeLightColor(null),
        "#9aa3ad",
        Date.now() + index,
        ts,
        ts,
        JSON.stringify(thrallData)
      );
    }
  });
  const rows = ids.map((id) => tokenRow(id)).filter((row): row is TokenRow => Boolean(row));
  const tokens = rows.map((row) => tokenWithOwner(row));
  const afterVisibility = loadSceneVisibilityState(scene.id);
  const visibilityChanged = afterVisibility
    ? emitSceneTokenChanges(
        io,
        campaignId,
        beforeVisibility,
        afterVisibility,
        rows.map((row) => ({ kind: "created" as const, row }))
      )
    : false;
  if (!afterVisibility) {
    for (const token of tokens) socketTokenEvents(io, campaignId).created(token);
  }
  if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
  touchCampaign(campaignId);
  return { ok: true, tokens };
}

function rollInitiative(
  io: TypedServer,
  campaignId: string,
  sceneId: string,
  tokenIds?: string[]
): void {
  const tokens = db
    .prepare("SELECT * FROM tokens WHERE scene_id = ? AND hidden = 0")
    .all(sceneId) as TokenRow[];
  const chosen = tokenIds?.length ? tokens.filter((token) => tokenIds.includes(token.id)) : tokens;
  const entries = sortInitiative(initiativeEntriesForTokens(chosen));
  ensureState(campaignId);
  clearTurnUndo(campaignId);
  clearGeneralUndo(io, campaignId);
  db.prepare(
    "UPDATE campaign_state SET initiative = ?, round = 1, turn_index = 0, active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
  ).run(JSON.stringify(entries), sceneId, now(), campaignId);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  if (entries.length) {
    const pendingStart = resolveCombatantStartOfTurn(io, campaignId, entries[0]);
    if (pendingStart) setPendingStart(io, campaignId, entries[0].id, pendingStart);
  }
}

/**
 * Enter combat setup. Monsters and GM-controlled tokens roll immediately;
 * selected player-owned tokens stay pending until their owner rolls from the
 * table UI. Omitting pendingTokenIds preserves the legacy "prompt everyone"
 * behavior.
 */
function startCombat(
  io: TypedServer,
  campaignId: string,
  sceneId: string,
  pendingTokenIds?: string[]
): number {
  const tokens = db
    .prepare("SELECT * FROM tokens WHERE scene_id = ? AND hidden = 0")
    .all(sceneId) as TokenRow[];
  const eligible = new Set(
    tokens.filter((token) => canPromptInitiative(token, campaignId)).map((token) => token.id)
  );
  const pendingSet =
    pendingTokenIds === undefined
      ? undefined
      : new Set(pendingTokenIds.filter((tokenId) => eligible.has(tokenId)));
  const entries = sortInitiative(initiativeEntriesForTokens(tokens, campaignId, pendingSet));
  const pending = entries.filter((entry) => entry.pending).length;
  ensureState(campaignId);
  clearTurnUndo(campaignId);
  clearGeneralUndo(io, campaignId);
  db.prepare(
    "UPDATE campaign_state SET initiative = ?, round = ?, turn_index = 0, active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
  ).run(JSON.stringify(entries), pending ? 0 : 1, sceneId, now(), campaignId);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  if (!pending && entries.length) {
    const pendingStart = resolveCombatantStartOfTurn(io, campaignId, entries[0]);
    if (pendingStart) setPendingStart(io, campaignId, entries[0].id, pendingStart);
  }
  return pending;
}

/** Fill any outstanding player rolls and begin round one. */
function beginCombat(io: TypedServer, campaignId: string): void {
  const state = ensureState(campaignId);
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  for (const entry of entries) {
    if (!entry.pending) continue;
    const bonus = initiativeBonusForEntry(entry);
    const rolled = rollFormula("1d20", {}).d20 ?? 10;
    entry.perception = bonus;
    entry.initiative = rolled + bonus;
    entry.pending = false;
  }
  const sorted = sortInitiative(entries);
  db.prepare(
    "UPDATE campaign_state SET initiative = ?, round = 1, turn_index = 0, updated_at = ? WHERE campaign_id = ?"
  ).run(JSON.stringify(sorted), now(), campaignId);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  if (sorted.length) {
    const pendingStart = resolveCombatantStartOfTurn(io, campaignId, sorted[0]);
    if (pendingStart) setPendingStart(io, campaignId, sorted[0].id, pendingStart);
  }
}

/**
 * Persist a roll as a chat roll card and broadcast it. Every client turns a
 * `roll` chat message into both the chat card and the shared dice reveal, so
 * any server-side roll a player should see must go through here.
 *
 * GM-only rolls go to the GM room plus a player author; a secret (blind)
 * roll reaches a player author only as a concealed copy. Returns the
 * author's copy, which is what the author's ack should carry.
 */
function postRollMessage(
  io: TypedServer,
  campaignId: string,
  author: { id: string; displayName: string },
  result: RollResult,
  extra: Record<string, unknown>,
  visibility: "gm" | "all",
  authorSocket?: TypedSocket
): ChatMessage {
  const id = newId("msg");
  const content = result.label || result.formula;
  db.prepare(
    "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, NULL, ?, ?, 'roll', ?, ?, ?, ?)"
  ).run(
    id,
    campaignId,
    author.id,
    author.displayName,
    content,
    JSON.stringify({ ...result, ...extra }),
    visibility,
    now()
  );
  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow;
  const message = serializeMessage(row);
  const authorIsGm = getCampaignRole(campaignId, author.id) === "gm";
  const authorCopy = messageForViewer(message, authorIsGm);
  if (visibility === "gm") {
    io.to(gmRoom(campaignId)).emit("chat:message", message);
    // A GM author already gets it through the GM room.
    if (!authorIsGm) {
      if (authorSocket) authorSocket.emit("chat:message", authorCopy);
      else io.to(campaignUserRoom(campaignId, author.id)).emit("chat:message", authorCopy);
    }
  } else {
    io.to(room(campaignId)).emit("chat:message", message);
  }
  return authorCopy;
}

function submitInitiativeRoll(
  io: TypedServer,
  campaignId: string,
  entryId: string,
  user: { id: string; displayName: string },
  role: "gm" | "player" | null
): { ok: boolean; initiative?: number; error?: string } {
  const userId = user.id;
  const state = ensureState(campaignId);
  if (state.round !== 0) {
    return { ok: false, error: "Combat is already underway." };
  }
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  const entry = entries.find((candidate) => candidate.id === entryId);
  if (!entry || !entry.pending) {
    return { ok: false, error: "That initiative roll is no longer pending." };
  }
  if (role !== "gm" && entry.ownerId !== userId) {
    return { ok: false, error: "You can only roll initiative for your own token." };
  }
  const { entry: rolledEntry, roll } = rollInitiativeForEntry(
    entry,
    initiativeBonusForEntry(entry)
  );
  Object.assign(entry, rolledEntry);
  const sorted = sortInitiative(entries);
  const stillPending = sorted.some((candidate) => candidate.pending);
  // Show the roll like any other check: chat roll card plus the shared dice
  // reveal for the GM and every player at the table.
  const characterId = (entry.tokenId && tokenRow(entry.tokenId)?.character_id) || null;
  postRollMessage(io, campaignId, user, roll, { characterId, rollKind: "check" }, "all");
  db.prepare(
    "UPDATE campaign_state SET initiative = ?, round = ?, turn_index = 0, updated_at = ? WHERE campaign_id = ?"
  ).run(JSON.stringify(sorted), stillPending ? 0 : 1, now(), campaignId);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  // The last player roll starts combat automatically. Mirror beginCombat so
  // the first combatant still gets its start-of-turn automation.
  if (!stillPending && sorted.length) {
    const pendingStart = resolveCombatantStartOfTurn(io, campaignId, sorted[0]);
    if (pendingStart) setPendingStart(io, campaignId, sorted[0].id, pendingStart);
  }
  return { ok: true, initiative: entry.initiative };
}

function automationRollLines(rolls: RollResult[]): string[] {
  return rolls.map(
    (roll) =>
      `${roll.label || roll.formula}: ${roll.total}${
        roll.degree ? ` (${roll.degree.replace("-", " ")})` : ""
      }`
  );
}

type TokenAudience = "all" | "gm" | { users: string[] };

function emitToTokenAudience(
  io: TypedServer,
  campaignId: string,
  event: string,
  payload: unknown,
  audience: TokenAudience
): void {
  const emitTo = (roomName: string) => {
    (io.to(roomName) as unknown as { emit: (name: string, value: unknown) => void }).emit(
      event,
      payload
    );
  };
  if (audience === "all") {
    emitTo(room(campaignId));
    return;
  }
  if (audience === "gm") {
    emitTo(gmRoom(campaignId));
    return;
  }
  emitTo(gmRoom(campaignId));
  for (const userId of [...new Set(audience.users)]) {
    emitTo(campaignUserRoom(campaignId, userId));
  }
}

function postCombatAutomation(
  io: TypedServer,
  campaignId: string,
  lines: string[],
  audience: TokenAudience
): void {
  const content = lines
    .map((line) => String(line).trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 4_900);
  if (!content) return;
  const id = newId("msg");
  const ts = now();
  const visibility = audience === "all" ? "all" : "gm";
  db.prepare(
    "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, NULL, NULL, ?, 'chat', ?, NULL, ?, ?)"
  ).run(id, campaignId, "Combat automation", content, visibility, ts);
  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow;
  const message = serializeMessage(row);
  emitToTokenAudience(io, campaignId, "chat:message", message, audience);
}

/** Who may receive live updates for this token. */
function tokenAudience(
  campaignId: string,
  token: Pick<TokenRow, "id" | "hidden" | "scene_id" | "x" | "y" | "size" | "owner_id"> | null
): TokenAudience {
  if (!token) return "gm";
  if (token.hidden || !sceneVisible(token.scene_id)) return "gm";
  const state = loadSceneVisibilityState(token.scene_id);
  if (!state) return "gm";
  const allPlayers = playerUserIds(campaignId);
  const visibleIds = visiblePlayerIdsForStateToken(state, token.id, token);
  if (!visibleIds.length) return "gm";
  if (allPlayers.length > 0 && visibleIds.length >= allPlayers.length) return "all";
  return { users: visibleIds };
}

function emitCharacterUpdated(
  io: TypedServer,
  campaignId: string,
  characterId: string,
  draft: CharacterDraft,
  summary: CharacterSummary,
  token: Pick<TokenRow, "id" | "hidden" | "scene_id" | "x" | "y" | "size" | "owner_id"> | null
): void {
  const payload = characterUpdatedPayload(characterId, draft, summary);
  const audience = tokenAudience(campaignId, token);
  emitToTokenAudience(io, campaignId, "character:updated", payload, audience);
}

/** Mirror the sheet onto every token of this character in the campaign. */
function syncCharacterTokens(
  io: TypedServer,
  campaignId: string,
  characterId: string,
  draft: CharacterDraft,
  summary: CharacterSummary,
  options: { lifeOnly?: boolean } = {}
): TokenRow[] {
  const tokens = db
    .prepare(
      `SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id
       WHERE t.character_id = ? AND s.campaign_id = ?`
    )
    .all(characterId, campaignId) as TokenRow[];
  const updatedRows: TokenRow[] = [];
  const ts = now();
  for (const token of tokens) {
    const conditions = options.lifeOnly
      ? syncLifeConditions(
          normalizeTokenConditions(parseJson(token.conditions, [])),
          draft.play.conditions
        )
      : conditionsFromSheet(draft.play.conditions);
    db.prepare(
      "UPDATE tokens SET name = ?, hp_max = ?, hp_current = ?, ac = ?, conditions = ?, turn_effects = ?, updated_at = ? WHERE id = ?"
    ).run(
      draft.name,
      summary.hp,
      draft.play.hp ?? summary.hp,
      summary.ac,
      JSON.stringify(conditions),
      JSON.stringify(characterTokenTurnEffects(draft.play)),
      ts,
      token.id
    );
    const refreshed = tokenRow(token.id);
    if (!refreshed) continue;
    updatedRows.push(refreshed);
    socketTokenEvents(io, campaignId).updated(tokenWithOwner(refreshed), Boolean(refreshed.hidden));
  }
  return updatedRows;
}

/**
 * Write a companion token's HP back to its owner's roster entry and keep any
 * duplicate-scene tokens of that companion in step. Never blocks the caller.
 */
function mirrorCompanionToken(io: TypedServer, campaignId: string, tokenId: string): void {
  const row = tokenRow(tokenId);
  if (!row?.companion_id) return;
  try {
    const result = writeCompanionHpFromToken(campaignId, row);
    if (!result) return;
    for (const sibling of result.siblings) {
      socketTokenEvents(io, campaignId).updated(tokenWithOwner(sibling), Boolean(sibling.hidden));
    }
    // The owner always needs the new sheet revision, even when the companion
    // token is hidden or fogged from them, or their next save would conflict.
    const audience = tokenAudience(campaignId, row);
    const ownerId = result.character.user_id;
    emitToTokenAudience(
      io,
      campaignId,
      "character:updated",
      characterUpdatedPayload(result.character.id, result.draft, result.summary),
      audience === "all"
        ? "all"
        : { users: [...(audience === "gm" ? [] : audience.users), ownerId] }
    );
  } catch {
    // The token update already landed; a sheet mirror failure must not undo it.
  }
}

function applyCharacterTurnDraft(
  io: TypedServer,
  campaignId: string,
  characterId: string,
  tokenId: string,
  nextDraft: CharacterDraft
): void {
  const character = getCharacter(characterId);
  if (!character) return;
  const summary = characterSummary(nextDraft, contextForCharacter(character, nextDraft));
  db.prepare(
    "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
  ).run(JSON.stringify(nextDraft), JSON.stringify(summary), now(), characterId);
  // The sheet is authoritative for linked characters. Mirror every condition
  // and HP value onto every scene token so duplicate scenes stay in step.
  const synced = syncCharacterTokens(io, campaignId, characterId, nextDraft, summary);
  const token = synced.find((entry) => entry.id === tokenId) ?? tokenRow(tokenId);
  emitCharacterUpdated(io, campaignId, characterId, nextDraft, summary, token);
}

function resolveCharacterEndOfTurn(io: TypedServer, campaignId: string, token: TokenRow): void {
  if (!token.character_id) return;
  const character = getCharacter(token.character_id);
  if (!character) return;
  if (character.campaign_id && character.campaign_id !== campaignId) return;
  try {
    const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    const context = contextForCharacter(character, draft);
    const derived = computeCharacter(draft, context);
    const end = resolveEndOfTurn(draft, derived.maxHp, { labelPrefix: character.name });
    const affliction = resolveAfflictionTurnEnd(end.draft, derived.saves, {
      labelPrefix: character.name,
      saveUpgrades: derived.saveUpgrades,
    });
    // Frightened and explicit round durations tick after the turn's damage
    // and affliction saves have resolved.
    const ticked = tickConditionsWithNotes(affliction.draft.play.conditions);
    const nextDraft = ticked.notes.length
      ? {
          ...affliction.draft,
          play: { ...affliction.draft.play, conditions: ticked.conditions },
        }
      : affliction.draft;
    const changed = end.changed || affliction.changed || ticked.notes.length > 0;
    if (changed) {
      applyCharacterTurnDraft(io, campaignId, character.id, token.id, nextDraft);
    }
    const lines = [
      `${character.name} - end of turn`,
      ...end.notes,
      ...affliction.notes,
      ...ticked.notes,
      ...automationRollLines([
        ...end.rolls.map((roll) => roll.damage),
        ...end.rolls.flatMap((roll) => (roll.flatCheck ? [roll.flatCheck] : [])),
        ...affliction.rolls,
      ]),
    ];
    if (changed || lines.length > 1) {
      postCombatAutomation(io, campaignId, lines, tokenAudience(campaignId, token));
    }
  } catch {
    // A malformed draft must not block the turn advance.
  }
}

function resolveCharacterStartOfTurn(
  io: TypedServer,
  campaignId: string,
  token: TokenRow
): PendingStartChoice | null {
  if (!token.character_id) return null;
  const character = getCharacter(token.character_id);
  if (!character) return null;
  if (character.campaign_id && character.campaign_id !== campaignId) return null;
  try {
    const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    const context = contextForCharacter(character, draft);
    const derived = computeCharacter(draft, context);
    const start = resolveStartOfTurn(draft, derived.maxHp, {
      labelPrefix: character.name,
      deferRecoveryChoice: true,
    });
    if (start.changed) {
      applyCharacterTurnDraft(io, campaignId, character.id, token.id, start.draft);
    }
    const lines = [
      `${character.name} - start of turn`,
      ...start.notes,
      ...automationRollLines(start.recovery ? [start.recovery] : []),
    ];
    if (start.changed || lines.length > 1) {
      postCombatAutomation(io, campaignId, lines, tokenAudience(campaignId, token));
    }
    if (start.pendingRecovery) {
      return {
        kind: "dying",
        characterId: character.id,
        tokenId: token.id,
        heroPoints: start.pendingRecovery.heroPoints,
        recoveryDc: start.pendingRecovery.recoveryDc,
      };
    }
  } catch {
    // A malformed draft must not block the turn advance.
  }
  return null;
}

function resolveUnlinkedTokenEndOfTurn(io: TypedServer, campaignId: string, token: TokenRow): void {
  if (token.character_id) {
    resolveCharacterEndOfTurn(io, campaignId, token);
    return;
  }
  const effects = normalizeTokenTurnEffects(parseJson(token.turn_effects, {}));
  const conditions = normalizeTokenConditions(parseJson(token.conditions, []));
  const hadSuppression = tokenHasRegenerationSuppressed(conditions);
  const dead = conditions.some(
    (condition) =>
      condition.name
        .trim()
        .toLowerCase()
        .replace(/\s+\d+$/, "") === "dead"
  );
  const monster = token.monster_id
    ? (monsters.find((entry) => entry.id === token.monster_id) ?? null)
    : null;
  const result = resolveTokenEndOfTurn(
    effects,
    {
      labelPrefix: token.name,
      adjustDamage: monster
        ? (amount, damageType) => {
            const defenses = applyDamageDefenses({
              amount,
              damageType,
              traits: monster.traits,
              immunities: monster.immunities,
              weaknesses: monster.weaknesses,
              resistances: monster.resistances,
            });
            return {
              amount: defenses.amount,
              notes: defenses.notes.map((note) => `${note} (persistent ${damageType}).`),
            };
          }
        : undefined,
    },
    dead
  );
  const lines = [`${token.name} - end of turn`];
  if (result.totalDamage) lines.push(`Persistent damage: ${result.totalDamage}.`);
  lines.push(...result.notes);
  for (const roll of result.rolls) {
    if (roll.ended) lines.push(`Persistent ${roll.instance.type} ends.`);
  }
  lines.push(
    ...automationRollLines(
      result.rolls.flatMap((roll) => [roll.damage, ...(roll.flatCheck ? [roll.flatCheck] : [])])
    )
  );
  let nextHp = token.hp_current;
  let nextConditions = conditions;
  if (result.changed) {
    if (token.hp_max !== null && result.totalDamage > 0) {
      const state = applyHpEditToState(
        {
          hp: token.hp_current ?? token.hp_max,
          conditions,
          regeneration: effects.regeneration,
          regenerationActive: effects.regenerationActive,
          regenerationDeactivatedBy: effects.regenerationDeactivatedBy,
        },
        token.hp_max,
        {
          type: "damage",
          amount: result.totalDamage,
          damageTypes: [
            ...new Set(
              result.rolls
                .filter((roll) => roll.appliedDamage > 0)
                .map((roll) => roll.instance.type)
            ),
          ],
        }
      );
      nextHp = state.draft.play.hp ?? token.hp_max;
      nextConditions = state.draft.play.conditions;
      lines.push(...state.notes);
    }
  }
  const ticked = tickConditionsWithNotes(nextConditions);
  let conditionChanged = ticked.notes.length > 0;
  if (ticked.notes.length) {
    nextConditions = ticked.conditions;
    lines.push(...ticked.notes);
  }
  // Suppression lasts through this turn, including its start-of-turn recovery
  // check. Matching persistent damage during this turn keeps it for the next one.
  if (hadSuppression && tokenHasRegenerationSuppressed(nextConditions)) {
    const deactivatedBy = normalizeDamageTypeList(effects.regenerationDeactivatedBy);
    const renewed =
      result.totalDamage > 0 &&
      result.rolls.some(
        (roll) =>
          roll.appliedDamage > 0 && deactivatedBy.includes(normalizeDamageType(roll.instance.type))
      );
    if (!renewed) {
      nextConditions = clearRegenerationSuppression(nextConditions);
      lines.push("Regeneration suppression ends.");
      conditionChanged = true;
    }
  }
  if (result.changed || conditionChanged) {
    db.prepare(
      "UPDATE tokens SET hp_current = ?, conditions = ?, turn_effects = ?, updated_at = ? WHERE id = ?"
    ).run(
      nextHp,
      JSON.stringify(nextConditions),
      JSON.stringify({ ...effects, persistentDamage: result.remaining }),
      now(),
      token.id
    );
    const refreshed = tokenRow(token.id);
    if (refreshed) {
      socketTokenEvents(io, campaignId).updated(
        tokenWithOwner(refreshed),
        Boolean(refreshed.hidden)
      );
    }
    mirrorCompanionToken(io, campaignId, token.id);
  }
  if (result.changed || lines.length > 1) {
    postCombatAutomation(io, campaignId, lines, tokenAudience(campaignId, token));
  }
}

function resolveCombatantEndOfTurn(
  io: TypedServer,
  campaignId: string,
  entry: InitiativeEntry
): void {
  if (!entry.tokenId) return;
  if (entry.groupId) {
    const anchor = tokenRow(entry.tokenId);
    const sceneId = entry.sceneId ?? anchor?.scene_id ?? "";
    if (!sceneId) return;
    for (const token of groupTokens(sceneId, entry.groupId)) {
      if (token.character_id) resolveCharacterEndOfTurn(io, campaignId, token);
      else resolveUnlinkedTokenEndOfTurn(io, campaignId, token);
    }
    return;
  }
  const token = tokenRow(entry.tokenId);
  if (!token) return;
  if (token.character_id) resolveCharacterEndOfTurn(io, campaignId, token);
  else resolveUnlinkedTokenEndOfTurn(io, campaignId, token);
}

function resolveUnlinkedTokenStartOfTurn(
  io: TypedServer,
  campaignId: string,
  token: TokenRow
): void {
  if (token.hp_max === null) return;
  const effects = normalizeTokenTurnEffects(parseJson(token.turn_effects, {}));
  const conditions = normalizeTokenConditions(parseJson(token.conditions, []));
  const draft = {
    play: {
      hp: token.hp_current ?? token.hp_max,
      tempHp: 0,
      conditions,
      heroPoints: 0,
      focusPoints: 0,
      afflictions: [],
      persistentDamage: [],
      xp: 0,
      shieldRaised: false,
      fastHealing: effects.fastHealing,
      fastHealingActive: effects.fastHealingActive,
      fastHealingNote: effects.fastHealingNote,
      regeneration: effects.regeneration,
      regenerationActive: effects.regenerationActive,
      regenerationNote: effects.regenerationNote,
      regenerationDeactivatedBy: effects.regenerationDeactivatedBy,
    },
  } as unknown as CharacterDraft;
  const start = resolveStartOfTurn(draft, token.hp_max, { labelPrefix: token.name });
  if (start.changed) {
    db.prepare("UPDATE tokens SET hp_current = ?, conditions = ?, updated_at = ? WHERE id = ?").run(
      start.draft.play.hp ?? token.hp_max,
      JSON.stringify(start.draft.play.conditions),
      now(),
      token.id
    );
    const refreshed = tokenRow(token.id);
    if (refreshed) {
      socketTokenEvents(io, campaignId).updated(
        tokenWithOwner(refreshed),
        Boolean(refreshed.hidden)
      );
    }
    mirrorCompanionToken(io, campaignId, token.id);
  }
  const lines = [
    `${token.name} - start of turn`,
    ...start.notes,
    ...automationRollLines(start.recovery ? [start.recovery] : []),
  ];
  if (start.changed || lines.length > 1) {
    postCombatAutomation(io, campaignId, lines, tokenAudience(campaignId, token));
  }
}

function resolveCombatantStartOfTurn(
  io: TypedServer,
  campaignId: string,
  entry: InitiativeEntry
): PendingStartChoice | null {
  if (!entry.tokenId || entry.pending) return null;
  if (entry.groupId) {
    const anchor = tokenRow(entry.tokenId);
    const sceneId = entry.sceneId ?? anchor?.scene_id ?? "";
    if (!sceneId) return null;
    let pending: PendingStartChoice | null = null;
    for (const token of groupTokens(sceneId, entry.groupId)) {
      if (token.character_id) {
        const choice = resolveCharacterStartOfTurn(io, campaignId, token);
        if (!pending && choice) pending = choice;
      } else {
        resolveUnlinkedTokenStartOfTurn(io, campaignId, token);
      }
    }
    return pending;
  }
  const token = tokenRow(entry.tokenId);
  if (!token) return null;
  if (token.character_id) return resolveCharacterStartOfTurn(io, campaignId, token);
  resolveUnlinkedTokenStartOfTurn(io, campaignId, token);
  return null;
}

/** Persist a pending start-of-turn choice and refresh the initiative bar. */
function setPendingStart(
  io: TypedServer,
  campaignId: string,
  entryId: string,
  pending: PendingStartChoice | null
): void {
  const state = ensureState(campaignId);
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  const entry = entries.find((candidate) => candidate.id === entryId);
  if (!entry) return;
  entry.pendingStart = pending;
  db.prepare("UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?").run(
    JSON.stringify(entries),
    now(),
    campaignId
  );
  broadcastInitiative(io, campaignId, ensureState(campaignId));
}

function resolvePendingStartChoice(
  io: TypedServer,
  campaignId: string,
  entry: InitiativeEntry,
  choice: "heroic-recovery" | "recovery-check",
  userId: string
): { ok: boolean; error?: string } {
  const pending = entry.pendingStart;
  if (!pending || pending.kind !== "dying") {
    return { ok: false, error: "No start-of-turn choice is pending." };
  }
  const role = getCampaignRole(campaignId, userId);
  if (!role) return { ok: false, error: "You're not a member of that campaign." };
  if (role !== "gm" && entry.ownerId !== userId) {
    return { ok: false, error: "You can't resolve that combatant's turn." };
  }
  const character = getCharacter(pending.characterId);
  if (!character) {
    setPendingStart(io, campaignId, entry.id, null);
    return {
      ok: false,
      error:
        "That character no longer exists. The start-of-turn choice was cleared; end the turn again.",
    };
  }
  if (character.campaign_id && character.campaign_id !== campaignId) {
    setPendingStart(io, campaignId, entry.id, null);
    return {
      ok: false,
      error:
        "That character is not part of this campaign. The start-of-turn choice was cleared; end the turn again.",
    };
  }
  if (role !== "gm" && !canEditCharacter(character, userId)) {
    return { ok: false, error: "You can't resolve that character's turn." };
  }
  const token = tokenRow(pending.tokenId);
  if (!token || token.character_id !== character.id) {
    setPendingStart(io, campaignId, entry.id, null);
    return {
      ok: false,
      error:
        "That combatant is no longer on the table. The start-of-turn choice was cleared; end the turn again.",
    };
  }
  try {
    const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
    if (dyingValue(draft) <= 0) {
      setPendingStart(io, campaignId, entry.id, null);
      return { ok: true };
    }
    const lines = [`${character.name} - start of turn`];
    let nextDraft: CharacterDraft;
    if (choice === "heroic-recovery") {
      const result = applyHeroicRecovery(draft);
      if (!result.applied) {
        if (result.reason === "no-hero-points") {
          return { ok: false, error: "No Hero Points remain." };
        }
        setPendingStart(io, campaignId, entry.id, null);
        return { ok: true };
      }
      nextDraft = result.draft;
      lines.push(...result.notes);
    } else {
      const recovery = rollFormula("1d20", {
        dc: recoveryDcForDraft(draft, dyingValue(draft)),
        label: `${character.name} · Dying recovery check`,
      });
      const result = applyDyingRecovery(draft, recovery.degree ?? "failure", {
        regenerationActive: characterRegenerationActive(draft.play),
      });
      nextDraft = result.draft;
      lines.push(...result.notes, ...automationRollLines([recovery]));
    }
    applyCharacterTurnDraft(io, campaignId, character.id, pending.tokenId, nextDraft);
    setPendingStart(io, campaignId, entry.id, null);
    postCombatAutomation(io, campaignId, lines, tokenAudience(campaignId, token));
    return { ok: true };
  } catch {
    return { ok: false, error: "That character's start of turn could not be resolved." };
  }
}

/** Collect the combatants whose turn automation may change persistent state. */
function turnUndoTokenIds(entries: InitiativeEntry[], indexes: number[]): Set<string> {
  const ids = new Set<string>();
  for (const index of indexes) {
    const entry = entries[index];
    if (!entry) continue;
    if (entry.tokenId) ids.add(entry.tokenId);
    if (!entry.groupId) continue;
    const anchor = entry.tokenId ? tokenRow(entry.tokenId) : null;
    const sceneId = entry.sceneId ?? anchor?.scene_id ?? "";
    if (!sceneId) continue;
    for (const token of groupTokens(sceneId, entry.groupId)) ids.add(token.id);
  }
  return ids;
}

/** Capture one step of turn automation so the GM can restore it exactly once. */
function buildTurnUndoSnapshot(
  campaignId: string,
  entries: InitiativeEntry[],
  state: { round: number; turn_index: number },
  outgoingIndex: number,
  incomingIndex: number,
  nextRound: number,
  kind: TurnUndoKind
): TurnUndoSnapshot {
  const outgoing = entries[outgoingIndex] ?? null;
  const tokens: TurnUndoTokenSnapshot[] = [];
  const characters: TurnUndoCharacterSnapshot[] = [];
  const seenCharacters = new Set<string>();
  for (const tokenId of turnUndoTokenIds(entries, [outgoingIndex, incomingIndex])) {
    const token = tokenRow(tokenId);
    if (!token) continue;
    tokens.push({
      id: token.id,
      hpMax: token.hp_max,
      hpCurrent: token.hp_current,
      ac: token.ac,
      conditions: token.conditions,
      turnEffects: token.turn_effects,
    });
    if (!token.character_id || seenCharacters.has(token.character_id)) continue;
    seenCharacters.add(token.character_id);
    const character = getCharacter(token.character_id);
    if (!character) continue;
    if (character.campaign_id && character.campaign_id !== campaignId) continue;
    characters.push({
      id: character.id,
      tokenId: token.id,
      data: character.data,
      revision: character.revision,
    });
  }

  const templates: TurnUndoSnapshot["templates"] = [];
  if (nextRound > state.round) {
    const scenes = db
      .prepare("SELECT * FROM scenes WHERE campaign_id = ?")
      .all(campaignId) as SceneRow[];
    for (const scene of scenes) {
      const current = normalizeAoeTemplates(parseJson(scene.templates, []));
      // Mirror unexpiredAoeTemplates so only templates actually removed by the
      // round advance are re-added on undo.
      const expiring = current.filter(
        (entry) =>
          entry.expiresRound !== null &&
          entry.expiresRound !== undefined &&
          entry.expiresRound < nextRound
      );
      if (expiring.length) templates.push({ sceneId: scene.id, templates: expiring });
    }
  }

  return {
    createdAt: now(),
    kind,
    label: kind === "round" ? `round ${state.round}` : (outgoing?.name ?? "turn"),
    round: state.round,
    turnIndex: state.turn_index,
    activeEntryId: entries[state.turn_index]?.id ?? null,
    pendingStart: Object.fromEntries(
      entries.map((entry) => [entry.id, entry.pendingStart ?? null])
    ),
    tokens,
    characters,
    templates,
  };
}

/** Restore the last turn snapshot and broadcast every changed table row. */
function restoreTurnUndo(io: TypedServer, campaignId: string): { ok: boolean; error?: string } {
  const snapshot = loadTurnUndo(campaignId);
  if (!snapshot) return { ok: false, error: "There is no turn to undo." };

  // Refuse to overwrite anything that changed after the automation snapshot was
  // stamped. Without this, a player edit made between End turn and Undo would
  // be silently replaced by the older sheet data.
  for (const saved of snapshot.tokens) {
    const token = tokenRow(saved.id);
    if (!token || !sceneBelongs(token.scene_id, campaignId)) {
      return {
        ok: false,
        error: "A token was removed after that turn ended, so it cannot be undone safely.",
      };
    }
    if (saved.updatedAt !== undefined && token.updated_at !== saved.updatedAt) {
      return {
        ok: false,
        error: "A token changed after that turn ended, so it cannot be undone safely.",
      };
    }
  }
  for (const saved of snapshot.characters) {
    const character = getCharacter(saved.id);
    if (!character) {
      return {
        ok: false,
        error: "A character was removed after that turn ended, so it cannot be undone safely.",
      };
    }
    if (saved.revision !== undefined && character.revision !== saved.revision) {
      return {
        ok: false,
        error: "A character sheet changed after that turn ended, so it cannot be undone safely.",
      };
    }
  }

  const currentState = ensureState(campaignId);
  const currentEntries = serializeInitiative(JSON.parse(currentState.initiative || "[]"));
  if (snapshot.activeEntryId) {
    const restoredIndex = currentEntries.findIndex((entry) => entry.id === snapshot.activeEntryId);
    if (restoredIndex < 0) {
      return {
        ok: false,
        error: "The active combatant left the initiative order, so that turn cannot be undone.",
      };
    }
  }

  const updatedTokens: TokenRow[] = [];
  const characterUpdates: {
    characterId: string;
    draft: CharacterDraft;
    summary: CharacterSummary;
    tokenId: string;
  }[] = [];
  const restoredSceneIds = new Set<string>();

  transaction(() => {
    for (const saved of snapshot.tokens) {
      const token = tokenRow(saved.id);
      if (!token || !sceneBelongs(token.scene_id, campaignId)) continue;
      db.prepare(
        "UPDATE tokens SET hp_max = ?, hp_current = ?, ac = ?, conditions = ?, turn_effects = ?, updated_at = ? WHERE id = ?"
      ).run(
        saved.hpMax,
        saved.hpCurrent,
        saved.ac,
        saved.conditions,
        saved.turnEffects,
        now(),
        token.id
      );
      const refreshed = tokenRow(token.id);
      if (refreshed) updatedTokens.push(refreshed);
    }

    for (const saved of snapshot.characters) {
      const character = getCharacter(saved.id);
      if (!character) continue;
      if (character.campaign_id && character.campaign_id !== campaignId) continue;
      try {
        const draft = normalizeCharacterDraft(JSON.parse(saved.data), character.name);
        const summary = characterSummary(draft, contextForCharacter(character, draft));
        db.prepare(
          "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
        ).run(JSON.stringify(draft), JSON.stringify(summary), now(), character.id);
        characterUpdates.push({
          characterId: character.id,
          draft,
          summary,
          tokenId: saved.tokenId,
        });
      } catch {
        // A malformed saved draft must not make the rest of the undo fail.
      }
    }

    const current = ensureState(campaignId);
    const entries = serializeInitiative(JSON.parse(current.initiative || "[]"));
    for (const entry of entries) {
      if (!Object.prototype.hasOwnProperty.call(snapshot.pendingStart, entry.id)) continue;
      entry.pendingStart = snapshot.pendingStart[entry.id] ?? null;
    }
    // Reordering within the same round is allowed, so restore the combatant by
    // identity instead of reusing an old numeric position.
    const restoredIndex = snapshot.activeEntryId
      ? entries.findIndex((entry) => entry.id === snapshot.activeEntryId)
      : -1;
    const turnIndex =
      restoredIndex >= 0
        ? restoredIndex
        : Math.min(
            Math.max(0, Math.trunc(snapshot.turnIndex) || 0),
            Math.max(0, entries.length - 1)
          );
    const round = Math.max(0, Math.trunc(snapshot.round) || 0);
    db.prepare(
      "UPDATE campaign_state SET initiative = ?, round = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
    ).run(JSON.stringify(entries), round, turnIndex, now(), campaignId);

    for (const saved of snapshot.templates) {
      const scene = sceneBelongs(saved.sceneId, campaignId);
      if (!scene || !Array.isArray(saved.templates) || !saved.templates.length) continue;
      const currentTemplates = normalizeAoeTemplates(parseJson(scene.templates, []));
      const existingIds = new Set(
        currentTemplates
          .map((entry) => entry.id)
          .filter((entryId): entryId is string => Boolean(entryId))
      );
      const restored = saved.templates.filter((entry) => !entry.id || !existingIds.has(entry.id));
      if (!restored.length) continue;
      const next = normalizeAoeTemplates([...currentTemplates, ...restored]);
      db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(next),
        now(),
        scene.id
      );
      restoredSceneIds.add(scene.id);
    }

    clearTurnUndo(campaignId);
  });

  for (const token of updatedTokens) {
    socketTokenEvents(io, campaignId).updated(tokenWithOwner(token), Boolean(token.hidden));
  }
  for (const update of characterUpdates) {
    const token = update.tokenId ? tokenRow(update.tokenId) : null;
    emitCharacterUpdated(io, campaignId, update.characterId, update.draft, update.summary, token);
  }
  // Restored companion HP has to land on the roster too, after any owner
  // sheet restore above so the older sheet data cannot overwrite it.
  for (const token of updatedTokens) {
    if (token.companion_id) mirrorCompanionToken(io, campaignId, token.id);
  }
  for (const sceneId of restoredSceneIds) {
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) continue;
    broadcastSceneTemplates(
      io,
      campaignId,
      sceneId,
      normalizeAoeTemplates(parseJson(scene.templates, []))
    );
  }
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  touchCampaign(campaignId);
  postCombatAutomation(
    io,
    campaignId,
    [
      snapshot.kind === "round"
        ? "The GM undid the previous end of round."
        : `The GM undid the previous end of turn${snapshot.label ? ` (${snapshot.label})` : ""}.`,
    ],
    "all"
  );
  return { ok: true };
}

/**
 * Delete one or more tokens as a single undoable action. Bulk delete used to
 * emit one token:delete per row, but the one-step undo slot only kept the last
 * snapshot, so every earlier token was lost.
 */
export function deleteCampaignTokens(
  io: TypedServer,
  app: FastifyInstance,
  campaignId: string,
  tokenIds: string[],
  options: { automatic?: boolean; persist?: () => void } = {}
): void {
  const unique = [
    ...new Set(
      tokenIds.filter((tokenId): tokenId is string => typeof tokenId === "string" && tokenId !== "")
    ),
  ].slice(0, 200);
  if (!unique.length) return;
  const rows = unique
    .map((tokenId) => tokenRow(tokenId))
    .filter((row): row is TokenRow => Boolean(row));
  const tokens = rows.filter((row) => Boolean(sceneBelongs(row.scene_id, campaignId)));
  if (!tokens.length) return;

  const ids = new Set(tokens.map((row) => row.id));
  const placeholders = tokens.map(() => "?").join(", ");
  const groupSurvivors = new Map<string, string>();
  for (const row of tokens) {
    if (!row.group_id) continue;
    const key = `${row.scene_id}:${row.group_id}`;
    if (groupSurvivors.has(key)) continue;
    const remaining = db
      .prepare(
        `SELECT id FROM tokens
         WHERE group_id = ? AND scene_id = ? AND id NOT IN (${placeholders})
         ORDER BY sort_order ASC, created_at ASC LIMIT 1`
      )
      .get(row.group_id, row.scene_id, ...ids) as { id: string } | undefined;
    if (remaining) groupSurvivors.set(key, remaining.id);
  }

  const riders = new Map<string, { id: string; mountedOnId: string | null }>();
  for (const row of tokens) {
    for (const rider of mountedRiders(row.id)) {
      if (ids.has(rider.id) || riders.has(rider.id)) continue;
      riders.set(rider.id, { id: rider.id, mountedOnId: rider.mounted_on_id });
    }
  }

  const ts = now();
  const affectedSceneIds = [...new Set(tokens.map((row) => row.scene_id))];
  const beforeStates = new Map<string, SceneVisibilityState | null>();
  for (const sceneId of affectedSceneIds) {
    beforeStates.set(sceneId, loadSceneVisibilityState(sceneId));
  }
  transaction(() => {
    for (const rider of riders.values()) {
      db.prepare("UPDATE tokens SET mounted_on_id = NULL, updated_at = ? WHERE id = ?").run(
        ts,
        rider.id
      );
    }
    db.prepare(`DELETE FROM tokens WHERE id IN (${placeholders})`).run(...ids);
    options.persist?.();
  });

  const state = ensureState(campaignId);
  const allEntries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  let entriesChanged = false;
  for (const entry of allEntries) {
    if (entry.pendingStart && ids.has(entry.pendingStart.tokenId)) {
      entry.pendingStart = null;
      entriesChanged = true;
    }
  }
  const activeId = allEntries[state.turn_index]?.id ?? null;
  const entries = allEntries.filter((entry) => {
    if (!entry.tokenId || !ids.has(entry.tokenId)) return true;
    const survivor = entry.groupId
      ? groupSurvivors.get(`${entry.sceneId ?? ""}:${entry.groupId}`)
      : undefined;
    if (survivor) {
      entry.tokenId = survivor;
      entriesChanged = true;
      return true;
    }
    return false;
  });
  if (entries.length !== allEntries.length) entriesChanged = true;
  let initiativeUndo: {
    before: string;
    beforeTurnIndex: number;
    after: string;
    afterTurnIndex: number;
  } | null = null;
  if (entriesChanged) {
    const nextTurn = activeId
      ? Math.max(
          0,
          entries.findIndex((entry) => entry.id === activeId)
        )
      : 0;
    initiativeUndo = {
      before: state.initiative,
      beforeTurnIndex: state.turn_index,
      after: JSON.stringify(entries),
      afterTurnIndex: nextTurn,
    };
    db.prepare(
      "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
    ).run(JSON.stringify(entries), nextTurn, now(), campaignId);
    broadcastInitiative(io, campaignId, ensureState(campaignId));
  }

  if (!options.automatic)
    offerUndo(app, campaignId, {
      kind: "token-delete",
      label: tokens.length > 1 ? "bulk token delete" : "token delete",
      sceneId: tokens[0].scene_id,
      tokens,
      riders: [...riders.values()],
      initiative: initiativeUndo,
    });

  for (const sceneId of affectedSceneIds) {
    const changes: TokenChange[] = [];
    for (const row of tokens) {
      if (row.scene_id !== sceneId) continue;
      changes.push({
        kind: "deleted",
        row,
        payload: { tokenId: row.id, sceneId: row.scene_id },
      });
    }
    for (const rider of riders.values()) {
      const updated = tokenRow(rider.id);
      if (updated && updated.scene_id === sceneId) {
        changes.push({ kind: "updated", row: updated });
      }
    }
    const visibilityChanged = emitSceneTokenChanges(
      io,
      campaignId,
      beforeStates.get(sceneId) ?? null,
      loadSceneVisibilityState(sceneId),
      changes
    );
    if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
  }
  touchCampaign(campaignId);
}

function expireThralls(io: TypedServer, app: FastifyInstance): void {
  const timestamp = now();
  const rows = db
    .prepare(
      `SELECT t.id, t.thrall, s.campaign_id FROM tokens t
     JOIN scenes s ON s.id = t.scene_id WHERE t.thrall IS NOT NULL`
    )
    .all() as { id: string; thrall: string; campaign_id: string }[];
  const expired = new Map<string, string[]>();
  for (const row of rows) {
    const thrall = normalizeThrallTokenData(parseJson(row.thrall, null));
    if (!thrall || thrall.expiresAt > timestamp) continue;
    const ids = expired.get(row.campaign_id) ?? [];
    ids.push(row.id);
    expired.set(row.campaign_id, ids);
  }
  for (const [campaignId, ids] of expired) {
    for (let offset = 0; offset < ids.length; offset += 200) {
      deleteCampaignTokens(io, app, campaignId, ids.slice(offset, offset + 200), {
        automatic: true,
      });
    }
  }
}

function removeEndedSummons(io: TypedServer, app: FastifyInstance): void {
  const rows = db
    .prepare(
      `SELECT t.id, t.summon, t.owner_id, s.campaign_id FROM tokens t
       JOIN scenes s ON s.id = t.scene_id WHERE t.summon IS NOT NULL`
    )
    .all() as { id: string; summon: string; owner_id: string | null; campaign_id: string }[];
  const ended = new Map<string, string[]>();
  for (const row of rows) {
    const [characterId, spellId, castId] = parseJson<[string?, string?, string?]>(row.summon, []);
    const character = characterId ? getCharacter(characterId) : null;
    if (
      character?.campaign_id === row.campaign_id &&
      character.user_id === row.owner_id &&
      getMembership(row.campaign_id, character.user_id) &&
      normalizeCharacterDraft(
        parseJson(character.data, {}),
        character.name
      ).play.sustainedSpells.some((entry) => entry.spellId === spellId && entry.id === castId)
    )
      continue;
    const ids = ended.get(row.campaign_id) ?? [];
    ids.push(row.id);
    ended.set(row.campaign_id, ids);
  }
  for (const [campaignId, ids] of ended) {
    for (let offset = 0; offset < ids.length; offset += 200) {
      deleteCampaignTokens(io, app, campaignId, ids.slice(offset, offset + 200), {
        automatic: true,
      });
    }
  }
}

/** Advance the active marker, wrapping into the next round. */
function advanceInitiativeTurn(io: TypedServer, campaignId: string, direction: 1 | -1): boolean {
  const state = ensureState(campaignId);
  if (state.round === 0) return false;
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  if (!entries.length) return false;
  clearGeneralUndo(io, campaignId);
  const previous = entries[state.turn_index] ?? null;
  let turn = state.turn_index + direction;
  let round = state.round;
  if (turn >= entries.length) {
    turn = 0;
    round += 1;
  } else if (turn < 0) {
    turn = entries.length - 1;
    round = Math.max(1, round - 1);
  }
  if (direction === 1 && previous) {
    saveTurnUndo(
      campaignId,
      buildTurnUndoSnapshot(campaignId, entries, state, state.turn_index, turn, round, "turn")
    );
    // A turn resumed from Delay already resolved its end-of-turn effects
    // when the creature delayed.
    if (!previous.resumedFromDelay) resolveCombatantEndOfTurn(io, campaignId, previous);
  }
  db.prepare(
    "UPDATE campaign_state SET turn_index = ?, round = ?, updated_at = ? WHERE campaign_id = ?"
  ).run(turn, round, now(), campaignId);
  const startsResumedTurn =
    direction === 1 &&
    Boolean(entries[turn]?.resumedFromDelay) &&
    entries[turn]?.id !== previous?.id;
  if (direction === 1) applyTurnStartFlags(campaignId, turn, previous?.id ?? null);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  if (round > state.round) expireCampaignTemplates(io, campaignId, round);
  if (direction === 1 && round > 0 && !startsResumedTurn) {
    const nextEntries = serializeInitiative(JSON.parse(ensureState(campaignId).initiative || "[]"));
    const active = nextEntries[turn] ?? null;
    if (active) {
      const pendingStart = resolveCombatantStartOfTurn(io, campaignId, active);
      if (pendingStart) setPendingStart(io, campaignId, active.id, pendingStart);
    }
  }
  if (direction === 1 && previous) stampTurnUndo(campaignId);
  return true;
}

/**
 * Persist the flags that change when a turn begins: the ending combatant's
 * resumed-from-Delay marker is spent, and the new combatant's Ready/Delay
 * markers clear (see beginInitiativeTurn).
 */
function applyTurnStartFlags(campaignId: string, index: number, endedEntryId: string | null): void {
  const state = ensureState(campaignId);
  let entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  let changed = false;
  if (endedEntryId) {
    entries = entries.map((entry) => {
      if (entry.id !== endedEntryId || !entry.resumedFromDelay) return entry;
      changed = true;
      return { ...entry, resumedFromDelay: false };
    });
  }
  const begun = beginInitiativeTurn(entries, index);
  if (begun.changed) changed = true;
  if (!changed) return;
  db.prepare("UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?").run(
    JSON.stringify(begun.entries),
    now(),
    campaignId
  );
}

/** End the current round and begin the next one with full turn automation. */
function endInitiativeRound(io: TypedServer, campaignId: string): boolean {
  const state = ensureState(campaignId);
  if (state.round === 0) return false;
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  if (!entries.length) return false;
  clearGeneralUndo(io, campaignId);
  const current = entries[state.turn_index] ?? null;
  const nextRound = state.round + 1;
  saveTurnUndo(
    campaignId,
    buildTurnUndoSnapshot(campaignId, entries, state, state.turn_index, 0, nextRound, "round")
  );
  if (current && !current.resumedFromDelay) resolveCombatantEndOfTurn(io, campaignId, current);
  db.prepare(
    "UPDATE campaign_state SET round = ?, turn_index = 0, updated_at = ? WHERE campaign_id = ?"
  ).run(nextRound, now(), campaignId);
  applyTurnStartFlags(campaignId, 0, current?.id ?? null);
  broadcastInitiative(io, campaignId, ensureState(campaignId));
  expireCampaignTemplates(io, campaignId, nextRound);
  const nextEntries = serializeInitiative(JSON.parse(ensureState(campaignId).initiative || "[]"));
  if (nextEntries.length) {
    const pendingStart = resolveCombatantStartOfTurn(io, campaignId, nextEntries[0]);
    if (pendingStart) setPendingStart(io, campaignId, nextEntries[0].id, pendingStart);
  }
  stampTurnUndo(campaignId);
  return true;
}

/** Add a token placed during combat setup without restarting the encounter. */
function addTokenToSetup(io: TypedServer, campaignId: string, row: TokenRow): void {
  if (row.hidden) return;
  const state = ensureState(campaignId);
  if (state.round !== 0 || state.active_scene_id !== row.scene_id) return;
  const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
  if (row.group_id) {
    const members = groupTokens(row.scene_id, row.group_id);
    const existingIndex = entries.findIndex((entry) => entry.groupId === row.group_id);
    if (members.length > 1) {
      // Bulk monster creation inserts one token at a time. Rebuild the group
      // entry only after the member count changes so the chip shows xN.
      const groupEntry = initiativeEntryForGroup(members);
      const existing = existingIndex >= 0 ? entries[existingIndex] : null;
      if (existing) {
        if (existing.name === groupEntry.name && existing.tokenId === groupEntry.tokenId) return;
        groupEntry.id = existing.id;
        groupEntry.initiative = existing.initiative;
        groupEntry.pending = existing.pending;
        groupEntry.ownerId = existing.ownerId;
        entries[existingIndex] = groupEntry;
      } else {
        entries.push(groupEntry);
      }
    } else {
      if (existingIndex >= 0) return;
      entries.push(initiativeEntryForCombatToken(row, campaignId));
    }
  } else {
    if (entries.some((entry) => entry.tokenId === row.id)) return;
    entries.push(initiativeEntryForCombatToken(row, campaignId));
  }
  const sorted = sortInitiative(entries);
  db.prepare("UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?").run(
    JSON.stringify(sorted),
    now(),
    campaignId
  );
  broadcastInitiative(io, campaignId, ensureState(campaignId));
}

export function registerSocketServer(io: TypedServer, app: FastifyInstance): void {
  const sweepThralls = () => {
    try {
      expireThralls(io, app);
      removeEndedSummons(io, app);
    } catch (error) {
      app.log.error({ err: error }, "Could not remove expired temporary tokens");
    }
  };
  app.addHook("onReady", async () => sweepThralls());
  const thrallTimer = setInterval(sweepThralls, 1_000).unref();
  app.addHook("onClose", async () => clearInterval(thrallTimer));
  io.use((socket, next) => {
    const user = userFromCookieHeader(socket.handshake.headers.cookie);
    if (!user) return next(new Error("unauthorized"));
    const token = parseCookies(socket.handshake.headers.cookie)[SESSION_COOKIE];
    socket.data.user = {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      avatarUrl: user.avatar_url,
      isAdmin: Boolean(user.is_admin),
    };
    socket.data.sessionHash = token ? sha256(token) : "";
    socket.data.campaigns = new Set();
    next();
  });

  io.on("connection", (socket: TypedSocket) => {
    // Every authenticated socket joins its own room so account-level events
    // (join-request decisions, future notifications) work without campaign
    // membership. The room is derived from the authenticated session only.
    socket.join(userRoom(socket.data.user.id));

    const on = <E extends keyof ClientToServerEvents>(
      event: E,
      handler: ClientToServerEvents[E]
    ): void => onSocket(socket, event, handler);

    // CLI password resets and natural session expiry must eventually close
    // already-open sockets, not just future handshakes.
    const sessionTimer = setInterval(() => {
      try {
        if (socketSessionActive(socket)) return;
      } catch {
        return;
      }
      sendError(socket, "Your session expired. Sign in again.");
      socket.disconnect(true);
    }, 30_000);
    socket.on("disconnect", () => clearInterval(sessionTimer));

    on("campaign:join", ({ campaignId }, ack) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        sendError(socket, "You're not a member of that campaign.");
        ack?.({ ok: false });
        return;
      }
      socket.join(room(campaignId));
      socket.join(campaignUserRoom(campaignId, socket.data.user.id));
      if (role === "gm") socket.join(gmRoom(campaignId));
      else socket.leave(gmRoom(campaignId));
      socket.data.campaigns.add(campaignId);
      addPresence(socket, campaignId, role);
      emitPresence(io, campaignId);
      if (role === "gm") {
        socket.emit("campaign:undo-available", {
          label: loadUndo(campaignId)?.label ?? null,
        });
      }
      ack?.({ ok: true, role, presence: presenceList(campaignId) });
    });

    on("campaign:leave", ({ campaignId }) => {
      socket.leave(room(campaignId));
      socket.leave(gmRoom(campaignId));
      socket.leave(campaignUserRoom(campaignId, socket.data.user.id));
      socket.data.campaigns.delete(campaignId);
      removePresence(socket, campaignId);
      emitPresence(io, campaignId);
    });

    on("campaign:undo", ({ campaignId }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can undo." });
        return;
      }
      const snapshot = loadUndo(campaignId);
      if (!snapshot) {
        clearUndoOffer(app, campaignId);
        ack?.({ ok: false, error: "There is nothing to undo." });
        return;
      }
      let result;
      try {
        result = applyUndo(app, campaignId, snapshot);
      } catch {
        result = { ok: false as const, error: "Could not undo that action." };
      }
      clearUndoOffer(app, campaignId);
      if (result.ok) {
        logAudit({
          action: "campaign.undo",
          actor: socket.data.user,
          targetType: "campaign",
          targetId: campaignId,
          detail: result.label,
          request: { ip: socket.handshake.address },
        });
      }
      ack?.(result);
    });

    on("token:move", ({ campaignId, sceneId, tokenId, x, y }) => {
      const row = tokenRow(tokenId);
      if (!row || row.scene_id !== sceneId) return;
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) return;
      if (role !== "gm" && (row.owner_id !== socket.data.user.id || row.locked)) {
        sendError(socket, "You can only move your own unlocked token.");
        return;
      }
      // Movement is free and manual. The server only enforces ownership,
      // locks, and scene bounds; speed and walls are table judgement calls.
      const targetX = clamp(Number(x) || 0, 0, scene.width);
      const targetY = clamp(Number(y) || 0, 0, scene.height);
      const riders = mountedRiders(tokenId);
      const wasMounted = Boolean(row.mounted_on_id);
      const beforeRows = [row, ...riders.filter((rider) => rider.id !== row.id)];
      const before = beforeRows.map(tokenMoveRow);
      const beforeVisibilityState = loadSceneVisibilityState(sceneId);
      db.prepare(
        "UPDATE tokens SET x = ?, y = ?, mounted_on_id = NULL, updated_at = ? WHERE id = ?"
      ).run(targetX, targetY, now(), tokenId);
      // A rider and its mount share a square. Moving the mount carries every
      // rider along; moving a rider directly is a dismount.
      for (const rider of riders) {
        db.prepare("UPDATE tokens SET x = ?, y = ?, updated_at = ? WHERE id = ?").run(
          targetX,
          targetY,
          now(),
          rider.id
        );
      }
      const after = beforeRows
        .map((entry) => tokenRow(entry.id))
        .filter((entry): entry is TokenRow => Boolean(entry))
        .map(tokenMoveRow);
      if (
        role === "gm" &&
        before.length === after.length &&
        before.some(
          (entry, index) =>
            entry.x !== after[index].x ||
            entry.y !== after[index].y ||
            entry.mountedOnId !== after[index].mountedOnId
        )
      ) {
        const nowMs = Date.now();
        const existing = loadUndo(campaignId);
        if (
          existing?.kind === "token-move" &&
          existing.sceneId === sceneId &&
          nowMs - existing.createdAt < 500
        ) {
          // A group drag sends one token:move per selected token. Coalesce the
          // burst into one undo step instead of keeping only the last token.
          const beforeById = new Map(existing.before.map((entry) => [entry.id, entry]));
          for (const entry of before) {
            if (!beforeById.has(entry.id)) beforeById.set(entry.id, entry);
          }
          const afterById = new Map(existing.after.map((entry) => [entry.id, entry]));
          for (const entry of after) afterById.set(entry.id, entry);
          offerUndo(app, campaignId, {
            ...existing,
            before: [...beforeById.values()],
            after: [...afterById.values()],
          });
        } else {
          offerUndo(app, campaignId, {
            kind: "token-move",
            label: "token move",
            sceneId,
            before,
            after,
            createdAt: nowMs,
          });
        }
      }
      const afterVisibilityState = loadSceneVisibilityState(sceneId);
      const changes: TokenChange[] = [];
      const updatedRow = tokenRow(tokenId);
      if (updatedRow) {
        const payload = { tokenId, sceneId, x: targetX, y: targetY };
        if (wasMounted) {
          // token:moved carries no mountedOnId, so send the full token when a
          // direct rider move clears the link.
          changes.push({ kind: "updated", row: updatedRow });
        } else {
          changes.push({ kind: "moved", row: updatedRow, payload });
        }
      }
      for (const rider of riders) {
        const updatedRider = tokenRow(rider.id);
        if (updatedRider) {
          changes.push({
            kind: "moved",
            row: updatedRider,
            payload: { tokenId: rider.id, sceneId, x: targetX, y: targetY },
          });
        }
      }
      if (afterVisibilityState) {
        const visibilityChanged = emitSceneTokenChanges(
          io,
          campaignId,
          beforeVisibilityState,
          afterVisibilityState,
          changes
        );
        if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
      }
      touchCampaign(campaignId);
    });

    on("token:mount", ({ campaignId, riderId, mountId }, ack) => {
      const rider = tokenRow(riderId);
      if (!rider) {
        ack?.({ ok: false, error: "Token not found." });
        return;
      }
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        ack?.({ ok: false, error: "You're not a member of that campaign." });
        return;
      }
      const scene = sceneBelongs(rider.scene_id, campaignId);
      if (!scene) {
        ack?.({ ok: false, error: "That token is not on this campaign's table." });
        return;
      }
      if (role !== "gm" && scene.visible === 0) {
        ack?.({ ok: false, error: "That scene is hidden." });
        return;
      }
      if (role !== "gm" && (rider.owner_id !== socket.data.user.id || rider.locked)) {
        ack?.({ ok: false, error: "You can only move your own unlocked token." });
        return;
      }
      const beforeVisibilityState = loadSceneVisibilityState(rider.scene_id);
      if (!mountId) {
        if (!rider.mounted_on_id) {
          ack?.({ ok: true });
          return;
        }
        db.prepare("UPDATE tokens SET mounted_on_id = NULL, updated_at = ? WHERE id = ?").run(
          now(),
          riderId
        );
        const updated = tokenRow(riderId);
        if (updated) {
          const afterVisibilityState = loadSceneVisibilityState(rider.scene_id);
          if (afterVisibilityState) {
            const visibilityChanged = emitSceneTokenChanges(
              io,
              campaignId,
              beforeVisibilityState,
              afterVisibilityState,
              [{ kind: "updated", row: updated }]
            );
            if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
          } else {
            socketTokenEvents(io, campaignId).updated(
              tokenWithOwner(updated),
              Boolean(updated.hidden)
            );
          }
        }
        ack?.({ ok: true });
        touchCampaign(campaignId);
        return;
      }

      const mount = tokenRow(mountId);
      if (!mount) {
        ack?.({ ok: false, error: "That mount no longer exists." });
        return;
      }
      const sceneTokens = db
        .prepare("SELECT * FROM tokens WHERE scene_id = ?")
        .all(rider.scene_id) as TokenRow[];
      const reason = mountBlockReason(
        mountTokenFor(rider),
        mountTokenFor(mount),
        sceneTokens.map(mountTokenFor)
      );
      if (reason) {
        ack?.({ ok: false, error: reason });
        return;
      }
      db.prepare(
        "UPDATE tokens SET mounted_on_id = ?, x = ?, y = ?, updated_at = ? WHERE id = ?"
      ).run(mountId, mount.x, mount.y, now(), riderId);
      const updated = tokenRow(riderId);
      if (updated) {
        const afterVisibilityState = loadSceneVisibilityState(rider.scene_id);
        if (afterVisibilityState) {
          const visibilityChanged = emitSceneTokenChanges(
            io,
            campaignId,
            beforeVisibilityState,
            afterVisibilityState,
            [{ kind: "updated", row: updated }]
          );
          if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
        } else {
          socketTokenEvents(io, campaignId).updated(
            tokenWithOwner(updated),
            Boolean(updated.hidden)
          );
        }
      }
      ack?.({ ok: true });
      touchCampaign(campaignId);
    });

    on("token:create", ({ campaignId, sceneId, token }, ack) => {
      const created = createToken(socket, io, campaignId, sceneId, token ?? {});
      ack?.(created);
    });

    on("thrall:create", ({ campaignId, characterId, count, size }, ack) => {
      const result = createThrallTokens(socket, io, campaignId, characterId, count, size);
      if (!result.ok && result.error) sendError(socket, result.error);
      ack?.(result);
    });

    on("summon:create", (payload, ack) => {
      // Create first: `ack?.(create())` would skip the summon without an ack.
      const result = createSpellSummon(socket, io, payload);
      ack?.(result);
    });

    on("token:update", ({ campaignId, token, expected }) => {
      if (!token?.id) return;
      const row = tokenRow(token.id);
      if (!row) return;
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) return;
      const scene = db
        .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
        .get(row.scene_id, campaignId) as SceneRow | undefined;
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) return;
      const isOwner = row.owner_id === socket.data.user.id;
      if (role !== "gm" && !isOwner) {
        sendError(socket, "You can't edit that token.");
        return;
      }
      // HP and conditions are absolute values in the patch, so an edit made
      // from a stale view would erase damage or a condition someone else just
      // applied. Refuse it and resend the current token to this editor.
      const stale = staleTokenFields(
        { hpCurrent: row.hp_current, conditions: parseJson(row.conditions, []) },
        expected
      );
      if (stale.length) {
        sendError(socket, `${row.name} changed while you were editing. Try again.`);
        const current = tokenWithOwner(row);
        socket.emit("token:updated", role === "gm" ? current : redactTokenForPlayers(current));
        return;
      }
      const updates: string[] = [];
      const values: (string | number | null)[] = [];
      const add = (column: string, value: string | number | null) => {
        updates.push(`${column} = ?`);
        values.push(value);
      };
      if (role === "gm") {
        if (token.name !== undefined) add("name", safeString(token.name, row.name, 80));
        if (token.x !== undefined) add("x", clamp(Number(token.x) || 0, 0, scene.width));
        if (token.y !== undefined) add("y", clamp(Number(token.y) || 0, 0, scene.height));
        if (token.size !== undefined) add("size", clamp(safeInt(token.size, row.size, 1, 6), 1, 6));
        if (token.visionRadius !== undefined) {
          add(
            "vision_radius",
            clamp(safeInt(token.visionRadius, row.vision_radius ?? 60, 0, 240), 0, 240)
          );
        }
        if (token.lightRadius !== undefined) {
          add(
            "light_radius",
            clamp(safeInt(token.lightRadius, row.light_radius ?? 0, 0, 240), 0, 240)
          );
        }
        if (token.lightColor !== undefined) {
          add("light_color", normalizeLightColor(token.lightColor));
        }
        if (token.visionMode !== undefined) {
          add("vision_mode", normalizeTokenVisionMode(token.visionMode));
        }
        if (token.color !== undefined) add("color", safeString(token.color, row.color, 30));
        // Linked characters own max HP. Token-level max HP is only editable for
        // unlinked NPC/monster tokens so the sheet cannot silently drift.
        if (token.hpMax !== undefined && !row.character_id) {
          add("hp_max", token.hpMax === null ? null : safeInt(token.hpMax, 0, 0, 1_000_000));
        }
        if (token.ac !== undefined)
          add("ac", token.ac === null ? null : safeInt(token.ac, 0, -100, 1000));
        if (token.initiativeBonus !== undefined) {
          add(
            "initiative_bonus",
            token.initiativeBonus === null ? null : safeInt(token.initiativeBonus, 0, -100, 1000)
          );
        }
        if (token.groupId !== undefined) {
          add("group_id", token.groupId ? safeString(token.groupId, "", 80) || null : null);
        }
        if (token.groupName !== undefined) {
          add("group_name", token.groupName ? safeString(token.groupName, "", 80) || null : null);
        }
        if (token.turnEffects !== undefined && !row.character_id) {
          add("turn_effects", JSON.stringify(normalizeTokenTurnEffects(token.turnEffects)));
        }
        if (token.hidden !== undefined) add("hidden", token.hidden ? 1 : 0);
        if (token.locked !== undefined) add("locked", token.locked ? 1 : 0);
        if (token.gmNotes !== undefined) add("gm_notes", sanitizeUserText(token.gmNotes, 4000));
        if (token.ownerId !== undefined) {
          const ownerId =
            token.ownerId && getMembership(campaignId, token.ownerId) ? token.ownerId : null;
          add("owner_id", ownerId);
        }
      }
      if (token.hpCurrent !== undefined) {
        add(
          "hp_current",
          token.hpCurrent === null ? null : safeInt(token.hpCurrent, 0, -1_000_000, 1_000_000)
        );
      }
      if (token.imageUrl !== undefined) {
        if (token.imageUrl === null || token.imageUrl === "") {
          add("image_url", null);
        } else {
          const imageUrl = safeString(token.imageUrl, "", 500);
          // Players may point a token at an uploaded asset, but arbitrary
          // remote URLs can leak the table's IPs to a third party.
          if (imageUrl && (role === "gm" || imageUrl.startsWith("/uploads/"))) {
            if (
              imageUrl !== row.image_url &&
              !canUseUploadReference(db, socket.data.user.id, campaignId, imageUrl)
            ) {
              sendError(
                socket,
                "That token image belongs to another campaign. Upload it here first."
              );
              return;
            }
            add("image_url", imageUrl);
          } else if (role !== "gm") {
            sendError(socket, "Use the Upload image button for token art.");
          }
        }
      }
      if (token.conditions !== undefined) {
        add("conditions", JSON.stringify(normalizeTokenConditions(token.conditions)));
      }
      if (!updates.length) return;
      const beforeVisibilityState = loadSceneVisibilityState(row.scene_id);
      values.push(now(), token.id);
      db.prepare(`UPDATE tokens SET ${updates.join(", ")}, updated_at = ? WHERE id = ?`).run(
        ...values
      );
      const updated = tokenRow(token.id);
      if (updated) {
        const afterVisibilityState = loadSceneVisibilityState(updated.scene_id);
        if (afterVisibilityState) {
          const visibilityChanged = emitSceneTokenChanges(
            io,
            campaignId,
            beforeVisibilityState,
            afterVisibilityState,
            [{ kind: "updated", row: updated }]
          );
          if (visibilityChanged) broadcastInitiative(io, campaignId, ensureState(campaignId));
        } else {
          socketTokenEvents(io, campaignId).updated(tokenWithOwner(updated), Boolean(row.hidden));
        }
      }
      if (token.hidden !== undefined && Boolean(token.hidden) !== Boolean(row.hidden)) {
        // Hiding a rolled combatant must remove it from the live player
        // initiative order immediately, not only after the next snapshot.
        broadcastInitiative(io, campaignId, ensureState(campaignId));
      }
      if (updated && (token.name !== undefined || token.groupName !== undefined)) {
        const state = ensureState(campaignId);
        const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
        const renamed = renameInitiativeEntries(entries, {
          tokenId: updated.id,
          name: updated.name,
          groupId: updated.group_id,
          groupName: updated.group_name,
        });
        if (renamed.some((entry, index) => entry.name !== entries[index]?.name)) {
          db.prepare(
            "UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?"
          ).run(JSON.stringify(renamed), now(), campaignId);
          broadcastInitiative(io, campaignId, ensureState(campaignId));
        }
      }
      // Conditions live on both the token and the sheet. Mirror table edits
      // back so a GM-applied Frightened or Prone changes the player's math.
      if (updated?.character_id && token.conditions !== undefined) {
        const character = getCharacter(updated.character_id);
        if (
          character &&
          canEditCharacter(character, socket.data.user.id) &&
          (!character.campaign_id || character.campaign_id === campaignId)
        ) {
          try {
            const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
            const beforeDerived = computeCharacter(draft, contextForCharacter(character, draft));
            const nextDraft = applyConditionChanges(
              draft,
              sheetConditionsFromToken(normalizeTokenConditions(parseJson(updated.conditions, []))),
              { maxHp: beforeDerived.maxHp }
            );
            const summary = characterSummary(nextDraft, contextForCharacter(character, nextDraft));
            db.prepare(
              "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
            ).run(JSON.stringify(nextDraft), JSON.stringify(summary), now(), character.id);
            // Mirror the refreshed sheet onto every linked token; otherwise a
            // condition edit leaves duplicate-scene tokens stale.
            const syncedRows = syncCharacterTokens(
              io,
              campaignId,
              character.id,
              nextDraft,
              summary
            );
            const synced = syncedRows.find((entry) => entry.id === updated.id) ?? updated;
            emitCharacterUpdated(io, campaignId, character.id, nextDraft, summary, synced);
          } catch {
            // A malformed draft shouldn't block the token update.
          }
        }
      }
      // A GM changing a linked token's HP is a table action; mirror it into
      // the character sheet so the player's next view is consistent.
      if (updated?.character_id && token.hpCurrent !== undefined) {
        const character = getCharacter(updated.character_id);
        if (
          character &&
          canEditCharacter(character, socket.data.user.id) &&
          (!character.campaign_id || character.campaign_id === campaignId)
        ) {
          try {
            const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
            const maxHp = computeCharacter(draft, contextForCharacter(character, draft)).maxHp;
            const result = applyHpEditToDraft(draft, maxHp, {
              type: "set",
              hp:
                updated.hp_current === null
                  ? null
                  : Math.max(0, Math.min(maxHp, Number(updated.hp_current))),
            });
            const nextDraft = result.draft;
            const summary = characterSummary(nextDraft, contextForCharacter(character, nextDraft));
            db.prepare(
              "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
            ).run(JSON.stringify(nextDraft), JSON.stringify(summary), now(), character.id);
            const syncedRows = syncCharacterTokens(
              io,
              campaignId,
              character.id,
              nextDraft,
              summary,
              { lifeOnly: true }
            );
            const refreshed = syncedRows.find((entry) => entry.id === token.id);
            emitCharacterUpdated(
              io,
              campaignId,
              character.id,
              nextDraft,
              summary,
              refreshed ?? updated ?? row
            );
          } catch {
            // A malformed draft shouldn't block the token update.
          }
        }
      } else if (!updated?.character_id && token.hpCurrent !== undefined) {
        const maxHp = updated?.hp_max ?? row.hp_max ?? null;
        if (maxHp !== null) {
          const state = applyHpEditToState(
            {
              hp: row.hp_current ?? maxHp,
              conditions: normalizeTokenConditions(
                parseJson(updated?.conditions ?? row.conditions, [])
              ),
            },
            maxHp,
            { type: "set", hp: token.hpCurrent === null ? null : Number(token.hpCurrent) }
          );
          db.prepare(
            "UPDATE tokens SET hp_current = ?, conditions = ?, updated_at = ? WHERE id = ?"
          ).run(
            state.draft.play.hp ?? maxHp,
            JSON.stringify(state.draft.play.conditions),
            now(),
            token.id
          );
          const refreshed = tokenRow(token.id);
          if (refreshed) {
            socketTokenEvents(io, campaignId).updated(
              tokenWithOwner(refreshed),
              Boolean(refreshed.hidden)
            );
          }
        }
        mirrorCompanionToken(io, campaignId, token.id);
      }
      touchCampaign(campaignId);
    });

    on(
      "token:damage",
      (
        {
          campaignId,
          tokenId,
          amount,
          critical,
          damageType,
          nonlethal,
          area,
          material,
          magical,
          precision,
          splash,
          parts,
        },
        ack
      ) => {
        const row = tokenRow(tokenId);
        if (!row) return;
        const role = getCampaignRole(campaignId, socket.data.user.id);
        if (!role) return;
        const scene = sceneBelongs(row.scene_id, campaignId);
        if (!scene) return;
        if (role !== "gm" && scene.visible === 0) return;
        const isOwner = row.owner_id === socket.data.user.id;
        if (role !== "gm" && !isOwner) {
          sendError(socket, "You can't damage that token.");
          return;
        }
        const normalizedType = safeString(damageType, "", 40).toLowerCase();
        const normalizeMaterial = (value: unknown): string | null =>
          typeof value === "string" ? safeString(value, "", 40).trim().toLowerCase() || null : null;
        const topMaterial = normalizeMaterial(material);
        const topMagical = typeof magical === "boolean" ? magical : undefined;
        const topPrecision = precision === true;
        const topSplash = splash === true;
        interface DamageComponent {
          type: string;
          amount: number;
          material: string | null;
          magical: boolean | undefined;
          precision: boolean;
          splash: boolean;
        }
        const componentMap = new Map<string, DamageComponent>();
        const addComponent = (
          type: string,
          partAmount: number,
          metadata?: {
            material?: string | null;
            magical?: boolean;
            precision?: boolean;
            splash?: boolean;
          }
        ) => {
          if (!partAmount) return;
          const component: DamageComponent = {
            type,
            amount: partAmount,
            material:
              metadata && "material" in metadata
                ? normalizeMaterial(metadata.material)
                : topMaterial,
            magical:
              metadata && typeof metadata.magical === "boolean" ? metadata.magical : topMagical,
            precision:
              metadata && typeof metadata.precision === "boolean"
                ? metadata.precision
                : topPrecision,
            splash: metadata && typeof metadata.splash === "boolean" ? metadata.splash : topSplash,
          };
          const key = JSON.stringify([
            component.type,
            component.material,
            component.magical ?? "unset",
            component.precision,
            component.splash,
          ]);
          const existing = componentMap.get(key);
          if (existing) existing.amount += partAmount;
          else componentMap.set(key, component);
        };
        if (Array.isArray(parts) && parts.length) {
          for (const part of parts.slice(0, 16)) {
            if (!part || typeof part !== "object") continue;
            const partType = safeString(part.type, "", 40).toLowerCase();
            const partAmount = clamp(safeInt(part.amount, 0, 0, 1_000_000), 0, 1_000_000);
            if (!partAmount) continue;
            addComponent(partType, partAmount, part);
          }
        }
        if (!componentMap.size) {
          const single = clamp(safeInt(amount, 0, 0, 1_000_000), 0, 1_000_000);
          if (single) addComponent(normalizedType, single);
        }
        const components = [...componentMap.values()];
        const damage = components.reduce((sum, component) => sum + component.amount, 0);
        if (!damage) return;
        const damageTypes = [...new Set(components.map((component) => component.type))].filter(
          Boolean
        );
        const ts = now();
        if (row.character_id) {
          const character = getCharacter(row.character_id);
          if (!character) return;
          if (character.campaign_id !== campaignId) {
            sendError(socket, "That character is not part of this campaign.");
            return;
          }
          if (!canEditCharacter(character, socket.data.user.id)) {
            sendError(socket, "You can't damage that character.");
            return;
          }
          try {
            const draft = normalizeCharacterDraft(JSON.parse(character.data), character.name);
            const derived = computeCharacter(draft, contextForCharacter(character, draft));
            const result = applyHpEditToDraft(draft, derived.maxHp, {
              type: "damage",
              amount: damage,
              critical: Boolean(critical),
              nonlethal: Boolean(nonlethal),
              damageTypes: damageTypes.length ? damageTypes : undefined,
            });
            const summary = characterSummary(
              result.draft,
              contextForCharacter(character, result.draft)
            );
            db.prepare(
              "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
            ).run(JSON.stringify(result.draft), JSON.stringify(summary), ts, character.id);
            const syncedRows = syncCharacterTokens(
              io,
              campaignId,
              character.id,
              result.draft,
              summary,
              { lifeOnly: true }
            );
            const updated = syncedRows.find((entry) => entry.id === row.id) ?? row;
            emitCharacterUpdated(io, campaignId, character.id, result.draft, summary, updated);
            ack?.({ applied: damage, notes: [] });
            touchCampaign(campaignId);
          } catch {
            sendError(socket, "That character's sheet could not be updated.");
          }
          return;
        }

        const maxHp = row.hp_max;
        if (maxHp === null) return;
        const monster = row.monster_id
          ? (monsters.find((entry) => entry.id === row.monster_id) ?? null)
          : null;
        const defenses = applyDamageDefensesToParts(
          {
            amount: 0,
            nonlethal,
            area: Boolean(area),
            critical: Boolean(critical),
            traits: monster?.traits,
            immunities: monster?.immunities,
            weaknesses: monster?.weaknesses,
            resistances: monster?.resistances,
          },
          components.map((component) => ({
            amount: component.amount,
            damageType: component.type,
            material: component.material,
            magical: component.magical,
            precision: component.precision,
            splash: component.splash,
          }))
        );
        const applied = defenses.amount;
        const appliedTypes = new Set(
          applied > 0 ? components.map((component) => component.type).filter(Boolean) : []
        );
        const defenseNotes = defenses.notes;
        if (applied <= 0) {
          ack?.({ applied: 0, notes: defenseNotes });
          return;
        }
        const effects = normalizeTokenTurnEffects(parseJson(row.turn_effects, {}));
        const suppression = suppressTokenRegeneration(
          effects,
          normalizeTokenConditions(parseJson(row.conditions, [])),
          [...appliedTypes]
        );
        const notes = [
          ...defenseNotes,
          ...(suppression.applied
            ? [`Regeneration suppressed by ${suppression.types.join(", ")}.`]
            : []),
        ];
        const result = applyHpEditToState(
          {
            hp: row.hp_current ?? maxHp,
            conditions: suppression.conditions,
            regeneration: effects.regeneration,
            regenerationActive: effects.regenerationActive,
            regenerationDeactivatedBy: effects.regenerationDeactivatedBy,
          },
          maxHp,
          {
            type: "damage",
            amount: applied,
            critical: Boolean(critical),
            nonlethal: Boolean(nonlethal),
          }
        );
        db.prepare(
          "UPDATE tokens SET hp_current = ?, conditions = ?, updated_at = ? WHERE id = ?"
        ).run(result.draft.play.hp ?? 0, JSON.stringify(result.draft.play.conditions), ts, row.id);
        const updated = tokenRow(row.id);
        if (updated) {
          socketTokenEvents(io, campaignId).updated(
            tokenWithOwner(updated),
            Boolean(updated.hidden)
          );
        }
        mirrorCompanionToken(io, campaignId, row.id);
        ack?.({ applied, notes });
        touchCampaign(campaignId);
      }
    );

    on("token:delete", ({ campaignId, tokenId }) => {
      if (!requireGm(socket, campaignId)) return;
      deleteCampaignTokens(io, app, campaignId, [tokenId]);
    });

    on("tokens:delete", ({ campaignId, tokenIds }) => {
      if (!requireGm(socket, campaignId)) return;
      if (!Array.isArray(tokenIds) || tokenIds.length > 200) return;
      deleteCampaignTokens(io, app, campaignId, tokenIds);
    });

    on("fog:update", ({ campaignId, sceneId, cells, mode }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (!Array.isArray(cells) || cells.length > 5000) return;
      if (mode !== "reveal" && mode !== "hide" && mode !== "replace") return;
      // Broadcast exactly the cells that were stored so every client stays in
      // step with the server copy.
      const validCells = cells.filter(
        (cell): cell is string => typeof cell === "string" && /^-?\d+,-?\d+$/.test(cell)
      );
      const beforeVisibilityState = loadSceneVisibilityState(sceneId);
      const current = new Set(parseJson<string[]>(scene.fog_revealed, []));
      if (mode === "replace") current.clear();
      for (const cell of validCells) {
        if (mode === "hide") current.delete(cell);
        else current.add(cell);
      }
      db.prepare("UPDATE scenes SET fog_revealed = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify([...current]),
        now(),
        sceneId
      );
      if (scene.visible !== 0) {
        io.to(room(campaignId)).emit("fog:updated", { sceneId, cells: validCells, mode });
        emitSceneVisibilityChange(
          io,
          campaignId,
          beforeVisibilityState,
          loadSceneVisibilityState(sceneId)
        );
      } else {
        io.to(gmRoom(campaignId)).emit("fog:updated", { sceneId, cells: validCells, mode });
      }
      touchCampaign(campaignId);
    });

    on("fog:reveal-all", ({ campaignId, sceneId }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      const beforeVisibilityState = loadSceneVisibilityState(sceneId);
      const cells = sceneFogCells(scene.width, scene.height, scene.grid_size);
      db.prepare("UPDATE scenes SET fog_revealed = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(cells),
        now(),
        sceneId
      );
      if (scene.visible !== 0) {
        io.to(room(campaignId)).emit("fog:updated", { sceneId, cells: [], mode: "all" });
        emitSceneVisibilityChange(
          io,
          campaignId,
          beforeVisibilityState,
          loadSceneVisibilityState(sceneId)
        );
      } else {
        io.to(gmRoom(campaignId)).emit("fog:updated", { sceneId, cells: [], mode: "all" });
      }
      touchCampaign(campaignId);
    });

    on("scene:activate", ({ campaignId, sceneId }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can change scenes." });
        return;
      }
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) {
        ack?.({ ok: false, error: "That scene no longer exists." });
        return;
      }
      if (scene.visible === 0) {
        ack?.({
          ok: false,
          error: "Make the scene visible to players before activating it.",
        });
        return;
      }
      const state = ensureState(campaignId);
      const previousSceneId = state.active_scene_id;
      db.prepare(
        "UPDATE campaign_state SET active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(sceneId, now(), campaignId);
      if (previousSceneId && previousSceneId !== sceneId) {
        offerUndo(app, campaignId, {
          kind: "scene-activate",
          label: "scene switch",
          fromSceneId: previousSceneId,
          toSceneId: sceneId,
        });
      }
      io.to(room(campaignId)).emit("scene:activated", { sceneId });
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("scene:update", ({ campaignId, scene }) => {
      if (!requireGm(socket, campaignId)) return;
      const row = db
        .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
        .get(scene.id, campaignId) as SceneRow | undefined;
      if (!row) return;
      const name = scene.name === undefined ? row.name : safeString(scene.name, row.name, 80);
      const fogEnabled =
        scene.fogEnabled === undefined ? row.fog_enabled : scene.fogEnabled ? 1 : 0;
      const gridSize =
        scene.gridSize === undefined
          ? row.grid_size
          : clamp(safeInt(scene.gridSize, row.grid_size, 20, 300), 20, 300);
      const mapLayers =
        scene.mapLayers === undefined
          ? row.map_layers
          : scene.mapLayers === null
            ? null
            : JSON.stringify(normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS));
      const beforeVisibilityState = loadSceneVisibilityState(scene.id);
      db.prepare(
        "UPDATE scenes SET name = ?, fog_enabled = ?, grid_size = ?, map_layers = ?, updated_at = ? WHERE id = ?"
      ).run(name, fogEnabled, gridSize, mapLayers, now(), scene.id);
      const updated = db.prepare("SELECT * FROM scenes WHERE id = ?").get(scene.id) as SceneRow;
      if (updated.visible !== 0) {
        io.to(room(campaignId))
          .except(gmRoom(campaignId))
          .emit("scene:updated", serializeSceneForPlayers(updated));
        emitSceneVisibilityChange(
          io,
          campaignId,
          beforeVisibilityState,
          loadSceneVisibilityState(scene.id)
        );
      }
      io.to(gmRoom(campaignId)).emit("scene:updated", serializeScene(updated));
      touchCampaign(campaignId);
    });

    on("scene:create", ({ campaignId, scene }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.(null);
        return;
      }
      const id = newId("scene");
      const ts = now();
      const width = clamp(safeInt(scene.width, 1600, 100, 10_000), 100, 10_000);
      const height = clamp(safeInt(scene.height, 1000, 100, 10_000), 100, 10_000);
      const grid = clamp(safeInt(scene.gridSize, 70, 20, 300), 20, 300);
      const visible = scene.visible !== false;
      const mapLayers =
        scene.mapLayers === undefined || scene.mapLayers === null
          ? null
          : JSON.stringify(normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS));
      const order = db
        .prepare(
          "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM scenes WHERE campaign_id = ?"
        )
        .get(campaignId) as { next: number };
      db.prepare(
        `INSERT INTO scenes (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y, fog_enabled, fog_revealed, map_layers, visible, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, '[]', ?, ?, ?, ?, ?)`
      ).run(
        id,
        campaignId,
        safeString(scene.name, "New Scene", 80),
        scene.imageUrl ? safeString(scene.imageUrl, "", 500) : null,
        width,
        height,
        grid,
        mapLayers,
        visible ? 1 : 0,
        order.next,
        ts,
        ts
      );
      const row = db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as SceneRow;
      const serialized = serializeScene(row);
      if (visible) {
        io.to(room(campaignId))
          .except(gmRoom(campaignId))
          .emit("scene:created", serializeSceneForPlayers(row));
      }
      io.to(gmRoom(campaignId)).emit("scene:created", serialized);
      ack?.(serialized);
      touchCampaign(campaignId);
    });

    on("scene:delete", ({ campaignId, sceneId }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      const state = ensureState(campaignId);
      const wasActive = state.active_scene_id === sceneId;
      db.prepare("DELETE FROM scenes WHERE id = ?").run(sceneId);
      const remaining = db
        .prepare(
          "SELECT id FROM scenes WHERE campaign_id = ? AND visible = 1 ORDER BY sort_order ASC LIMIT 1"
        )
        .get(campaignId) as { id: string } | undefined;
      if (wasActive) {
        db.prepare(
          "UPDATE campaign_state SET active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
        ).run(remaining?.id ?? null, now(), campaignId);
        if (remaining) io.to(room(campaignId)).emit("scene:activated", { sceneId: remaining.id });
      }
      // Scenes cascade to their tokens, so any initiative entry for that scene
      // or for a now-deleted token is a ghost. Remove it before broadcasting.
      const remainingTokenIds = new Set(
        (
          db
            .prepare(
              "SELECT id FROM tokens WHERE scene_id IN (SELECT id FROM scenes WHERE campaign_id = ?)"
            )
            .all(campaignId) as { id: string }[]
        ).map((row) => row.id)
      );
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]")).filter(
        (entry) =>
          entry.sceneId !== sceneId && (!entry.tokenId || remainingTokenIds.has(entry.tokenId))
      );
      const turnIndex = Math.max(0, Math.min(state.turn_index, Math.max(0, entries.length - 1)));
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(entries), turnIndex, now(), campaignId);
      if (scene.visible !== 0) {
        io.to(room(campaignId)).emit("scene:deleted", { sceneId });
      } else {
        io.to(gmRoom(campaignId)).emit("scene:deleted", { sceneId });
      }
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      clearUndoOffer(app, campaignId);
      touchCampaign(campaignId);
    });

    on("scene:reorder", ({ campaignId, sceneIds }) => {
      if (!requireGm(socket, campaignId)) return;
      const rows = db.prepare("SELECT id FROM scenes WHERE campaign_id = ?").all(campaignId) as {
        id: string;
      }[];
      const existing = new Set(rows.map((row) => row.id));
      if (
        sceneIds.length !== rows.length ||
        new Set(sceneIds).size !== sceneIds.length ||
        !sceneIds.every((id) => existing.has(id))
      ) {
        return;
      }
      const ts = now();
      const update = db.prepare(
        "UPDATE scenes SET sort_order = ?, updated_at = ? WHERE id = ? AND campaign_id = ?"
      );
      sceneIds.forEach((id, index) => update.run(index, ts, id, campaignId));
      const scenes = db
        .prepare(
          "SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC"
        )
        .all(campaignId) as SceneRow[];
      io.to(gmRoom(campaignId)).emit("scenes:reordered", scenes.map(serializeScene));
      io.to(room(campaignId))
        .except(gmRoom(campaignId))
        .emit(
          "scenes:reordered",
          scenes.filter((scene) => scene.visible !== 0).map(serializeSceneForPlayers)
        );
      touchCampaign(campaignId);
    });

    on("template:add", ({ campaignId, sceneId, template }) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        return;
      }
      const normalized = normalizeAoeTemplate(template);
      if (!normalized) return;
      // Players can place their own visible spell areas. Hidden areas and
      // clearing the whole layer remain GM tools.
      if (role !== "gm") normalized.hidden = false;
      normalized.id = normalized.id ?? newId("aoe");
      normalized.casterUserId = socket.data.user.id;
      const currentRound = ensureState(campaignId).round;
      if (normalized.sustained) {
        normalized.placedRound = normalized.placedRound ?? Math.max(1, currentRound);
        normalized.maxDurationRounds =
          normalized.maxDurationRounds ?? normalized.durationRounds ?? null;
        const maxRound = normalized.maxDurationRounds
          ? normalized.placedRound + normalized.maxDurationRounds - 1
          : null;
        normalized.expiresRound =
          normalized.expiresRound ??
          (maxRound ? Math.min(maxRound, currentRound + 1) : currentRound + 1);
      } else if (normalized.transient && normalized.expiresRound === null) {
        normalized.expiresRound = Math.max(1, currentRound);
      } else if (
        normalized.expiresRound === null &&
        normalized.durationRounds !== null &&
        normalized.durationRounds !== undefined
      ) {
        normalized.expiresRound = Math.max(1, currentRound + normalized.durationRounds - 1);
      }
      const templates = [
        ...normalizeAoeTemplates(parseJson(scene.templates, [])),
        normalized,
      ].slice(-20);
      db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(templates),
        now(),
        sceneId
      );
      broadcastSceneTemplates(io, campaignId, sceneId, templates);
      touchCampaign(campaignId);
    });

    on("template:sustain", ({ campaignId, sceneId, templateId }) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        return;
      }
      const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
      const target = templates.find((entry) => entry.id === templateId);
      if (!target || !target.sustained) return;
      if (role !== "gm" && target.casterUserId !== socket.data.user.id) return;
      const currentRound = ensureState(campaignId).round;
      const placedRound = target.placedRound ?? Math.max(1, currentRound);
      target.expiresRound = nextSustainedExpiry(
        placedRound,
        target.maxDurationRounds,
        currentRound
      );
      db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(templates),
        now(),
        sceneId
      );
      broadcastSceneTemplates(io, campaignId, sceneId, templates);
      touchCampaign(campaignId);
    });

    on("template:remove", ({ campaignId, sceneId, templateId }) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        return;
      }
      const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
      const target = templates.find((entry) => entry.id === templateId);
      if (!target) return;
      if (role !== "gm" && target.casterUserId !== socket.data.user.id) return;
      const kept = templates.filter((entry) => entry.id !== templateId);
      if (role === "gm") {
        offerUndo(app, campaignId, {
          kind: "templates",
          label: "remove area",
          sceneId,
          templates: [target],
        });
      }
      db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(kept),
        now(),
        sceneId
      );
      broadcastSceneTemplates(io, campaignId, sceneId, kept);
      touchCampaign(campaignId);
    });

    on("template:clear", ({ campaignId, sceneId }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
      if (templates.length) {
        offerUndo(app, campaignId, {
          kind: "templates",
          label: "clear areas",
          sceneId,
          templates,
        });
      }
      db.prepare("UPDATE scenes SET templates = '[]', updated_at = ? WHERE id = ?").run(
        now(),
        sceneId
      );
      broadcastSceneTemplates(io, campaignId, sceneId, []);
      touchCampaign(campaignId);
    });

    on("scene:walls", ({ campaignId, sceneId, walls }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      const beforeVisibilityState = loadSceneVisibilityState(sceneId);
      const normalized = normalizeWalls(walls).map((wall) => ({
        ...wall,
        x1: clamp(wall.x1, 0, scene.width),
        y1: clamp(wall.y1, 0, scene.height),
        x2: clamp(wall.x2, 0, scene.width),
        y2: clamp(wall.y2, 0, scene.height),
      }));
      db.prepare("UPDATE scenes SET walls = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(normalized),
        now(),
        sceneId
      );
      if (scene.visible !== 0) {
        io.to(room(campaignId))
          .except(gmRoom(campaignId))
          .emit("scene:walls", {
            sceneId,
            walls: normalized.filter((wall) => !wall.hidden),
          });
        emitSceneVisibilityChange(
          io,
          campaignId,
          beforeVisibilityState,
          loadSceneVisibilityState(sceneId)
        );
      }
      io.to(gmRoom(campaignId)).emit("scene:walls", { sceneId, walls: normalized });
      touchCampaign(campaignId);
    });

    on("scene:props", ({ campaignId, sceneId, props }) => {
      if (!requireGm(socket, campaignId)) return;
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      const normalized = normalizeSceneProps(props).map((prop) => ({
        ...prop,
        x: clamp(prop.x, 0, scene.width),
        y: clamp(prop.y, 0, scene.height),
      }));
      db.prepare("UPDATE scenes SET props = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(normalized),
        now(),
        sceneId
      );
      if (scene.visible !== 0) {
        io.to(room(campaignId))
          .except(gmRoom(campaignId))
          .emit("scene:props", {
            sceneId,
            props: normalized.filter((prop) => prop.visible),
          });
      }
      io.to(gmRoom(campaignId)).emit("scene:props", { sceneId, props: normalized });
      touchCampaign(campaignId);
    });

    on("drawing:add", ({ campaignId, sceneId, drawing }, ack) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        sendError(socket, "You're not a member of that campaign.");
        ack?.(null);
        return;
      }
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) {
        ack?.(null);
        return;
      }
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        ack?.(null);
        return;
      }
      const drawings = normalizeSceneDrawings(
        parseJson(scene.drawings, []),
        scene.width,
        scene.height
      );
      if (drawings.length >= DRAWING_LIMIT) {
        sendError(socket, "This scene has reached the drawing limit. Clear some drawings first.");
        ack?.(null);
        return;
      }
      const normalized = normalizeSceneDrawing(
        {
          ...drawing,
          id: newId("drawing"),
          ownerId: socket.data.user.id,
          ownerName: socket.data.user.displayName,
          createdAt: now(),
        },
        scene.width,
        scene.height
      );
      if (!normalized) {
        sendError(socket, "That drawing was invalid.");
        ack?.(null);
        return;
      }
      const next = [...drawings, normalized];
      db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(next),
        now(),
        sceneId
      );
      broadcastSceneDrawings(io, campaignId, sceneId, next);
      touchCampaign(campaignId);
      ack?.(normalized);
    });

    on("drawing:erase", ({ campaignId, sceneId, drawingId }) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        sendError(socket, "You're not a member of that campaign.");
        return;
      }
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        return;
      }
      const drawings = normalizeSceneDrawings(
        parseJson(scene.drawings, []),
        scene.width,
        scene.height
      );
      const target = drawings.find((drawing) => drawing.id === drawingId);
      if (!target) return;
      if (
        !canEraseDrawing(
          target,
          socket.data.user.id,
          getCampaignRole(campaignId, socket.data.user.id) === "gm"
        )
      ) {
        sendError(socket, "You can only erase your own drawings.");
        return;
      }
      const next = drawings.filter((drawing) => drawing.id !== drawingId);
      if (role === "gm") {
        offerUndo(app, campaignId, {
          kind: "drawings",
          label: "erase drawing",
          sceneId,
          drawings: [target],
        });
      }
      db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(next),
        now(),
        sceneId
      );
      broadcastSceneDrawings(io, campaignId, sceneId, next);
      touchCampaign(campaignId);
    });

    on("drawing:clear", ({ campaignId, sceneId, scope }) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        sendError(socket, "You're not a member of that campaign.");
        return;
      }
      const scene = sceneBelongs(sceneId, campaignId);
      if (!scene) return;
      if (role !== "gm" && scene.visible === 0) {
        sendError(socket, "That scene is GM-only.");
        return;
      }
      const isGm = role === "gm";
      if (scope === "all" && !isGm) {
        sendError(socket, "Only the GM can clear the whole drawing layer.");
        return;
      }
      const drawings = normalizeSceneDrawings(
        parseJson(scene.drawings, []),
        scene.width,
        scene.height
      );
      const removed =
        scope === "all"
          ? drawings
          : drawings.filter((drawing) => drawing.ownerId === socket.data.user.id);
      const next =
        scope === "all"
          ? []
          : drawings.filter((drawing) => drawing.ownerId !== socket.data.user.id);
      if (isGm && removed.length) {
        offerUndo(app, campaignId, {
          kind: "drawings",
          label: scope === "all" ? "clear drawings" : "clear my drawings",
          sceneId,
          drawings: removed,
        });
      }
      db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(next),
        now(),
        sceneId
      );
      broadcastSceneDrawings(io, campaignId, sceneId, next);
      touchCampaign(campaignId);
    });

    on("audio:update", ({ campaignId, trackId, playing, position }) => {
      if (!requireGm(socket, campaignId)) return;
      const campaign = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as
        CampaignRow | undefined;
      if (!campaign) return;
      if (trackId) {
        const track = db
          .prepare("SELECT id FROM campaign_audio_tracks WHERE id = ? AND campaign_id = ?")
          .get(trackId, campaignId);
        if (!track) return;
      }
      const safePosition = clamp(Number(position) || 0, 0, 86_400);
      const ts = now();
      db.prepare(
        "UPDATE campaigns SET audio_track_id = ?, audio_playing = ?, audio_position = ?, audio_updated_at = ?, updated_at = ? WHERE id = ?"
      ).run(trackId ?? null, playing ? 1 : 0, safePosition, ts, ts, campaignId);
      const updated = db
        .prepare("SELECT * FROM campaigns WHERE id = ?")
        .get(campaignId) as CampaignRow;
      io.to(room(campaignId)).emit("audio:state", {
        campaignId,
        state: serializeAudioState(updated),
      });
      touchCampaign(campaignId);
    });

    on("chat:send", ({ campaignId, content, visibility }, ack) => {
      if (!getMembership(campaignId, socket.data.user.id)) {
        sendError(socket, "You're not a member of that campaign.");
        ack?.(null);
        return;
      }
      const text = sanitizeUserText(content, 5000).trim();
      if (!text) {
        ack?.(null);
        return;
      }
      const id = newId("msg");
      const ts = now();
      const vis = visibility === "gm" ? "gm" : "all";
      db.prepare(
        "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, NULL, ?, ?, 'chat', ?, NULL, ?, ?)"
      ).run(id, campaignId, socket.data.user.id, socket.data.user.displayName, text, vis, ts);
      const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow;
      const message = serializeMessage(row);
      if (vis === "gm") {
        io.to(gmRoom(campaignId)).emit("chat:message", message);
        socket.emit("chat:message", message);
      } else {
        io.to(room(campaignId)).emit("chat:message", message);
      }
      touchCampaign(campaignId);
      ack?.(message);
    });

    on(
      "dice:roll",
      (
        {
          campaignId,
          formula,
          label,
          dc,
          visibility,
          characterId,
          requestId,
          upgradeSuccess,
          targetTokenIds,
          rollKind,
          damage,
          blind,
          followUp,
        },
        ack
      ) => {
        if (!getMembership(campaignId, socket.data.user.id)) {
          sendError(socket, "You're not a member of that campaign.");
          ack?.(null);
          return;
        }
        try {
          const rawFormula = String(formula ?? "").trim();
          if (!rawFormula) throw new Error("Enter a dice formula, e.g. 1d20+7.");
          if (rawFormula.length > 300) throw new Error("Dice formula is too long.");
          const result = rollFormula(rawFormula, {
            dc: typeof dc === "number" ? dc : null,
            label: safeString(label, "", 120),
          });
          if (upgradeSuccess === true && result.degree === "success") {
            result.degree = upgradeDegreeOfSuccess(result.degree);
            result.degreeUpgraded = true;
          }
          const role = getCampaignRole(campaignId, socket.data.user.id);
          const targets =
            role && targetTokenIds
              ? resolveRollTargets(campaignId, socket.data.user.id, role, targetTokenIds)
              : [];
          const metadata = sanitizeRollMetadata(rollKind, damage);
          // A secret (blind) check is always GM-visible; the roller gets a
          // concealed copy without the dice, total, or degree.
          const isBlind = blind === true;
          const followUps =
            metadata.rollKind === "attack" ? sanitizeRollFollowUp(followUp) : undefined;
          const message = postRollMessage(
            io,
            campaignId,
            socket.data.user,
            result,
            {
              characterId: safeString(characterId, "", 120) || null,
              requestId: safeString(requestId, "", 80) || null,
              ...(targets.length ? { targets } : {}),
              ...(metadata.rollKind ? { rollKind: metadata.rollKind } : {}),
              ...(metadata.damage ? { damage: metadata.damage } : {}),
              ...(isBlind ? { blind: true } : {}),
              ...(followUps ? { followUp: followUps } : {}),
              ...(upgradeSuccess === true ? { upgradeSuccess: true } : {}),
            },
            isBlind || visibility === "gm" ? "gm" : "all",
            socket
          );
          touchCampaign(campaignId);
          ack?.(message);
        } catch (error) {
          sendError(
            socket,
            error instanceof Error ? error.message : "That roll could not be made."
          );
          ack?.(null);
        }
      }
    );

    on("dice:reroll", ({ campaignId, messageId }, ack) => {
      const plan = heroPointReroll(app, campaignId, socket.data.user.id, messageId);
      if (!plan.ok) {
        sendError(socket, plan.error);
        ack?.({ ok: false, error: plan.error });
        return;
      }
      const message = postRollMessage(
        io,
        campaignId,
        socket.data.user,
        plan.data,
        {},
        plan.visibility,
        socket
      );
      touchCampaign(campaignId);
      ack?.({ ok: true, message });
    });

    on("roll:apply", ({ campaignId, messageId, tokenIds, effect, preview }, ack) => {
      if (getCampaignRole(campaignId, socket.data.user.id) !== "gm") {
        const error = "Only the GM can apply roll-card effects.";
        sendError(socket, error);
        ack?.({ ok: false, error });
        return;
      }
      const result = applyRollCardEffect(
        app,
        campaignId,
        messageId,
        Array.isArray(tokenIds) ? tokenIds : [],
        effect,
        preview === true
      );
      if (result.ok && preview !== true && result.undoLabel) {
        logAudit({
          action: "campaign.roll_apply",
          actor: socket.data.user,
          targetType: "campaign",
          targetId: campaignId,
          detail: `Roll card ${safeString(messageId, "", 120)}: ${result.undoLabel}`,
          request: { ip: socket.handshake.address },
        });
      }
      ack?.(result);
    });

    on("dice:request", ({ campaignId, formula, label, dc, group }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.(null);
        return;
      }
      const cleanFormula = String(formula ?? "").trim();
      if (cleanFormula.length > 300) {
        sendError(socket, "Dice formula is too long.");
        ack?.(null);
        return;
      }
      const validation = validateFormula(cleanFormula);
      if (!validation.ok) {
        sendError(socket, validation.error ?? "That roll formula is invalid.");
        ack?.(null);
        return;
      }
      const id = newId("msg");
      const request = {
        formula: cleanFormula,
        label: safeString(label, "Roll", 120).trim() || "Roll",
        dc:
          typeof dc === "number" && Number.isFinite(dc)
            ? Math.max(-100, Math.min(1000, Math.round(dc)))
            : null,
        group: group === true,
        requestId: id,
      };
      const ts = now();
      db.prepare(
        "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, NULL, ?, ?, 'request', ?, ?, 'all', ?)"
      ).run(
        id,
        campaignId,
        socket.data.user.id,
        socket.data.user.displayName,
        request.label,
        JSON.stringify(request),
        ts
      );
      const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow;
      const message = serializeMessage(row);
      io.to(room(campaignId)).emit("chat:message", message);
      touchCampaign(campaignId);
      ack?.(message);
    });

    on("initiative:roll", ({ campaignId, sceneId, tokenIds }) => {
      if (!requireGm(socket, campaignId)) return;
      if (!sceneBelongs(sceneId, campaignId)) return;
      rollInitiative(io, campaignId, sceneId, tokenIds);
      touchCampaign(campaignId);
    });

    on("initiative:start", ({ campaignId, sceneId, pendingTokenIds }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can start combat." });
        return;
      }
      const state = ensureState(campaignId);
      const chosenScene = sceneId || state.active_scene_id;
      if (!chosenScene || !sceneBelongs(chosenScene, campaignId)) {
        ack?.({ ok: false, error: "Choose a scene before starting combat." });
        return;
      }
      const selected = Array.isArray(pendingTokenIds)
        ? pendingTokenIds
            .filter((tokenId): tokenId is string => typeof tokenId === "string")
            .slice(0, 200)
        : undefined;
      const pending = startCombat(io, campaignId, chosenScene, selected);
      touchCampaign(campaignId);
      ack?.({ ok: true, pending });
    });

    on("initiative:submit", ({ campaignId, entryId }, ack) => {
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        ack?.({ ok: false, error: "You're not a member of that campaign." });
        return;
      }
      const result = submitInitiativeRoll(io, campaignId, entryId, socket.data.user, role);
      if (result.ok) touchCampaign(campaignId);
      else if (result.error) sendError(socket, result.error);
      ack?.(result);
    });

    on("initiative:begin", ({ campaignId }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can begin combat." });
        return;
      }
      if (ensureState(campaignId).round !== 0) {
        ack?.({ ok: false, error: "Combat already began." });
        return;
      }
      beginCombat(io, campaignId);
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("initiative:end-turn", ({ campaignId }, ack) => {
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const active = entries[state.turn_index] ?? null;
      if (!active || state.round === 0) {
        ack?.({ ok: false, error: "Combat is not active." });
        return;
      }
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        ack?.({ ok: false, error: "You're not a member of that campaign." });
        return;
      }
      if (role !== "gm" && active.ownerId !== socket.data.user.id) {
        ack?.({ ok: false, error: "It is not your turn." });
        sendError(socket, "It is not your turn.");
        return;
      }
      if (active.pendingStart) {
        ack?.({ ok: false, error: "Resolve the dying recovery choice first." });
        return;
      }
      if (!advanceInitiativeTurn(io, campaignId, 1)) {
        ack?.({ ok: false, error: "Combat is not active." });
        return;
      }
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    // PF2e Delay: the active combatant steps out; the turn moves on and the
    // creature can return after any later creature's turn.
    on("initiative:delay", ({ campaignId, entryId }, ack) => {
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const active = entries[state.turn_index] ?? null;
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        ack?.({ ok: false, error: "You're not a member of that campaign." });
        return;
      }
      if (!active || state.round === 0 || active.id !== entryId) {
        ack?.({ ok: false, error: "Only the active combatant can Delay." });
        return;
      }
      if (role !== "gm" && active.ownerId !== socket.data.user.id) {
        ack?.({ ok: false, error: "It is not your turn." });
        return;
      }
      if (active.pendingStart) {
        ack?.({ ok: false, error: "Resolve the dying recovery choice first." });
        return;
      }
      if (entries.length < 2) {
        ack?.({ ok: false, error: "There is no one else to act first." });
        return;
      }
      if (!advanceInitiativeTurn(io, campaignId, 1)) {
        ack?.({ ok: false, error: "Combat is not active." });
        return;
      }
      // Mark after advancing so a turn undo restores the creature's normal turn.
      const after = ensureState(campaignId);
      const delayed = delayInitiativeEntry(
        serializeInitiative(JSON.parse(after.initiative || "[]")),
        active.id
      );
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(delayed), now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("initiative:return", ({ campaignId, entryId }, ack) => {
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const entry = entries.find((candidate) => candidate.id === entryId);
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role) {
        ack?.({ ok: false, error: "You're not a member of that campaign." });
        return;
      }
      if (!entry || state.round === 0) {
        ack?.({ ok: false, error: "That combatant is not delaying." });
        return;
      }
      if (role !== "gm" && entry.ownerId !== socket.data.user.id) {
        ack?.({ ok: false, error: "You can't move that combatant." });
        return;
      }
      const result = returnFromDelay(entries, state.turn_index, entryId);
      if (!result) {
        ack?.({ ok: false, error: "That combatant is not delaying." });
        return;
      }
      clearTurnUndo(campaignId);
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(result.entries), result.turnIndex, now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    // Ready is a marker only: the GM adjudicates the trigger and reaction.
    on("initiative:ready", ({ campaignId, entryId, readied }, ack) => {
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const entry = entries.find((candidate) => candidate.id === entryId);
      const role = getCampaignRole(campaignId, socket.data.user.id);
      if (!role || !entry || state.round === 0) {
        ack?.({ ok: false, error: "That combatant is not in combat." });
        return;
      }
      if (role !== "gm" && entry.ownerId !== socket.data.user.id) {
        ack?.({ ok: false, error: "You can't change that combatant." });
        return;
      }
      const next = entries.map((candidate) =>
        candidate.id === entryId ? { ...candidate, readied: readied === true } : candidate
      );
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(next), now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("initiative:undo-turn", ({ campaignId }, ack) => {
      if (getCampaignRole(campaignId, socket.data.user.id) !== "gm") {
        ack?.({ ok: false, error: "Only the GM can undo a turn." });
        return;
      }
      const result = restoreTurnUndo(io, campaignId);
      if (!result.ok) {
        sendError(socket, result.error ?? "There is no turn to undo.");
      } else {
        clearGeneralUndo(io, campaignId);
      }
      ack?.(result);
    });

    on("initiative:resolve-start", ({ campaignId, entryId, choice }, ack) => {
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const entry = entries.find((candidate) => candidate.id === entryId);
      if (!entry || state.round === 0 || entries[state.turn_index]?.id !== entry.id) {
        ack?.({ ok: false, error: "That is not the active turn." });
        return;
      }
      if (choice !== "heroic-recovery" && choice !== "recovery-check") {
        ack?.({ ok: false, error: "Choose Heroic Recovery or a recovery check." });
        return;
      }
      const result = resolvePendingStartChoice(io, campaignId, entry, choice, socket.data.user.id);
      if (result.ok) touchCampaign(campaignId);
      ack?.(result);
    });

    on("initiative:end-round", ({ campaignId }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can end the round." });
        return;
      }
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      if (entries[state.turn_index]?.pendingStart) {
        ack?.({ ok: false, error: "Resolve the dying recovery choice first." });
        return;
      }
      if (!endInitiativeRound(io, campaignId)) {
        ack?.({ ok: false, error: "Combat is not active." });
        return;
      }
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("initiative:end", ({ campaignId }, ack) => {
      if (!requireGm(socket, campaignId)) {
        ack?.({ ok: false, error: "Only the GM can end combat." });
        return;
      }
      clearTurnUndo(campaignId);
      clearGeneralUndo(io, campaignId);
      db.prepare(
        "UPDATE campaign_state SET initiative = '[]', round = 1, turn_index = 0, updated_at = ? WHERE campaign_id = ?"
      ).run(now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
      ack?.({ ok: true });
    });

    on("initiative:update", ({ campaignId, entries, round, turnIndex, baseVersion }) => {
      if (!requireGm(socket, campaignId)) return;
      const base = ensureState(campaignId);
      // A GM editing from a stale order (another GM tab, a player's Delay, or
      // a turn advance in flight) must not overwrite the newer order. Clients
      // that don't send a version are still accepted.
      if (
        typeof baseVersion === "string" &&
        baseVersion !== initiativeVersion(base.initiative, base.round, base.turn_index)
      ) {
        sendError(socket, "The initiative order changed while you were editing. Try again.");
        broadcastInitiative(io, campaignId, base);
        return;
      }
      const clean: InitiativeEntry[] = Array.isArray(entries)
        ? entries
            .filter((entry) => entry && typeof entry.name === "string")
            .slice(0, 200)
            .map((entry) => ({
              id: safeString(entry.id, newId("init"), 80),
              tokenId: typeof entry.tokenId === "string" ? entry.tokenId : null,
              name: safeString(entry.name, "Combatant", 80),
              initiative: safeInt(entry.initiative, 0, -100, 1000),
              color: safeString(entry.color, "#c8a96b", 30),
              ownerId: typeof entry.ownerId === "string" ? entry.ownerId : null,
              sceneId: typeof entry.sceneId === "string" ? entry.sceneId : null,
              groupId: typeof entry.groupId === "string" ? entry.groupId : null,
              tieBreak:
                typeof entry.tieBreak === "number"
                  ? safeInt(entry.tieBreak, 0, -10_000, 10_000)
                  : 0,
              perception:
                typeof entry.perception === "number"
                  ? safeInt(entry.perception, 0, -100, 1000)
                  : undefined,
              delayed: entry.delayed === true,
              readied: entry.readied === true,
              movementUsed: safeInt(entry.movementUsed, 0, 0, 100_000),
              diagonalSteps: safeInt(entry.diagonalSteps, 0, 0, 10_000),
              actionsUsed: safeInt(entry.actionsUsed, 0, 0, 4),
              reactionsUsed: safeInt(entry.reactionsUsed, 0, 0, 1),
              pending: entry.pending === true,
            }))
        : [];
      const current = ensureState(campaignId);
      const previousById = new Map(
        serializeInitiative(JSON.parse(current.initiative || "[]")).map((entry) => [
          entry.id,
          entry,
        ])
      );
      const nextEntries = clean.map((entry) => ({
        ...entry,
        pendingStart: previousById.get(entry.id)?.pendingStart ?? null,
        ...(previousById.get(entry.id)?.resumedFromDelay ? { resumedFromDelay: true } : {}),
      }));
      const nextTurn = safeInt(turnIndex, 0, 0, Math.max(0, nextEntries.length - 1));
      const nextRound = safeInt(round, current.round, 0, 999);
      // A manual round jump bypasses the normal turn pipeline, so any saved
      // one-step snapshot no longer describes the automation that can be undone.
      if (nextRound !== current.round) {
        clearTurnUndo(campaignId);
        clearGeneralUndo(io, campaignId);
      }
      // The order is a reference, not a rules engine. Changing it (including
      // the active marker) never applies damage, conditions, or turn effects.
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, round = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(nextEntries), nextRound, nextTurn, now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      if (nextRound > current.round) expireCampaignTemplates(io, campaignId, nextRound);
      touchCampaign(campaignId);
    });

    on("initiative:next", ({ campaignId, direction }) => {
      if (!requireGm(socket, campaignId)) return;
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      if (entries[state.turn_index]?.pendingStart) {
        sendError(socket, "Resolve the dying recovery choice first.");
        return;
      }
      if (!advanceInitiativeTurn(io, campaignId, direction === -1 ? -1 : 1)) return;
      touchCampaign(campaignId);
    });

    on("initiative:add", ({ campaignId, tokenId, value }) => {
      if (!requireGm(socket, campaignId)) return;
      const row = tokenRow(tokenId);
      if (!row || !sceneBelongs(row.scene_id, campaignId)) return;
      const state = ensureState(campaignId);
      const setup = state.round === 0;
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const activeId = entries[state.turn_index]?.id ?? null;
      if (row.group_id) {
        if (entries.some((entry) => entry.groupId === row.group_id)) return;
        const members = groupTokens(row.scene_id, row.group_id);
        entries.push(
          members.length > 1
            ? initiativeEntryForGroup(members)
            : setup && typeof value !== "number"
              ? initiativeEntryForCombatToken(row, campaignId)
              : initiativeEntryForToken(row, typeof value === "number" ? value : undefined)
        );
      } else {
        if (entries.some((entry) => entry.tokenId === tokenId)) return;
        entries.push(
          setup && typeof value !== "number"
            ? initiativeEntryForCombatToken(row, campaignId)
            : initiativeEntryForToken(row, typeof value === "number" ? value : undefined)
        );
      }
      entries.splice(0, entries.length, ...sortInitiative(entries));
      const nextTurn = activeId
        ? Math.max(
            0,
            entries.findIndex((entry) => entry.id === activeId)
          )
        : 0;
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(entries), nextTurn, now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
    });

    on("initiative:reroll", ({ campaignId, entryId }) => {
      if (!requireGm(socket, campaignId)) return;
      const state = ensureState(campaignId);
      const entries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const index = entries.findIndex((entry) => entry.id === entryId);
      if (index < 0) return;
      const activeId = entries[state.turn_index]?.id ?? null;
      const current = entries[index];
      const row = current.tokenId ? tokenRow(current.tokenId) : null;
      const members = current.groupId
        ? groupTokens(current.sceneId ?? row?.scene_id ?? "", current.groupId)
        : [];
      entries[index] = {
        ...(members.length
          ? initiativeEntryForGroup(members)
          : row
            ? initiativeEntryForToken(row)
            : { ...current, initiative: rollFormula("1d20", {}).d20 ?? 10 }),
        id: current.id,
        movementUsed: current.movementUsed ?? 0,
        diagonalSteps: current.diagonalSteps ?? 0,
        actionsUsed: current.actionsUsed ?? 0,
        reactionsUsed: current.reactionsUsed ?? 0,
      };
      entries.splice(0, entries.length, ...sortInitiative(entries));
      const nextTurn = activeId
        ? Math.max(
            0,
            entries.findIndex((entry) => entry.id === activeId)
          )
        : 0;
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(entries), nextTurn, now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
    });

    on("initiative:remove", ({ campaignId, entryId }) => {
      if (!requireGm(socket, campaignId)) return;
      const state = ensureState(campaignId);
      const allEntries = serializeInitiative(JSON.parse(state.initiative || "[]"));
      const activeId = allEntries[state.turn_index]?.id ?? null;
      const entries = allEntries
        .filter((entry) => entry.id !== entryId)
        .map((entry) => ({ ...entry, movementUsed: 0, diagonalSteps: 0 }));
      const nextTurn =
        activeId && activeId !== entryId
          ? Math.max(
              0,
              entries.findIndex((entry) => entry.id === activeId)
            )
          : Math.min(state.turn_index, Math.max(0, entries.length - 1));
      db.prepare(
        "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(JSON.stringify(entries), nextTurn, now(), campaignId);
      broadcastInitiative(io, campaignId, ensureState(campaignId));
      touchCampaign(campaignId);
    });

    on("pointer", ({ campaignId, sceneId, x, y }) => {
      const membership = getMembership(campaignId, socket.data.user.id);
      if (!membership) return;
      if (typeof sceneId !== "string" || !sceneId || sceneId.length > 80) return;
      if (typeof x !== "number" || typeof y !== "number") return;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      // A GM pointing at a hidden scene must not reveal that scene's id to
      // players, so those pings stay in the GM room.
      const sceneVisibility = db
        .prepare("SELECT visible FROM scenes WHERE id = ? AND campaign_id = ?")
        .get(sceneId, campaignId) as { visible: number } | undefined;
      if (!sceneVisibility) return;
      const audience = sceneVisibility.visible === 0 ? gmRoom(campaignId) : room(campaignId);
      const label = pointerInitials(socket.data.user.displayName, membership.role === "gm");
      socket.to(audience).emit("pointer:show", {
        userId: socket.data.user.id,
        label,
        sceneId,
        x,
        y,
        color:
          memberPointerColor(campaignId, socket.data.user.id) ??
          effectivePointerColor(membership.role, ""),
      });
    });

    on("pointer:hide", ({ campaignId, sceneId }) => {
      if (!getMembership(campaignId, socket.data.user.id)) return;
      if (typeof sceneId !== "string" || !sceneId || sceneId.length > 80) return;
      socket.to(room(campaignId)).emit("pointer:hide", {
        userId: socket.data.user.id,
        sceneId,
      });
    });

    socket.on("disconnect", () => {
      for (const campaignId of socket.data.campaigns) {
        removePresence(socket, campaignId);
        emitPresence(io, campaignId);
      }
    });
  });
}

/** Drop a user's presence after a REST leave or membership removal. */
export function removeCampaignPresence(io: TypedServer, campaignId: string, userId: string): void {
  const entries = presence.get(campaignId);
  if (!entries) return;
  let changed = false;
  for (const [socketId, entry] of entries) {
    if (entry.userId !== userId) continue;
    entries.delete(socketId);
    changed = true;
  }
  if (entries.size === 0) presence.delete(campaignId);
  if (changed) emitPresence(io, campaignId);
}

/** Update live presence rows after a GM transfer or role change. */
export function updateCampaignPresenceRole(
  io: TypedServer,
  campaignId: string,
  userId: string,
  role: "gm" | "player"
): void {
  const entries = presence.get(campaignId);
  if (!entries) return;
  const nextColor = memberPointerColor(campaignId, userId);
  let changed = false;
  for (const entry of entries.values()) {
    if (entry.userId !== userId) continue;
    const color = nextColor ?? entry.color;
    if (entry.role === role && entry.color === color) continue;
    entry.role = role;
    entry.color = color;
    changed = true;
  }
  if (changed) emitPresence(io, campaignId);
}

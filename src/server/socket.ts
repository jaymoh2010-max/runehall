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
  type CharacterRow,
  type MessageRow,
  type SceneRow,
  type TokenRow,
} from "./db";
import { SESSION_COOKIE, userFromCookieHeader } from "./auth";
import { now, newId, safeInt, safeString, parseJson, parseCookies, sha256, clamp } from "./util";
import { characterSummary, computeCharacter, normalizeCharacterDraft } from "../shared/rules";
import { rollFormula, validateFormula } from "../shared/dice";
import { messageForViewer } from "../shared/chat";
import {
  conditionsFromSheet,
  normalizeTokenConditions,
  syncLifeConditions,
  tickConditionsWithNotes,
} from "../shared/tokens";
import {
  applyDyingRecovery,
  applyHeroicRecovery,
  applyHpEditToState,
  recoveryDcForDraft,
} from "../shared/damage";
import { applyDamageDefenses } from "../shared/damageDefenses";
import { conditionModifiers } from "../shared/conditions";
import { effectivePointerColor, pointerInitials } from "../shared/pointer";
import {
  beginInitiativeTurn,
  filterInitiativeForPlayers,
  rollInitiativeForEntry,
  sortInitiativeEntries,
} from "../shared/initiative";
import { initiativeVersion } from "../shared/staleEdits";
import { normalizeAoeTemplates, unexpiredAoeTemplates } from "../shared/templates";
import { normalizeSceneDrawings } from "../shared/drawings";
import { normalizeLightColor, normalizeTokenVisionMode } from "../shared/lighting";
import {
  CREATE_THRALL_SPELL_ID,
  normalizeThrallTokenData,
  THRALL_DURATION_MS,
  thrallProfileForCharacter,
} from "../shared/thralls";
import { tokenFootprintCells } from "../shared/fogVisibility";
import { type MountToken } from "../shared/mounting";
import {
  normalizeTokenTurnEffects,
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
import { companionTokenStats, writeCompanionHpFromToken } from "./companionSync";
import { serializeInitiative, serializeMessage, serializeToken, touchCampaign } from "./serialize";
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
import { clearUndo, clearUndoOffer, loadUndo, offerUndo, type TokenMoveRow } from "./undo";
import { logAudit } from "./audit";
import { registerTokenHandlers } from "./socket/tokenHandlers";
import { registerSceneHandlers } from "./socket/sceneHandlers";
import { registerChatHandlers } from "./socket/chatHandlers";
import { registerInitiativeHandlers } from "./socket/initiativeHandlers";
import type { SocketHandlerContext } from "./socket/context";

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
export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const presence = new Map<string, Map<string, PresenceUser>>();

export { userRoom, campaignUserRoom };

export function socketTokenEvents(io: TypedServer, campaignId: string) {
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

export function clearGeneralUndo(io: TypedServer, campaignId: string): void {
  clearUndo(campaignId);
  io.to(gmRoom(campaignId)).emit("campaign:undo-available", { label: null });
}

function emitPresence(io: TypedServer, campaignId: string): void {
  io.to(room(campaignId)).emit("presence:update", presenceList(campaignId));
}

export function sendError(socket: TypedSocket, message: string): void {
  socket.emit("error:toast", { message });
}

export function requireGm(socket: TypedSocket, campaignId: string): boolean {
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

export function sceneBelongs(sceneId: string, campaignId: string): SceneRow | null {
  const row = db
    .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
    .get(sceneId, campaignId) as SceneRow | undefined;
  return row ?? null;
}

const ROLL_KINDS: RollKind[] = ["attack", "damage", "heal", "check", "other"];

export function sanitizeRollMetadata(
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
export function sanitizeRollFollowUp(raw: unknown): RollFollowUps | undefined {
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

export function resolveRollTargets(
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

export function tokenRow(tokenId: string): TokenRow | null {
  return (
    (db.prepare("SELECT * FROM tokens WHERE id = ?").get(tokenId) as TokenRow | undefined) ?? null
  );
}

export function tokenWithOwner(row: TokenRow): Token {
  const owner = row.owner_id ? getUser(row.owner_id) : null;
  return serializeToken(row, owner?.display_name ?? undefined);
}

export function tokenMoveRow(row: TokenRow): TokenMoveRow {
  return {
    id: row.id,
    x: row.x,
    y: row.y,
    mountedOnId: row.mounted_on_id,
    hidden: Boolean(row.hidden),
  };
}

export function mountTokenFor(row: TokenRow): MountToken {
  return {
    id: row.id,
    name: row.name,
    sceneId: row.scene_id,
    size: row.size,
    ownerId: row.owner_id,
    mountedOnId: row.mounted_on_id,
  };
}

export function mountedRiders(tokenId: string): TokenRow[] {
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

export function ensureState(campaignId: string) {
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

export function broadcastInitiative(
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

export function broadcastSceneTemplates(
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

export function broadcastSceneDrawings(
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
export function expireCampaignTemplates(io: TypedServer, campaignId: string, round: number): void {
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

export function initiativeEntryForToken(row: TokenRow, value?: number): InitiativeEntry {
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

export function initiativeEntryForGroup(rows: TokenRow[]): InitiativeEntry {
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

export function groupTokens(sceneId: string, groupId: string): TokenRow[] {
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

export function initiativeEntryForCombatToken(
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

export function sortInitiative(entries: InitiativeEntry[]): InitiativeEntry[] {
  return sortInitiativeEntries(entries);
}

export function createToken(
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

export function createSpellSummon(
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

export function createThrallTokens(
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

export function rollInitiative(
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
export function startCombat(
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
export function beginCombat(io: TypedServer, campaignId: string): void {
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
export function postRollMessage(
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

export function submitInitiativeRoll(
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

export function emitCharacterUpdated(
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
export function syncCharacterTokens(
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
export function mirrorCompanionToken(io: TypedServer, campaignId: string, tokenId: string): void {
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

export function resolvePendingStartChoice(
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
export function restoreTurnUndo(
  io: TypedServer,
  campaignId: string
): { ok: boolean; error?: string } {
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
export function advanceInitiativeTurn(
  io: TypedServer,
  campaignId: string,
  direction: 1 | -1
): boolean {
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
export function endInitiativeRound(io: TypedServer, campaignId: string): boolean {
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
    const handlerContext: SocketHandlerContext = { io, app, socket, on };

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

    registerTokenHandlers(handlerContext);

    registerSceneHandlers(handlerContext);

    registerChatHandlers(handlerContext);

    registerInitiativeHandlers(handlerContext);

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

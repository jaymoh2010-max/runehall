import { canEditCharacter, getCampaignRole, getCharacter, getMembership } from "../access";
import { monsters } from "../compendium";
import { contextForCharacter } from "../campaignContext";
import { db, type SceneRow, type TokenRow } from "../db";
import { now, safeInt, safeString, parseJson, clamp, sanitizeUserText } from "../util";
import { characterSummary, computeCharacter, normalizeCharacterDraft } from "../../shared/rules";
import { normalizeTokenConditions, sheetConditionsFromToken } from "../../shared/tokens";
import { applyHpEditToDraft, applyHpEditToState } from "../../shared/damage";
import { applyDamageDefensesToParts } from "../../shared/damageDefenses";
import { applyConditionChanges } from "../../shared/conditions";
import { renameInitiativeEntries } from "../../shared/initiative";
import { staleTokenFields } from "../../shared/staleEdits";
import { redactTokenForPlayers } from "../../shared/tokenVisibility";
import { normalizeLightColor, normalizeTokenVisionMode } from "../../shared/lighting";
import { mountBlockReason } from "../../shared/mounting";
import {
  normalizeTokenTurnEffects,
  suppressTokenRegeneration,
} from "../../shared/tokenTurnEffects";
import { serializeInitiative, touchCampaign } from "../serialize";
import { loadSceneVisibilityState } from "../tokenEvents";
import { emitSceneTokenChanges, type TokenChange } from "../tokenBroadcasts";
import { canUseUploadReference } from "../uploadAccess";
import { loadUndo, offerUndo } from "../undo";
import {
  broadcastInitiative,
  createSpellSummon,
  createThrallTokens,
  createToken,
  deleteCampaignTokens,
  emitCharacterUpdated,
  ensureState,
  mirrorCompanionToken,
  mountTokenFor,
  mountedRiders,
  requireGm,
  sceneBelongs,
  sendError,
  socketTokenEvents,
  syncCharacterTokens,
  tokenMoveRow,
  tokenRow,
  tokenWithOwner,
} from "../socket";
import type { SocketHandlerContext } from "./context";

/** Token movement, mounting, creation (including thralls and summons), edits, damage, and deletion. */
export function registerTokenHandlers({ io, app, socket, on }: SocketHandlerContext): void {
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
        socketTokenEvents(io, campaignId).updated(tokenWithOwner(updated), Boolean(updated.hidden));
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
          const syncedRows = syncCharacterTokens(io, campaignId, character.id, nextDraft, summary);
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
          const syncedRows = syncCharacterTokens(io, campaignId, character.id, nextDraft, summary, {
            lifeOnly: true,
          });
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
            metadata && "material" in metadata ? normalizeMaterial(metadata.material) : topMaterial,
          magical:
            metadata && typeof metadata.magical === "boolean" ? metadata.magical : topMagical,
          precision:
            metadata && typeof metadata.precision === "boolean" ? metadata.precision : topPrecision,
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
        socketTokenEvents(io, campaignId).updated(tokenWithOwner(updated), Boolean(updated.hidden));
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
}

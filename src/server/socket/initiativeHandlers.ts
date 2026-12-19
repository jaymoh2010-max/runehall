import { getCampaignRole } from "../access";
import { db } from "../db";
import { now, newId, safeInt, safeString } from "../util";
import { rollFormula } from "../../shared/dice";
import { delayInitiativeEntry, returnFromDelay } from "../../shared/initiative";
import { initiativeVersion } from "../../shared/staleEdits";
import type { InitiativeEntry } from "../../shared/types";
import { serializeInitiative, touchCampaign } from "../serialize";
import { clearTurnUndo } from "../turnUndo";
import {
  advanceInitiativeTurn,
  beginCombat,
  broadcastInitiative,
  clearGeneralUndo,
  endInitiativeRound,
  ensureState,
  expireCampaignTemplates,
  groupTokens,
  initiativeEntryForCombatToken,
  initiativeEntryForGroup,
  initiativeEntryForToken,
  requireGm,
  resolvePendingStartChoice,
  restoreTurnUndo,
  rollInitiative,
  sceneBelongs,
  sendError,
  sortInitiative,
  startCombat,
  submitInitiativeRoll,
  tokenRow,
} from "../socket";
import type { SocketHandlerContext } from "./context";

/** Initiative: rolling, combat start and turns, Delay/Ready, undo, and manual order edits. */
export function registerInitiativeHandlers({ io, app, socket, on }: SocketHandlerContext): void {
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
              typeof entry.tieBreak === "number" ? safeInt(entry.tieBreak, 0, -10_000, 10_000) : 0,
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
      serializeInitiative(JSON.parse(current.initiative || "[]")).map((entry) => [entry.id, entry])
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
}

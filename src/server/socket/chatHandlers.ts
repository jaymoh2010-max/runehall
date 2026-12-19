import { getCampaignRole, getMembership } from "../access";
import { db, type CampaignRow, type MessageRow } from "../db";
import { now, newId, safeString, clamp, sanitizeUserText } from "../util";
import { rollFormula, upgradeDegreeOfSuccess, validateFormula } from "../../shared/dice";
import { applyRollCardEffect } from "../rollApply";
import { heroPointReroll } from "../heroReroll";
import { serializeAudioState, serializeMessage, touchCampaign } from "../serialize";
import { room, gmRoom } from "../rooms";
import { logAudit } from "../audit";
import {
  postRollMessage,
  requireGm,
  resolveRollTargets,
  sanitizeRollFollowUp,
  sanitizeRollMetadata,
  sendError,
} from "../socket";
import type { SocketHandlerContext } from "./context";

/** Soundtrack sync, chat and dice rolls, rerolls, roll application, and roll requests. */
export function registerChatHandlers({ io, app, socket, on }: SocketHandlerContext): void {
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
        sendError(socket, error instanceof Error ? error.message : "That roll could not be made.");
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
}

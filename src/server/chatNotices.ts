import type { FastifyInstance } from "fastify";
import type { ChatMessage } from "../shared/types";
import { db, type MessageRow } from "./db";
import { serializeMessage } from "./serialize";
import { newId, now, safeString } from "./util";

/**
 * Persist a GM-only system notice in table chat and deliver it live to the
 * connected GM. The notice has no user author, so it stays out of every
 * player's chat history even when the table is reloaded later.
 */
export function sendGmChatNotice(
  app: FastifyInstance,
  input: { campaignId: string; authorName: string; content: string }
): ChatMessage | null {
  if (!input.campaignId) return null;
  const authorName = safeString(input.authorName, "Notice", 80);
  const content = safeString(input.content, "", 2000);
  if (!content) return null;

  const id = newId("msg");
  const ts = now();
  db.prepare(
    "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, NULL, NULL, ?, 'system', ?, NULL, 'gm', ?)"
  ).run(id, input.campaignId, authorName, content, ts);

  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow | undefined;
  if (!row) return null;
  const message = serializeMessage(row);
  app.broadcastCampaign(input.campaignId, "chat:message", message, "gm");
  return message;
}

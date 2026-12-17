import type { FastifyInstance } from "fastify";
import type { CampaignSchedule, RsvpStatus } from "../shared/types";
import { DEFAULT_SESSION_MINUTES, isRsvpStatus } from "../shared/sessionSchedule";
import { db, type CampaignScheduleRow, type CampaignScheduleRsvpRow } from "./db";

/** Build the shared next-session card, including every member's RSVP slot. */
export function serializeCampaignSchedule(campaignId: string): CampaignSchedule {
  const row = db
    .prepare("SELECT * FROM campaign_schedule WHERE campaign_id = ?")
    .get(campaignId) as CampaignScheduleRow | undefined;
  const rsvpRows = db
    .prepare("SELECT * FROM campaign_schedule_rsvps WHERE campaign_id = ?")
    .all(campaignId) as CampaignScheduleRsvpRow[];
  const byUser = new Map(rsvpRows.map((entry) => [entry.user_id, entry]));
  const members = db
    .prepare(
      `SELECT m.user_id, m.role, u.display_name
       FROM campaign_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.campaign_id = ?
       ORDER BY CASE m.role WHEN 'gm' THEN 0 ELSE 1 END, u.display_name COLLATE NOCASE ASC`
    )
    .all(campaignId) as { user_id: string; role: string; display_name: string }[];
  return {
    nextSessionAt: row?.next_session_at ?? null,
    durationMinutes: Number(row?.duration_minutes ?? DEFAULT_SESSION_MINUTES),
    note: row?.note ?? "",
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by ?? null,
    rsvps: members.map((member) => {
      const rsvp = byUser.get(member.user_id);
      const status: RsvpStatus | null =
        rsvp && isRsvpStatus(rsvp.status) ? (rsvp.status as RsvpStatus) : null;
      return {
        userId: member.user_id,
        displayName: member.display_name,
        role: member.role === "gm" ? "gm" : "player",
        status,
        updatedAt: rsvp?.updated_at ?? null,
      };
    }),
  };
}

export function broadcastCampaignSchedule(
  app: FastifyInstance,
  campaignId: string
): CampaignSchedule {
  const schedule = serializeCampaignSchedule(campaignId);
  app.broadcastCampaign(campaignId, "schedule:updated", schedule);
  return schedule;
}

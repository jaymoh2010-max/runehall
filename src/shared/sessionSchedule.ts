import type { CampaignSchedule, CampaignSession, RsvpStatus } from "./types";

export const RSVP_STATUSES: RsvpStatus[] = ["yes", "maybe", "no"];
export const DEFAULT_SESSION_MINUTES = 180;
export const MAX_SESSION_MINUTES = 720;

export function isRsvpStatus(value: unknown): value is RsvpStatus {
  return value === "yes" || value === "maybe" || value === "no";
}

export function normalizeScheduleInput(value: unknown): {
  nextSessionAt: number | null;
  durationMinutes: number;
  note: string;
} {
  const record =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  let nextSessionAt: number | null = null;
  if (typeof record.nextSessionAt === "number" && Number.isFinite(record.nextSessionAt)) {
    const rounded = Math.round(record.nextSessionAt);
    // Accept a sensible calendar range (2000-01-01 through 2100-01-01).
    const min = Date.UTC(2000, 0, 1);
    const max = Date.UTC(2100, 0, 1);
    if (rounded >= min && rounded <= max) nextSessionAt = rounded;
  }
  const rawMinutes = Number(record.durationMinutes);
  const durationMinutes = Number.isFinite(rawMinutes)
    ? Math.max(15, Math.min(MAX_SESSION_MINUTES, Math.round(rawMinutes)))
    : DEFAULT_SESSION_MINUTES;
  const note =
    typeof record.note === "string" ? record.note.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  return { nextSessionAt, durationMinutes, note };
}

export function emptySchedule(): CampaignSchedule {
  return {
    nextSessionAt: null,
    durationMinutes: DEFAULT_SESSION_MINUTES,
    note: "",
    updatedAt: null,
    updatedBy: null,
    rsvps: [],
  };
}

export function formatUtcTimestamp(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

function icsDate(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function icsUtf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function foldIcsLine(line: string): string {
  if (icsUtf8Length(line) <= 73) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const character of line) {
    const characterBytes = icsUtf8Length(character);
    if (current && currentBytes + characterBytes > 73) {
      parts.push(current);
      current = character;
      currentBytes = characterBytes;
    } else {
      current += character;
      currentBytes += characterBytes;
    }
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

export function buildNextSessionIcs(input: {
  campaignId: string;
  campaignName: string;
  campaignDescription?: string;
  nextSessionAt: number;
  durationMinutes: number;
  note: string;
  now?: number;
}): string {
  const start = input.nextSessionAt;
  const end = start + Math.max(15, input.durationMinutes) * 60_000;
  const description = [input.note, input.campaignDescription].filter(Boolean).join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Runehall//Session Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:runehall-${input.campaignId}-${start}@runehallvtt.com`,
    `DTSTAMP:${icsDate(input.now ?? Date.now())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`${input.campaignName} - Next Session`)}`,
    ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

function formatDuration(startedAt: number, endedAt: number | null): string {
  if (!endedAt) return "in progress";
  const minutes = Math.max(0, Math.round((endedAt - startedAt) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function buildCampaignRecap(input: {
  campaignName: string;
  campaignDescription?: string;
  schedule?: Pick<CampaignSchedule, "nextSessionAt" | "durationMinutes" | "note">;
  sessions: CampaignSession[];
  generatedAt?: number;
}): string {
  const lines: string[] = [`# ${input.campaignName} - Campaign Recap`, ""];
  if (input.campaignDescription?.trim()) {
    lines.push(input.campaignDescription.trim(), "");
  }
  lines.push(
    `Generated ${formatUtcTimestamp(input.generatedAt ?? Date.now())}`,
    "",
    "## Next session",
    ""
  );
  const schedule = input.schedule;
  if (schedule?.nextSessionAt) {
    lines.push(
      `- Scheduled: ${formatUtcTimestamp(schedule.nextSessionAt)}`,
      `- Expected duration: ${schedule.durationMinutes} minutes`
    );
    if (schedule.note.trim()) lines.push(`- Note: ${schedule.note.trim()}`);
  } else {
    lines.push("- Not scheduled yet.");
  }
  lines.push("", "## Session log", "");
  const ordered = [...input.sessions].sort((left, right) => left.number - right.number);
  if (!ordered.length) {
    lines.push("_No sessions logged yet._");
  } else {
    for (const session of ordered) {
      const title = session.title?.trim() || `Session ${session.number}`;
      lines.push(
        `### Session ${session.number} - ${title}`,
        "",
        `- Started: ${formatUtcTimestamp(session.startedAt)}`,
        `- Duration: ${formatDuration(session.startedAt, session.endedAt)}`,
        "",
        session.summary?.trim() || "_No recap recorded._",
        ""
      );
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

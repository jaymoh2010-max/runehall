import { describe, expect, it } from "vitest";
import {
  buildCampaignRecap,
  buildNextSessionIcs,
  emptySchedule,
  isRsvpStatus,
  normalizeScheduleInput,
} from "../src/shared/sessionSchedule";
import type { CampaignSession } from "../src/shared/types";

describe("session scheduling helpers", () => {
  it("normalizes schedule input safely", () => {
    const when = Date.UTC(2026, 11, 20, 19, 30);
    expect(
      normalizeScheduleInput({
        nextSessionAt: when,
        durationMinutes: 9999,
        note: "  Bring   snacks\nand dice  ",
      })
    ).toEqual({
      nextSessionAt: when,
      durationMinutes: 720,
      note: "Bring snacks and dice",
    });
    expect(normalizeScheduleInput({ nextSessionAt: 0, durationMinutes: 1, note: 42 })).toEqual({
      nextSessionAt: null,
      durationMinutes: 15,
      note: "",
    });
    expect(normalizeScheduleInput(null)).toEqual({
      nextSessionAt: null,
      durationMinutes: 180,
      note: "",
    });
    expect(isRsvpStatus("yes")).toBe(true);
    expect(isRsvpStatus("no")).toBe(true);
    expect(isRsvpStatus("maybe")).toBe(true);
    expect(isRsvpStatus("attending")).toBe(false);
    expect(emptySchedule().rsvps).toEqual([]);
  });

  it("builds an escaped ICS event with UTC start/end", () => {
    const start = Date.UTC(2026, 11, 20, 19, 0);
    const ics = buildNextSessionIcs({
      campaignId: "camp_1",
      campaignName: "Friday, Game; Night",
      campaignDescription: "Line one\nLine two",
      nextSessionAt: start,
      durationMinutes: 150,
      note: "Bring snacks, dice; be ready",
      now: Date.UTC(2026, 11, 17, 12, 0),
    });
    expect(ics).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(ics).toContain("UID:runehall-camp_1-1797793200000@runehallvtt.com");
    expect(ics).toContain("DTSTAMP:20261217T120000Z");
    expect(ics).toContain("DTSTART:20261220T190000Z");
    expect(ics).toContain("DTEND:20261220T213000Z");
    expect(ics).toContain("SUMMARY:Friday\\, Game\\; Night - Next Session");
    expect(ics).toContain("DESCRIPTION:Bring snacks\\, dice\\; be ready\\n\\nLine one\\nLine two");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);

    const folded = buildNextSessionIcs({
      campaignId: "camp_utf8",
      campaignName: "🎲".repeat(30),
      nextSessionAt: start,
      durationMinutes: 120,
      note: "",
      now: Date.UTC(2026, 11, 17, 12, 0),
    });
    for (const line of folded.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(folded).not.toContain("\uFFFD");
    expect(folded.replace(/\r\n /g, "")).toContain("🎲".repeat(30));
  });

  it("builds a markdown recap with schedule and session history", () => {
    const startedAt = Date.UTC(2026, 11, 10, 18, 0);
    const sessions: CampaignSession[] = [
      {
        id: "s1",
        campaignId: "c1",
        number: 1,
        title: "Into the Vault",
        summary: "The party found the brass key.",
        status: "ended",
        startedAt,
        endedAt: startedAt + 95 * 60_000,
        startedBy: "u1",
        endedBy: "u1",
        createdAt: startedAt,
        updatedAt: startedAt,
      },
    ];
    const recap = buildCampaignRecap({
      campaignName: "Test Campaign",
      campaignDescription: "A dungeon crawl.",
      schedule: {
        nextSessionAt: Date.UTC(2026, 11, 20, 19, 0),
        durationMinutes: 180,
        note: "Meet at the library.",
      },
      sessions,
      generatedAt: Date.UTC(2026, 11, 17, 12, 0),
    });
    expect(recap).toContain("# Test Campaign - Campaign Recap");
    expect(recap).toContain("## Next session");
    expect(recap).toContain("- Scheduled: 2026-12-20 19:00 UTC");
    expect(recap).toContain("- Note: Meet at the library.");
    expect(recap).toContain("### Session 1 - Into the Vault");
    expect(recap).toContain("- Duration: 1h 35m");
    expect(recap).toContain("The party found the brass key.");
    const empty = buildCampaignRecap({
      campaignName: "Empty",
      sessions: [],
      generatedAt: Date.UTC(2026, 11, 17, 12, 0),
    });
    expect(empty).toContain("- Not scheduled yet.");
    expect(empty).toContain("_No sessions logged yet._");
  });
});

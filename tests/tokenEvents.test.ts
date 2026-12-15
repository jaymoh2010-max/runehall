import { describe, expect, it } from "vitest";
import { tokenBroadcaster, type BroadcastTarget } from "../src/shared/tokenBroadcast";
import type { Token } from "../src/shared/types";

const token = (overrides: Partial<Token> = {}): Token => ({
  id: "tok_hidden",
  sceneId: "scene_1",
  name: "Lurker",
  imageUrl: null,
  characterId: null,
  ownerId: null,
  x: 100,
  y: 100,
  size: 1,
  visionRadius: 60,
  lightRadius: 0,
  lightColor: "#ffffff",
  visionMode: "normal",
  color: "#a34a4a",
  hpCurrent: 10,
  hpMax: 10,
  ac: 15,
  initiativeBonus: null,
  groupId: null,
  groupName: null,
  conditions: [],
  hidden: true,
  locked: false,
  sortOrder: 0,
  ...overrides,
});

function collect(
  isSceneVisible: (sceneId: string) => boolean = () => true,
  isTokenVisibleToPlayers: (token: Pick<Token, "sceneId" | "x" | "y" | "size">) => boolean = () =>
    true
) {
  const events: { event: string; target: BroadcastTarget | undefined; payload: unknown }[] = [];
  const eventsFor = tokenBroadcaster(
    (event, payload, target) => {
      events.push({ event, target, payload });
    },
    isSceneVisible,
    isTokenVisibleToPlayers
  );
  return { events, eventsFor };
}

describe("hidden token broadcasts", () => {
  it("sends hidden token creation only to the GM", () => {
    const { events, eventsFor } = collect();
    eventsFor.created(token());
    expect(events).toEqual([
      {
        event: "token:created",
        target: "gm",
        payload: expect.objectContaining({ id: "tok_hidden" }),
      },
    ]);
  });

  it("sends visible token creation to the GM and a redacted copy to players", () => {
    const { events, eventsFor } = collect();
    eventsFor.created(token({ hidden: false }));
    expect(events.map((entry) => entry.target)).toEqual(["gm", "players"]);
    expect(events[1].payload).toEqual(
      expect.objectContaining({ id: "tok_hidden", hpCurrent: null, hpMax: null, ac: null })
    );
  });

  it("keeps fog-hidden live token events off the player room", () => {
    const { events, eventsFor } = collect(
      () => true,
      () => false
    );
    eventsFor.created(token({ hidden: false }));
    eventsFor.updated(token({ hidden: false }), false);
    eventsFor.moved({ tokenId: "tok_hidden", sceneId: "scene_1", x: 110, y: 110 }, false, false);
    eventsFor.deleted({ tokenId: "tok_hidden", sceneId: "scene_1" }, false, false);
    expect(events.every((entry) => entry.target === "gm")).toBe(true);
  });

  it("sends a fog-hidden owned token only to its owner's room", () => {
    const { events, eventsFor } = collect(
      () => true,
      () => false
    );
    eventsFor.created(token({ hidden: false, ownerId: "user_player" }));
    eventsFor.updated(token({ hidden: false, ownerId: "user_player" }), false);
    eventsFor.moved(
      { tokenId: "tok_hidden", sceneId: "scene_1", x: 110, y: 110 },
      false,
      false,
      "user_player"
    );
    eventsFor.deleted({ tokenId: "tok_hidden", sceneId: "scene_1" }, false, false, "user_player");
    expect(events.map((entry) => entry.target)).toEqual([
      "gm",
      { user: "user_player" },
      "gm",
      { user: "user_player" },
      "gm",
      { user: "user_player" },
      "gm",
      { user: "user_player" },
    ]);
  });

  it("treats hiding and showing as delete/create for players", () => {
    const { events, eventsFor } = collect();
    eventsFor.updated(token({ hidden: true }), false);
    expect(events).toEqual([
      { event: "token:updated", target: "gm", payload: expect.objectContaining({ hidden: true }) },
      {
        event: "token:deleted",
        target: "players",
        payload: { tokenId: "tok_hidden", sceneId: "scene_1" },
      },
    ]);

    events.length = 0;
    eventsFor.updated(token({ hidden: false }), true);
    expect(events).toEqual([
      { event: "token:updated", target: "gm", payload: expect.objectContaining({ hidden: false }) },
      {
        event: "token:created",
        target: "players",
        payload: expect.objectContaining({ hidden: false }),
      },
    ]);
  });

  it("does not send updates or moves for an unchanged hidden token to players", () => {
    const { events, eventsFor } = collect();
    eventsFor.updated(token(), true);
    eventsFor.moved({ tokenId: "tok_hidden", sceneId: "scene_1", x: 200, y: 100 }, true);
    expect(events.map((entry) => entry.target)).toEqual(["gm", "gm"]);
  });

  it("never targets players with token events from a GM-only scene", () => {
    const { events, eventsFor } = collect(() => false);
    eventsFor.created(token({ hidden: false }));
    eventsFor.updated(token({ hidden: false }), false);
    eventsFor.moved({ tokenId: "tok_hidden", sceneId: "scene_1", x: 200, y: 100 }, false);
    eventsFor.deleted({ tokenId: "tok_hidden", sceneId: "scene_1" }, false);
    expect(events.every((entry) => entry.target === "gm")).toBe(true);
  });

  it("supports per-user visibility audiences", () => {
    const events: { event: string; target: BroadcastTarget | undefined; payload: unknown }[] = [];
    const eventsFor = tokenBroadcaster(
      (event, payload, target) => events.push({ event, target, payload }),
      () => true,
      () => true,
      { audienceFor: () => ({ users: ["user_a", "user_b"] }) }
    );
    eventsFor.created(token({ hidden: false }));
    eventsFor.updated(token({ hidden: false }), false);
    expect(events.map((entry) => entry.target)).toEqual([
      "gm",
      { users: ["user_a", "user_b"] },
      "gm",
      { users: ["user_a", "user_b"] },
    ]);
  });

  it("broadcasts visible updates with GM stats and player redaction, moves, and deletions", () => {
    const { events, eventsFor } = collect();
    eventsFor.updated(token({ hidden: false }), false);
    eventsFor.moved({ tokenId: "tok_hidden", sceneId: "scene_1", x: 200, y: 100 }, false);
    eventsFor.deleted({ tokenId: "tok_hidden", sceneId: "scene_1" }, false);
    expect(events.map((entry) => entry.target)).toEqual(["gm", "players", "all", "all"]);
  });
});

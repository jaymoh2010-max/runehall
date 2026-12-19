import type { ChatMessage, RollResult } from "./types";

function isRollResult(data: ChatMessage["data"]): data is RollResult {
  return Boolean(data && typeof data === "object" && "total" in data);
}

/**
 * Remove the outcome of a secret (blind) roll for a viewer who is not the GM.
 * The label, roller, and roll kind stay so the player knows the check
 * happened; dice, total, DC, and degree are stripped.
 */
export function concealBlindRoll(message: ChatMessage): ChatMessage {
  if (message.type !== "roll" || !isRollResult(message.data) || !message.data.blind) {
    return message;
  }
  const data = message.data;
  return {
    ...message,
    data: {
      formula: "",
      total: 0,
      terms: [],
      constants: [],
      breakdown: "",
      d20: null,
      dc: null,
      degree: null,
      label: data.label,
      requestId: data.requestId ?? null,
      characterId: data.characterId ?? null,
      ...(data.rollKind ? { rollKind: data.rollKind } : {}),
      blind: true,
      concealed: true,
    },
  };
}

/** Apply a viewer's visibility rules to a message before sending it. */
export function messageForViewer(message: ChatMessage, isGm: boolean): ChatMessage {
  return isGm ? message : concealBlindRoll(message);
}

export type ChatFilter = "all" | "talk" | "rolls" | "requests" | "private";

export function filterChatMessages(messages: ChatMessage[], filter: ChatFilter): ChatMessage[] {
  if (filter === "all") return messages;
  if (filter === "talk") return messages.filter((message) => message.type === "chat");
  if (filter === "rolls") return messages.filter((message) => message.type === "roll");
  if (filter === "requests") return messages.filter((message) => message.type === "request");
  return messages.filter((message) => message.visibility === "gm");
}

export function rollResponsesForRequest(messages: ChatMessage[], requestId: string): ChatMessage[] {
  return messages.filter(
    (message) =>
      message.type === "roll" &&
      message.data !== null &&
      "total" in message.data &&
      message.data.requestId === requestId
  );
}

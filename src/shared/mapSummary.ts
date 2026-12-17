import type { InitiativeEntry, Token } from "./types";

export interface MapSummaryInput {
  sceneName: string;
  width: number;
  height: number;
  gridSize: number;
  tokens: Token[];
  isGm?: boolean;
  preview?: boolean;
  selectedTokenId?: string | null;
  initiative?: InitiativeEntry[];
  round?: number;
  turnIndex?: number;
}

export interface MapSummary {
  title: string;
  overview: string;
  selection: string;
  turn: string;
  tokens: string[];
  /** Concise update text for a polite live region. */
  live: string;
}

function conditionText(token: Token): string {
  return token.conditions
    .map((condition) => {
      const value = condition.value ? ` ${condition.value}` : "";
      const duration = condition.duration ? ` (${condition.duration} rounds)` : "";
      return `${condition.name}${value}${duration}`;
    })
    .filter(Boolean)
    .join(", ");
}

export function describeMapToken(
  token: Token,
  options: { isGm?: boolean; includePosition?: boolean } = {}
): string {
  const kinds: string[] = [];
  if (token.characterId) kinds.push("character token");
  else if (token.companionId) kinds.push("companion token");
  else if (token.monsterId) kinds.push("monster token");
  else kinds.push("token");
  if (options.isGm && token.hidden) kinds.push("hidden");
  if (token.locked) kinds.push("locked");
  if (token.hpCurrent !== null && token.hpMax !== null) {
    kinds.push(`${token.hpCurrent} of ${token.hpMax} hit points`);
  }
  if (options.isGm && token.ac !== null) kinds.push(`AC ${token.ac}`);
  const conditions = conditionText(token);
  if (conditions) kinds.push(`conditions: ${conditions}`);
  if (token.groupName) kinds.push(`group ${token.groupName}`);
  if (options.includePosition) {
    kinds.push(`at ${Math.round(token.x)} by ${Math.round(token.y)}`);
  }
  return `${token.name} (${kinds.join(", ")})`;
}

/** Build the screen-reader map summary and the concise live-region update. */
export function buildMapSummary(input: MapSummaryInput): MapSummary {
  const isGm = Boolean(input.isGm);
  const tokens = input.tokens.filter((token) => isGm || !token.hidden);
  const title = `Current map: ${input.sceneName || "Unnamed scene"}`;
  const overview = `${tokens.length} ${tokens.length === 1 ? "token" : "tokens"} on a ${Math.max(
    0,
    Math.round(input.width)
  )} by ${Math.max(0, Math.round(input.height))} pixel map with a ${Math.max(
    1,
    Math.round(input.gridSize)
  )} pixel grid.`;
  const selectedToken = input.selectedTokenId
    ? (tokens.find((token) => token.id === input.selectedTokenId) ?? null)
    : null;
  const selection = selectedToken
    ? `Selected: ${describeMapToken(selectedToken, { isGm, includePosition: true })}.`
    : input.selectedTokenId
      ? "The selected token is not visible on this map."
      : "No token selected.";

  const entries = input.initiative ?? [];
  let turn = "No active initiative.";
  if (entries.length) {
    const boundedIndex = Math.max(0, Math.min(entries.length - 1, input.turnIndex ?? 0));
    const current = entries[boundedIndex];
    const round = input.round ? `Round ${input.round}. ` : "";
    const state = current.pending
      ? " Waiting for initiative."
      : current.pendingStart
        ? " Start-of-turn choice pending."
        : "";
    turn = `${round}Turn ${boundedIndex + 1} of ${entries.length}: ${current.name}.${state}`;
  }

  const tokenLines = tokens.map((token) =>
    describeMapToken(token, { isGm, includePosition: true })
  );
  const live = [
    `${input.sceneName || "Unnamed scene"}: ${tokens.length} ${
      tokens.length === 1 ? "token" : "tokens"
    }.`,
    selectedToken
      ? `Selected ${selectedToken.name}.`
      : input.selectedTokenId
        ? "Selection hidden."
        : "",
    turn,
  ]
    .filter(Boolean)
    .join(" ");

  return { title, overview, selection, turn, tokens: tokenLines, live };
}

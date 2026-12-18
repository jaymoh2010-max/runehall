import "../../styles.chat.css";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  Dices,
  EyeOff,
  Loader2,
  Megaphone,
  MessageSquare,
  Send,
  Sparkles,
  Star,
  Swords,
} from "lucide-react";
import type {
  ChatMessage,
  DiceRollMeta,
  FavoriteRoll,
  PublicUser,
  RollRequest,
  RollResult,
  PresenceUser,
  Token,
} from "../../../shared/types";
import {
  FAVORITE_KIND_LABELS,
  favoriteRollMeta,
  type FavoriteCharacterGroup,
} from "../../../shared/favorites";
import { DEGREE_LABELS, applyRollMode, validateFormula, type RollMode } from "../../../shared/dice";
import { filterChatMessages, rollResponsesForRequest, type ChatFilter } from "../../../shared/chat";
import { formatTime } from "../../api";
import { formatRollLabel } from "./rollHelpers";
import { RollApplyModal } from "./RollApplyModal";
import { ActionCost, Avatar, Badge, Button, Input, Tag } from "../ui";

interface ChatPanelProps {
  messages: ChatMessage[];
  presence: PresenceUser[];
  user: PublicUser;
  isGm: boolean;
  onSend: (text: string, gmOnly: boolean) => void;
  onRoll: (
    formula: string,
    label: string,
    dc: number | null,
    gmOnly: boolean,
    requestId?: string | null,
    options?: { upgradeSuccess?: boolean; meta?: DiceRollMeta }
  ) => void;
  onRequest: (formula: string, label: string, dc: number | null) => void;
  disabled?: boolean;
  /** Needed for the GM roll-card apply flow. */
  campaignId?: string;
  /** Active-scene tokens offered as targets in the GM roll-card apply flow. */
  tokens?: Token[];
  /** Characters whose starred abilities appear in the Favorites tab. */
  favoriteCharacters?: FavoriteCharacterGroup[];
  showFavorites?: boolean;
}

export function ChatPanel({
  messages,
  presence,
  user,
  isGm,
  onSend,
  onRoll,
  onRequest,
  disabled,
  campaignId,
  tokens = [],
  favoriteCharacters = [],
  showFavorites = true,
}: ChatPanelProps) {
  const [tab, setTab] = useState<"chat" | "dice" | "favorites">("chat");
  const [filter, setFilter] = useState<ChatFilter>("all");
  const [text, setText] = useState("");
  const [formula, setFormula] = useState("1d20+5");
  const [label, setLabel] = useState("Check");
  const [dc, setDc] = useState("");
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  const [chatGmOnly, setChatGmOnly] = useState(false);
  const [rollGmOnly, setRollGmOnly] = useState(isGm);
  const [rollError, setRollError] = useState("");
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [applyMessage, setApplyMessage] = useState<ChatMessage | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filteredMessages = filterChatMessages(messages, filter);
  const effectiveFormula = applyRollMode(formula.trim(), rollMode);
  const rollLabel = formatRollLabel(label, formula, rollMode);

  // Follow new activity only while the reader is already at the bottom, so
  // scrolling back through an encounter is not interrupted by incoming rolls.
  const followRef = useRef(true);
  const seenCountRef = useRef(filteredMessages.length);
  const [unseen, setUnseen] = useState(0);
  const lastMessage = filteredMessages[filteredMessages.length - 1];

  const scrollToLatest = () => {
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
    followRef.current = true;
    setUnseen(0);
  };

  const onMessagesScroll = () => {
    const element = listRef.current;
    if (!element) return;
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    followRef.current = nearBottom;
    if (nearBottom) setUnseen(0);
  };

  useLayoutEffect(() => {
    // Switching views always lands on the newest activity.
    seenCountRef.current = filteredMessages.length;
    scrollToLatest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, filter]);

  useLayoutEffect(() => {
    const count = filteredMessages.length;
    const added = count - seenCountRef.current;
    seenCountRef.current = count;
    if (added <= 0) return;
    if (followRef.current || lastMessage?.userId === user.id) scrollToLatest();
    else setUnseen((current) => current + added);
  }, [filteredMessages.length, lastMessage?.userId, user.id]);

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    const clean = text.trim();
    if (!clean) return;
    onSend(clean, chatGmOnly);
    setText("");
  };

  const validate = () => {
    const validation = validateFormula(effectiveFormula);
    if (!validation.ok) {
      setRollError(validation.error ?? "Invalid formula.");
      return false;
    }
    setRollError("");
    return true;
  };

  const roll = () => {
    if (disabled || !validate()) return;
    onRoll(effectiveFormula, rollLabel, dc.trim() ? Number(dc) : null, rollGmOnly, activeRequestId);
    setActiveRequestId(null);
  };

  const requestRoll = () => {
    if (disabled || !validate()) return;
    onRequest(effectiveFormula, rollLabel, dc.trim() ? Number(dc) : null);
  };

  const applyRequest = (request: RollRequest, requestId: string) => {
    setFormula(request.formula);
    setLabel(request.label);
    setDc(request.dc === null ? "" : String(request.dc));
    setRollMode("normal");
    setActiveRequestId(requestId);
    setRollError("");
    setTab("dice");
  };

  return (
    <div className="chat-panel">
      <div className="chat-tabs">
        <button
          type="button"
          className={tab === "chat" ? "is-active" : ""}
          onClick={() => setTab("chat")}
        >
          <MessageSquare size={14} /> Table talk
        </button>
        <button
          type="button"
          className={tab === "dice" ? "is-active" : ""}
          onClick={() => setTab("dice")}
        >
          <Dices size={14} /> Dice tray
        </button>
        {showFavorites ? (
          <button
            type="button"
            className={tab === "favorites" ? "is-active" : ""}
            onClick={() => setTab("favorites")}
          >
            <Star size={14} /> Favorites
          </button>
        ) : null}
      </div>

      {tab === "dice" ? (
        <div className="dice-tray">
          <div className="dice-tray-head">
            <div>
              <h3>Roll the bones</h3>
              <p className="tiny muted">The server rolls and records the result.</p>
            </div>
            <Sparkles size={17} className="gold-text" />
          </div>
          <div className="dice-formula">
            <Input
              value={formula}
              onChange={(event) => setFormula(event.target.value)}
              placeholder="1d20+5"
              className="dice-formula-input"
              disabled={disabled}
              onKeyDown={(event) => {
                if (event.key === "Enter") roll();
              }}
            />
            <Button variant="primary" icon={<Dices size={15} />} onClick={roll} disabled={disabled}>
              Roll
            </Button>
          </div>
          {rollError ? <div className="auth-error">{rollError}</div> : null}
          <div className="segmented dice-roll-mode" role="group" aria-label="Roll mode">
            {(["normal", "advantage", "disadvantage"] as RollMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={rollMode === mode ? "is-active" : ""}
                onClick={() => setRollMode(mode)}
              >
                {mode === "normal" ? "Normal" : mode === "advantage" ? "Advantage" : "Disadvantage"}
              </button>
            ))}
          </div>
          {rollMode !== "normal" ? (
            <p className="tiny muted dice-mode-hint">
              {effectiveFormula !== formula.trim() ? (
                <>
                  Rolls as <span className="mono">{effectiveFormula}</span>
                </>
              ) : (
                "Advantage and disadvantage apply to a single d20 check."
              )}
            </p>
          ) : null}
          <div className="quick-dice">
            {[4, 6, 8, 10, 12, 20].map((sides) => (
              <button key={sides} type="button" onClick={() => setFormula(`1d${sides}`)}>
                d{sides}
              </button>
            ))}
          </div>
          <div className="dice-options">
            <label>
              <span className="tiny muted">Label</span>
              <Input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Perception"
              />
            </label>
            <label>
              <span className="tiny muted">DC (optional)</span>
              <Input
                type="number"
                value={dc}
                onChange={(event) => setDc(event.target.value)}
                placeholder="15"
              />
            </label>
          </div>
          <label className={`gm-toggle-row ${rollGmOnly ? "is-on" : ""}`}>
            <input
              type="checkbox"
              checked={rollGmOnly}
              onChange={(event) => setRollGmOnly(event.target.checked)}
            />
            <EyeOff size={14} />
            <span>{isGm ? "Secret GM roll" : "Whisper roll to GM"}</span>
          </label>
          <div className="dice-presets">
            <button
              type="button"
              onClick={() => {
                setFormula("1d20");
                setLabel("Check");
              }}
            >
              <Swords size={13} /> d20 check
            </button>
            <button
              type="button"
              onClick={() => {
                setFormula("1d20+5");
                setLabel("Attack");
              }}
            >
              <Swords size={13} /> Attack +5
            </button>
            <button
              type="button"
              onClick={() => {
                setFormula("1d8+3");
                setLabel("Damage");
              }}
            >
              <Dices size={13} /> 1d8+3 damage
            </button>
          </div>
          {isGm ? (
            <div className="dice-request-row">
              <span className="tiny muted">
                Ask the table to make this roll. Requests are always public.
              </span>
              <Button
                size="sm"
                variant="secondary"
                icon={<Megaphone size={13} />}
                onClick={requestRoll}
                disabled={disabled}
                title="Send this roll request to the table"
              >
                Request roll
              </Button>
            </div>
          ) : null}
        </div>
      ) : tab === "favorites" ? (
        <FavoriteTray
          groups={favoriteCharacters}
          disabled={disabled}
          onRoll={(roll) => {
            if (disabled) return;
            onRoll(roll.formula, roll.label, null, false, null, {
              upgradeSuccess: roll.upgradeSuccess,
              meta: favoriteRollMeta(roll),
            });
          }}
        />
      ) : (
        <div className="chat-log">
          <div className="chat-filters">
            {(
              [
                ["all", "All"],
                ["talk", "Talk"],
                ["rolls", "Rolls"],
                ["requests", "Requests"],
                ["private", "GM only"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={filter === value ? "is-active" : ""}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="chat-messages" ref={listRef} onScroll={onMessagesScroll}>
            {filteredMessages.length === 0 ? (
              <div className="chat-empty">
                <MessageSquare size={24} />
                <p>
                  {messages.length === 0
                    ? "No messages yet. Say hello to the table."
                    : "No messages match this filter."}
                </p>
              </div>
            ) : null}
            {filteredMessages.map((message) => (
              <ChatMessageRow
                key={message.id}
                message={message}
                self={message.userId === user.id}
                responses={rollResponsesForRequest(messages, message.id)}
                onUseRequest={applyRequest}
                onApplyRoll={isGm && campaignId ? (target) => setApplyMessage(target) : undefined}
              />
            ))}
          </div>
          {unseen > 0 ? (
            <button type="button" className="chat-new-activity" onClick={scrollToLatest}>
              <ArrowDown size={13} /> {unseen === 1 ? "1 new message" : `${unseen} new messages`}
            </button>
          ) : null}
        </div>
      )}

      <form className="chat-compose" onSubmit={send}>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={tab === "dice" ? "Send a message to the table…" : "Message the table…"}
          aria-label={tab === "dice" ? "Dice log message" : "Table message"}
          disabled={disabled}
          rows={2}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              const form = event.currentTarget.form;
              form?.requestSubmit();
            }
          }}
        />
        <div className="chat-compose-foot">
          <label className={`whisper-small ${chatGmOnly ? "is-on" : ""}`}>
            <input
              type="checkbox"
              checked={chatGmOnly}
              onChange={(event) => setChatGmOnly(event.target.checked)}
            />
            <EyeOff size={12} /> {isGm ? "GM only" : "Whisper GM"}
          </label>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            icon={<Send size={14} />}
            disabled={!text.trim() || disabled}
          >
            Send
          </Button>
        </div>
      </form>

      <div className="chat-presence">
        {presence.slice(0, 8).map((person) => (
          <span
            key={person.socketId}
            className="chat-presence-person"
            title={`${person.displayName} (${person.role === "gm" ? "GM" : "player"})`}
          >
            <Avatar name={person.displayName} src={person.avatarUrl} size={24} />
            <span className="presence-dot" />
          </span>
        ))}
        <span className="tiny muted">{presence.length} online</span>
      </div>
      {applyMessage && applyMessage.data && "total" in applyMessage.data && campaignId ? (
        <RollApplyModal
          key={applyMessage.id}
          campaignId={campaignId}
          message={applyMessage}
          roll={applyMessage.data}
          tokens={tokens}
          onClose={() => setApplyMessage(null)}
        />
      ) : null}
    </div>
  );
}

export function FavoriteTray({
  groups,
  disabled,
  onRoll,
}: {
  groups: FavoriteCharacterGroup[];
  disabled?: boolean;
  onRoll: (roll: FavoriteRoll) => void;
}) {
  const visibleGroups = groups.filter((group) => group.favorites.length > 0);
  const total = visibleGroups.reduce((count, group) => count + group.favorites.length, 0);
  if (!total) {
    return (
      <div className="favorites-tray">
        <div className="chat-empty">
          <Star size={24} />
          <p>No favorites yet. Star weapons, spells, and checks on your character sheet.</p>
        </div>
        <p className="tiny muted">
          Open your character sheet and click the star beside a roll to add it here.
        </p>
      </div>
    );
  }
  return (
    <div className="favorites-tray">
      <div className="dice-tray-head">
        <div>
          <h3>Favorites</h3>
          <p className="tiny muted">
            Roll your character&apos;s starred attacks, spells, and checks.
          </p>
        </div>
        <Star size={17} className="gold-text" />
      </div>
      {visibleGroups.map((group) => (
        <section key={group.characterId} aria-label={`${group.characterName} favorites`}>
          {visibleGroups.length > 1 ? <h4 className="gold-text">{group.characterName}</h4> : null}
          <div className="favorites-list">
            {group.favorites.map((favorite) => (
              <article className="favorite-card" key={favorite.id}>
                <div className="row">
                  <span className="tag tag-gold">{FAVORITE_KIND_LABELS[favorite.kind]}</span>
                  <strong>{favorite.name}</strong>
                  {favorite.actionCost || favorite.kind === "weapon" ? (
                    // Favorites saved before action costs were stored are still Strikes.
                    <ActionCost label={favorite.actionCost ?? "1 action"} />
                  ) : null}
                </div>
                {favorite.detail ? <p className="tiny muted">{favorite.detail}</p> : null}
                <div className="chip-row">
                  {favorite.rolls.map((roll, index) => (
                    <button
                      key={`${roll.label}-${roll.formula}-${index}`}
                      type="button"
                      className="favorite-roll"
                      disabled={disabled}
                      aria-label={`Roll ${roll.label}`}
                      title={`Roll ${roll.label} (${roll.formula})`}
                      onClick={() => onRoll(roll)}
                    >
                      <Dices size={12} />
                      <span>{roll.shortLabel}</span>
                      <small className="mono muted">{roll.formula}</small>
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <p className="tiny muted">
        Star or unstar abilities on your character sheet to update this list.
      </p>
    </div>
  );
}

function ChatMessageRow({
  message,
  self,
  responses,
  onUseRequest,
  onApplyRoll,
}: {
  message: ChatMessage;
  self: boolean;
  responses: ChatMessage[];
  onUseRequest: (request: RollRequest, requestId: string) => void;
  onApplyRoll?: (message: ChatMessage) => void;
}) {
  const data = message.data;
  if (message.type === "request" && data && !("total" in data)) {
    return (
      <div className={`chat-message chat-request ${self ? "is-self" : ""}`}>
        <div className="chat-message-head">
          <Avatar name={message.authorName} size={23} />
          <strong>{message.authorName}</strong>
          <span className="tiny muted">{formatTime(message.createdAt)}</span>
        </div>
        <RequestCard
          data={data}
          responses={responses}
          onUse={() => onUseRequest(data, message.id)}
        />
      </div>
    );
  }
  if (message.type === "roll" && data && "total" in data) {
    return (
      <div
        className={`chat-message chat-roll ${self ? "is-self" : ""} ${message.visibility === "gm" ? "is-private" : ""}`}
      >
        <div className="chat-message-head">
          <Avatar name={message.authorName} size={23} />
          <strong>{message.authorName}</strong>
          <span className="tiny muted">{formatTime(message.createdAt)}</span>
          {message.visibility === "gm" ? (
            <Badge tone="gold">
              <EyeOff size={10} /> private
            </Badge>
          ) : null}
        </div>
        <RollCard data={data} onApply={onApplyRoll ? () => onApplyRoll(message) : undefined} />
      </div>
    );
  }
  return (
    <div
      className={`chat-message ${self ? "is-self" : ""} ${message.visibility === "gm" ? "is-private" : ""} ${message.type === "system" ? "is-system" : ""}`}
    >
      <div className="chat-message-head">
        <Avatar name={message.authorName} size={23} />
        <strong>{message.authorName}</strong>
        <span className="tiny muted">{formatTime(message.createdAt)}</span>
        {message.visibility === "gm" ? (
          <Badge tone="gold">
            <EyeOff size={10} /> private
          </Badge>
        ) : null}
      </div>
      <p className="chat-text">{message.content}</p>
    </div>
  );
}

function RequestCard({
  data,
  responses,
  onUse,
}: {
  data: RollRequest;
  responses: ChatMessage[];
  onUse: () => void;
}) {
  const completed = responses.filter((message) => message.data && "total" in message.data);
  const successes = completed.filter((message) => {
    const result = message.data as RollResult;
    return result.degree === "success" || result.degree === "critical-success";
  }).length;
  const failures = completed.filter((message) => {
    const result = message.data as RollResult;
    return result.degree === "failure" || result.degree === "critical-failure";
  }).length;
  return (
    <div className="roll-request-card">
      <div className="roll-request-head">
        <span>
          <Megaphone size={12} /> {data.group ? "Group check requested" : "Roll requested"}
        </span>
        <span className="row" style={{ gap: 5 }}>
          {data.group ? <Badge tone="gold">Group check</Badge> : null}
          {data.dc !== null ? <Badge tone="gold">DC {data.dc}</Badge> : null}
          {data.group && completed.length ? (
            <Badge tone={failures ? "red" : "green"}>
              {successes} pass · {failures} fail
            </Badge>
          ) : null}
          {completed.length ? (
            <Badge tone="green">
              {completed.length} response{completed.length === 1 ? "" : "s"}
            </Badge>
          ) : null}
        </span>
      </div>
      <div className="roll-request-body">
        <div>
          <strong>{data.label}</strong>
          <span className="mono tiny muted">{data.formula}</span>
        </div>
        <Button size="sm" variant="secondary" icon={<Dices size={13} />} onClick={onUse}>
          Open dice tray
        </Button>
      </div>
      {completed.length ? (
        <div className="roll-request-responses">
          {completed.map((message) => {
            const result = message.data as RollResult;
            return (
              <span key={message.id} className="roll-request-response">
                <strong>{message.authorName}</strong>
                <span>{result.total}</span>
                {result.degree ? (
                  <span className="tiny muted">{DEGREE_LABELS[result.degree]}</span>
                ) : null}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function RollCard({ data, onApply }: { data: RollResult; onApply?: () => void }) {
  const tone =
    data.degree === "critical-success" || data.degree === "success"
      ? "success"
      : data.degree === "failure" || data.degree === "critical-failure"
        ? "failure"
        : "neutral";
  return (
    <div className={`roll-card ${tone} ${data.degree ?? ""}`}>
      <div className="roll-card-head">
        <span>{data.label || "Roll"}</span>
        <span className="mono tiny muted">{data.formula}</span>
      </div>
      <div className="roll-card-main">
        <strong>{data.total}</strong>
        {data.degree ? (
          <Badge tone={tone === "success" ? "green" : tone === "failure" ? "red" : "neutral"}>
            {DEGREE_LABELS[data.degree]}
          </Badge>
        ) : null}
        {data.degreeUpgraded ? (
          <span title="A class feature upgraded this success">
            <Badge tone="gold">Upgraded</Badge>
          </span>
        ) : null}
        {data.dc !== null ? <span className="tiny muted">vs DC {data.dc}</span> : null}
      </div>
      <div className="roll-card-breakdown">{data.breakdown}</div>
      {data.targets?.length ? (
        <div className="roll-card-targets">
          Target: {data.targets.map((target) => target.name).join(", ")}
        </div>
      ) : null}
      {onApply ? (
        <div className="roll-card-actions">
          <Button size="sm" variant="secondary" onClick={onApply}>
            Apply…
          </Button>
        </div>
      ) : null}
    </div>
  );
}

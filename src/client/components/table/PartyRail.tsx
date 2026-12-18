import { useMemo, useState } from "react";
import { Heart, Shield, Sparkles, Swords, Users } from "lucide-react";
import type { CharacterRecord, PresenceUser, Token } from "../../../shared/types";
import { signed } from "../../../shared/rules";
import { Avatar, Tag } from "../ui";
import { characterPartyAvatarUrl } from "./characterAvatar";
import { CHARACTER_DRAG_TYPE, type CharacterDragPayload } from "./characterDrag";

interface PartyRailProps {
  characters: CharacterRecord[];
  tokens: Token[];
  presence: PresenceUser[];
  sceneId: string | null;
  selectedTokenId: string | null;
  onSelectToken: (tokenId: string) => void;
  onOpenCharacter?: (characterId: string) => void;
  canDragCharacter?: (character: CharacterRecord) => boolean;
}

export function PartyRail({
  characters,
  tokens,
  presence,
  sceneId,
  selectedTokenId,
  onSelectToken,
  onOpenCharacter,
  canDragCharacter,
}: PartyRailProps) {
  const onlineUserIds = useMemo(() => new Set(presence.map((person) => person.userId)), [presence]);
  const [popoverPosition, setPopoverPosition] = useState<{ id: string; top: number } | null>(null);

  // Center the card on its avatar, but keep it inside the table body. Without
  // this the first row's card extends above the toolbar and is hidden behind
  // the sticky top bar.
  const positionPopover = (characterId: string, item: HTMLDivElement) => {
    const popover = item.querySelector<HTMLDivElement>(".party-popover");
    const body = item.closest<HTMLElement>(".vtt-body");
    if (!popover || !body) return;
    const itemRect = item.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const height = popover.offsetHeight;
    const margin = 8;
    const minTop = bodyRect.top + margin;
    const maxTop = Math.max(
      minTop,
      Math.min(window.innerHeight, bodyRect.bottom) - height - margin
    );
    const centeredTop = itemRect.top + itemRect.height / 2 - height / 2;
    const clampedTop = Math.max(minTop, Math.min(centeredTop, maxTop));
    setPopoverPosition({
      id: characterId,
      top: clampedTop - itemRect.top + height / 2,
    });
  };

  return (
    <aside className="vtt-party-rail" aria-label="Party roster">
      <div className="party-rail-label" title="Party roster">
        <Users size={14} />
        <span>Party</span>
      </div>
      <div className="party-rail-list">
        {characters.map((character) => {
          const token = sceneId
            ? tokens.find(
                (item) =>
                  item.characterId === character.id && item.sceneId === sceneId && !item.hidden
              )
            : null;
          const summary = character.summary;
          const avatarUrl = characterPartyAvatarUrl(character, token);
          const currentHp = summary?.currentHp ?? summary?.hp ?? 0;
          const maxHp = summary?.hp ?? 0;
          const tempHp = summary?.tempHp ?? 0;
          const hpPercent = maxHp > 0 ? Math.max(0, Math.min(100, (currentHp / maxHp) * 100)) : 0;
          const isSelected = Boolean(token && token.id === selectedTokenId);
          const isOnline = onlineUserIds.has(character.userId);
          const canDrag = canDragCharacter?.(character) ?? false;
          return (
            <div
              key={character.id}
              className="party-rail-item"
              onMouseEnter={(event) => positionPopover(character.id, event.currentTarget)}
              onFocus={(event) => positionPopover(character.id, event.currentTarget)}
            >
              <button
                type="button"
                className={`party-avatar-button ${isSelected ? "is-selected" : ""} ${token ? "is-on-scene" : ""} ${canDrag ? "is-draggable" : ""}`}
                aria-label={`${character.name}${summary ? `, level ${summary.level} ${summary.className}` : ", unfinished character"}. ${isOnline ? "Online" : "Offline"}. ${onOpenCharacter ? "Open character sheet." : "Preview only."}`}
                title={
                  onOpenCharacter
                    ? canDrag
                      ? "Drag onto the map to place this character"
                      : undefined
                    : "Exit player preview to open the character sheet"
                }
                disabled={!onOpenCharacter}
                draggable={canDrag && Boolean(onOpenCharacter)}
                onDragStart={(event) => {
                  if (!canDrag) return;
                  const payload: CharacterDragPayload = { characterId: character.id };
                  event.dataTransfer.setData(CHARACTER_DRAG_TYPE, JSON.stringify(payload));
                  event.dataTransfer.setData("text/plain", character.name);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onOpenCharacter?.(character.id)}
              >
                <Avatar name={character.name} src={avatarUrl} size={34} />
                <span className="party-avatar-level">{summary?.level ?? "?"}</span>
                <span className={`party-token-dot ${token ? "is-on-scene" : ""}`} />
                <span
                  className={`party-online-dot ${isOnline ? "is-online" : ""}`}
                  title={isOnline ? "Online" : "Offline"}
                />
              </button>

              <div
                className="party-popover"
                role="tooltip"
                style={
                  popoverPosition?.id === character.id ? { top: popoverPosition.top } : undefined
                }
              >
                <div className="party-popover-head">
                  <Avatar name={character.name} src={avatarUrl} size={48} />
                  <div className="party-popover-title">
                    <strong>{character.name}</strong>
                    <span>
                      {summary
                        ? `Level ${summary.level} ${summary.className || "Adventurer"}`
                        : "Unfinished character"}
                    </span>
                    <span className="tiny muted">
                      {summary
                        ? [summary.ancestry, summary.heritage].filter(Boolean).join(" · ")
                        : character.ownerName
                          ? `Played by ${character.ownerName}`
                          : "No sheet details yet"}
                    </span>
                  </div>
                  {token ? <Tag tone="gold">On scene</Tag> : <Tag>Off scene</Tag>}
                  {summary?.spellPreparationsPending ? <Tag tone="gold">Prepare spells</Tag> : null}
                </div>

                {summary ? (
                  <>
                    <div className="party-hp-block">
                      <div className="party-hp-label">
                        <span>
                          <Heart size={12} /> Hit points
                        </span>
                        <strong>
                          {currentHp} / {maxHp}
                          {tempHp ? <em> +{tempHp} temp</em> : null}
                        </strong>
                      </div>
                      <div className="party-hp-bar">
                        <span
                          className={hpPercent <= 25 ? "is-low" : ""}
                          style={{ width: `${hpPercent}%` }}
                        />
                      </div>
                    </div>

                    <div className="party-popover-stats">
                      <div>
                        <Shield size={12} />
                        <span>AC</span>
                        <strong>{summary.ac ?? "—"}</strong>
                      </div>
                      <div>
                        <Swords size={12} />
                        <span>Speed</span>
                        <strong>{summary.speed ?? "—"} ft.</strong>
                      </div>
                      <div>
                        <Sparkles size={12} />
                        <span>Perception</span>
                        <strong>{signed(summary.perception ?? 0)}</strong>
                      </div>
                      <div>
                        <span>Class DC</span>
                        <strong>{summary.classDc ?? "—"}</strong>
                      </div>
                      <div>
                        <span>Spell DC</span>
                        <strong>{summary.spellDc ?? "—"}</strong>
                      </div>
                      <div>
                        <span>Key ability</span>
                        <strong>{summary.keyAbility?.toUpperCase() || "—"}</strong>
                      </div>
                    </div>

                    <div className="party-save-row">
                      <span>
                        Fort <strong>{signed(summary.fortitude ?? 0)}</strong>
                      </span>
                      <span>
                        Ref <strong>{signed(summary.reflex ?? 0)}</strong>
                      </span>
                      <span>
                        Will <strong>{signed(summary.will ?? 0)}</strong>
                      </span>
                      <span>
                        Hero <strong>{summary.heroPoints ?? 0}</strong>
                      </span>
                      {(summary.focusPoints ?? 0) > 0 ? (
                        <span>
                          Focus <strong>{summary.focusPoints}</strong>
                        </span>
                      ) : null}
                    </div>

                    {(summary.conditions ?? []).length ? (
                      <div className="party-condition-row">
                        {(summary.conditions ?? []).map((condition) => (
                          <Tag key={condition} tone="red">
                            {condition}
                          </Tag>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="party-popover-empty">
                    This character hasn&apos;t been built yet. Open the sheet to finish it.
                  </p>
                )}

                <div className="party-popover-foot">
                  <span className="party-owner-presence">
                    <span className={`party-online-dot ${isOnline ? "is-online" : ""}`} />
                    {character.ownerName
                      ? `${character.ownerName} · ${isOnline ? "online" : "offline"}`
                      : isOnline
                        ? "Online"
                        : "Offline"}
                  </span>
                  <span>Click to open sheet</span>
                </div>
              </div>
            </div>
          );
        })}
        {!characters.length ? (
          <span className="party-rail-empty" title="No characters in this campaign yet">
            +
          </span>
        ) : null}
      </div>
    </aside>
  );
}

import "../../styles/layers/quick-roll-dock.css";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Dices, Star } from "lucide-react";
import type { FavoriteCharacterGroup } from "../../../shared/favorites";
import type { FavoriteRoll } from "../../../shared/types";
import { ActionCost } from "../ui";

const COLLAPSE_KEY = "runehall:quick-roll-dock-collapsed";

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Starred sheet rolls as one-click chips along the bottom of the map, so a
 * player can roll without opening the sheet. A switcher appears when the
 * viewer controls more than one starred character, such as a companion.
 */
export function QuickRollDock({
  groups,
  disabled,
  onRoll,
}: {
  groups: FavoriteCharacterGroup[];
  disabled?: boolean;
  onRoll: (roll: FavoriteRoll, characterId: string) => void;
}) {
  const visible = groups.filter((group) => group.favorites.length > 0);
  const [characterId, setCharacterId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(readCollapsed);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {
      // Private browsing can block storage; the dock still works.
    }
  }, [collapsed]);

  if (!visible.length) return null;
  const group = visible.find((entry) => entry.characterId === characterId) ?? visible[0];

  return (
    <section className={`quick-dock${collapsed ? " is-collapsed" : ""}`} aria-label="Quick rolls">
      <div className="quick-dock-head">
        <Star size={13} aria-hidden="true" />
        {visible.length > 1 ? (
          <select
            aria-label="Quick roll character"
            value={group.characterId}
            onChange={(event) => setCharacterId(event.target.value)}
          >
            {visible.map((entry) => (
              <option key={entry.characterId} value={entry.characterId}>
                {entry.characterName}
              </option>
            ))}
          </select>
        ) : (
          <strong>{group.characterName}</strong>
        )}
        <button
          type="button"
          className="quick-dock-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Show quick rolls" : "Hide quick rolls"}
          title={collapsed ? "Show quick rolls" : "Hide quick rolls"}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {collapsed ? null : (
        <div className="quick-dock-list">
          {group.favorites.map((favorite) => {
            const cost =
              favorite.actionCost ?? (favorite.kind === "weapon" ? "1 action" : undefined);
            return (
              <div className="quick-dock-item" key={favorite.id} title={favorite.detail}>
                <span className="quick-dock-name">
                  {cost ? <ActionCost label={cost} /> : null}
                  {favorite.name}
                </span>
                <span className="quick-dock-rolls">
                  {favorite.rolls.map((roll, index) => (
                    <button
                      key={`${roll.label}-${roll.formula}-${index}`}
                      type="button"
                      disabled={disabled}
                      aria-label={`Roll ${roll.label}`}
                      title={`Roll ${roll.label} (${roll.formula})`}
                      onClick={() => onRoll(roll, group.characterId)}
                    >
                      <Dices size={12} aria-hidden="true" />
                      <span>{favorite.rolls.length > 1 ? roll.shortLabel : roll.formula}</span>
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

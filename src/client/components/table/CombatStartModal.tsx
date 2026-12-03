import { useEffect, useState } from "react";
import type { Token } from "../../../shared/types";
import { Button, Modal, Tag } from "../ui";

export interface CombatPromptGroup {
  ownerId: string;
  ownerName: string;
  tokens: Token[];
}

function groupLabel(group: CombatPromptGroup): string {
  const names = new Set<string>();
  for (const token of group.tokens) {
    names.add(token.groupId ? (token.groupName ?? `${token.name} group`) : token.name);
  }
  return [...names].join(", ");
}

export function CombatStartModal({
  open,
  groups,
  onClose,
  onStart,
}: {
  open: boolean;
  groups: CombatPromptGroup[];
  onClose: () => void;
  onStart: (pendingTokenIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(groups.map((group) => group.ownerId)));
  }, [open, groups]);

  const allTokenIds = groups.flatMap((group) => group.tokens.map((token) => token.id));
  const selectedTokenIds = groups
    .filter((group) => selected.has(group.ownerId))
    .flatMap((group) => group.tokens.map((token) => token.id));

  const toggleOwner = (ownerId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(ownerId)) next.delete(ownerId);
      else next.add(ownerId);
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start combat"
      subtitle="Choose who rolls initiative. Monsters, NPCs, and unselected players roll automatically."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {groups.length ? (
            <>
              <Button variant="ghost" onClick={() => onStart([])}>
                Roll all automatically
              </Button>
              <Button
                variant="secondary"
                disabled={!selectedTokenIds.length}
                onClick={() => onStart(selectedTokenIds)}
              >
                Prompt selected
              </Button>
              <Button variant="primary" onClick={() => onStart(allTokenIds)}>
                Prompt whole party
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={() => onStart([])}>
              Start combat
            </Button>
          )}
        </>
      }
    >
      {groups.length ? (
        <>
          <div className="combat-prompt-toolbar">
            <span className="tiny muted">
              Prompt players to roll their own initiative. The rest of the table rolls immediately.
            </span>
            <div className="combat-prompt-toolbar-actions">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelected(new Set(groups.map((group) => group.ownerId)))}
              >
                Select all
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </div>
          </div>
          <div className="combat-prompt-list">
            {groups.map((group) => (
              <label className="combat-prompt-row" key={group.ownerId}>
                <input
                  type="checkbox"
                  checked={selected.has(group.ownerId)}
                  onChange={() => toggleOwner(group.ownerId)}
                />
                <span className="grow">
                  <strong>{group.ownerName}</strong>
                  <span className="tiny muted">{groupLabel(group)}</span>
                </span>
                <Tag tone="neutral">
                  {group.tokens.length} {group.tokens.length === 1 ? "token" : "tokens"}
                </Tag>
              </label>
            ))}
          </div>
          <p className="tiny muted">
            Selected players receive a pending initiative entry and roll from their table. Everyone
            else rolls immediately.
          </p>
        </>
      ) : (
        <p className="muted small">
          No player-owned combatants are on this scene. All initiative will be rolled automatically.
        </p>
      )}
    </Modal>
  );
}

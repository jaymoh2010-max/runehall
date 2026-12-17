import type { Token } from "../../../shared/types";
import { Button, Modal, Tag } from "../ui";

export function RollTargetPicker({
  open,
  title,
  subtitle,
  tokens,
  selectedTokenId,
  onClose,
  onChoose,
  elevated = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  tokens: Token[];
  selectedTokenId?: string | null;
  onClose: () => void;
  /** null means roll without a target; tokens are sorted by name. */
  onChoose: (token: Token | null) => void;
  elevated?: boolean;
}) {
  const sorted = [...tokens].sort((left, right) => left.name.localeCompare(right.name));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        subtitle ??
        "Pick a token on the active scene, or roll untargeted. Nothing is applied to a target until the GM confirms it from the roll card."
      }
      elevated={elevated}
      footer={
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      }
    >
      <div className="roll-target-picker">
        <button
          type="button"
          className="roll-target-option roll-target-untargeted"
          onClick={() => onChoose(null)}
        >
          <strong>Roll untargeted</strong>
          <span className="tiny muted">No target attached; apply manually if needed.</span>
        </button>
        {sorted.length ? (
          sorted.map((token) => (
            <button
              key={token.id}
              type="button"
              className={`roll-target-option ${selectedTokenId === token.id ? "is-selected" : ""}`}
              onClick={() => onChoose(token)}
            >
              <span>
                <strong>{token.name}</strong>
                <span className="tiny muted">
                  {" "}
                  {token.hpCurrent !== null && token.hpMax !== null
                    ? `HP ${token.hpCurrent}/${token.hpMax}`
                    : token.hpMax !== null
                      ? `HP —/${token.hpMax}`
                      : "HP —"}
                  {token.characterId ? " · linked character" : token.monsterId ? " · creature" : ""}
                </span>
              </span>
              {selectedTokenId === token.id ? <Tag tone="gold">Current</Tag> : null}
            </button>
          ))
        ) : (
          <p className="muted small">
            No tokens are on the active scene. You can still roll untargeted.
          </p>
        )}
      </div>
    </Modal>
  );
}

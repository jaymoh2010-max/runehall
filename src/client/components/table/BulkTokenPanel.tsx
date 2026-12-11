import { useState } from "react";
import { Eye, EyeOff, HeartPulse, Lock, Skull, Trash2, Unlock } from "lucide-react";
import type { Token } from "../../../shared/types";
import { useConditionOptions } from "../../conditionOptions";
import { Button, Field, Input, Modal, Select } from "../ui";

export function BulkTokenPanel({
  open,
  tokens,
  onClose,
  onSetHp,
  onDamage,
  onAddCondition,
  onClearConditions,
  onSetHidden,
  onSetLocked,
  onDelete,
}: {
  open: boolean;
  tokens: Token[];
  onClose: () => void;
  onSetHp: (hp: number) => void;
  onDamage: (amount: number) => void;
  onAddCondition: (name: string, value: number | null) => void;
  onClearConditions: () => void;
  onSetHidden: (hidden: boolean) => void;
  onSetLocked: (locked: boolean) => void;
  onDelete: () => void;
}) {
  const conditions = useConditionOptions();
  const [amount, setAmount] = useState("5");
  const [condition, setCondition] = useState(conditions[0]?.name ?? "Frightened");
  const [conditionValue, setConditionValue] = useState("1");
  const count = tokens.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk token actions"
      subtitle={`${count} selected token${count === 1 ? "" : "s"}. Changes apply to every selected token.`}
      wide
    >
      <div className="bulk-token-panel">
        <div className="bulk-token-list">
          {tokens.slice(0, 12).map((token) => (
            <span key={token.id}>{token.name}</span>
          ))}
          {tokens.length > 12 ? <span>+{tokens.length - 12} more</span> : null}
        </div>

        <section className="bulk-token-section">
          <h3>
            <HeartPulse size={15} /> Hit points
          </h3>
          <div className="bulk-token-row">
            <Field label="Amount">
              <Input
                type="number"
                min={0}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
            <Button variant="secondary" onClick={() => onSetHp(Math.max(0, Number(amount) || 0))}>
              Set current HP
            </Button>
            <Button
              variant="secondary"
              icon={<Skull size={14} />}
              onClick={() => onDamage(Math.max(0, Number(amount) || 0))}
            >
              Apply damage
            </Button>
          </div>
        </section>

        <section className="bulk-token-section">
          <h3>Conditions</h3>
          <div className="bulk-token-row">
            <Field label="Condition">
              <Select value={condition} onChange={(event) => setCondition(event.target.value)}>
                {conditions.map((entry) => (
                  <option key={entry.id} value={entry.name}>
                    {entry.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Value">
              <Input
                type="number"
                min={1}
                value={conditionValue}
                onChange={(event) => setConditionValue(event.target.value)}
              />
            </Field>
            <Button
              variant="secondary"
              onClick={() =>
                onAddCondition(
                  condition,
                  conditionValue.trim() ? Math.max(1, Number(conditionValue) || 1) : null
                )
              }
            >
              Add condition
            </Button>
            <Button variant="ghost" onClick={onClearConditions}>
              Clear conditions
            </Button>
          </div>
        </section>

        <section className="bulk-token-section">
          <h3>Visibility and state</h3>
          <div className="bulk-token-row">
            <Button
              variant="secondary"
              icon={<EyeOff size={14} />}
              onClick={() => onSetHidden(true)}
            >
              Hide
            </Button>
            <Button variant="secondary" icon={<Eye size={14} />} onClick={() => onSetHidden(false)}>
              Reveal
            </Button>
            <Button variant="secondary" icon={<Lock size={14} />} onClick={() => onSetLocked(true)}>
              Lock
            </Button>
            <Button
              variant="secondary"
              icon={<Unlock size={14} />}
              onClick={() => onSetLocked(false)}
            >
              Unlock
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 size={14} />}
              onClick={() => {
                if (window.confirm(`Delete ${count} selected token${count === 1 ? "" : "s"}?`)) {
                  onDelete();
                }
              }}
            >
              Delete selected
            </Button>
          </div>
        </section>
      </div>
    </Modal>
  );
}

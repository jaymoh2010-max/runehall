import { useState } from "react";
import { Box } from "lucide-react";
import {
  BUILTIN_PROPS,
  BUILTIN_PROP_CATEGORIES,
  type BuiltinProp,
  type BuiltinPropCategory,
} from "../../../shared/builtinProps";
import { Modal } from "../ui";

export function PropPalette({
  open,
  onClose,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (prop: BuiltinProp) => void;
}) {
  const [category, setCategory] = useState<"all" | BuiltinPropCategory>("all");
  const props =
    category === "all" ? BUILTIN_PROPS : BUILTIN_PROPS.filter((prop) => prop.category === category);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Prop palette"
      subtitle="Choose a prop, then click the map to place it. Drag placed props in prop mode."
      wide
    >
      <div className="prop-palette">
        <div className="prop-palette-tabs" role="tablist" aria-label="Prop categories">
          {BUILTIN_PROP_CATEGORIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={category === entry.id}
              className={category === entry.id ? "is-active" : ""}
              onClick={() => setCategory(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="prop-palette-grid">
          {props.map((prop) => (
            <button
              key={prop.id}
              type="button"
              className="prop-palette-card"
              aria-label={`Place ${prop.name}`}
              onClick={() => onChoose(prop)}
            >
              <img src={prop.imageUrl} alt="" />
              <span>
                <strong>{prop.name}</strong>
                <em>
                  {prop.squaresW} × {prop.squaresH} squares
                </em>
              </span>
            </button>
          ))}
        </div>
        <p className="tiny muted">
          <Box size={12} /> The built-in palette ships with Runehall. Uploaded prop art can be added
          later without changing placed props.
        </p>
      </div>
    </Modal>
  );
}

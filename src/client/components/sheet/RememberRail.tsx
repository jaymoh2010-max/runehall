import { useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import type { RememberItem } from "../../../shared/remember";
import { AutomationTag } from "../ui";

const COLLAPSED_LIMIT = 5;

export function RememberRail({
  items,
  limit = COLLAPSED_LIMIT,
}: {
  items: RememberItem[];
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const visible = expanded ? items : items.slice(0, limit);
  return (
    <section className="pb-remember" aria-labelledby="remember-rail-title">
      <div className="pb-build-heading">
        <span id="remember-rail-title">
          <Sparkles size={12} /> Remember
        </span>
        <span className="pb-remember-count">{items.length}</span>
      </div>
      <p className="pb-remember-intro">
        These effects are not fully applied to the sheet. Keep them visible during play.
      </p>
      <div className="pb-remember-list">
        {visible.map((item) => (
          <article className="pb-remember-item" key={item.id}>
            <div className="pb-remember-head">
              <strong>{item.name}</strong>
              {item.level ? (
                <AutomationTag level={item.level} />
              ) : (
                <span className="pb-remember-source">{item.source}</span>
              )}
            </div>
            <p>{item.detail}</p>
            {item.href ? (
              <Link to={item.href} className="pb-remember-link">
                Open entry
              </Link>
            ) : null}
          </article>
        ))}
      </div>
      {items.length > limit ? (
        <button
          type="button"
          className="pb-plan-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show fewer reminders" : `Show all ${items.length} reminders`}
        </button>
      ) : null}
    </section>
  );
}

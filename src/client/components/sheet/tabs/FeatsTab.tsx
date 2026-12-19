import type { ClassData, PrerequisiteOverrideSummary } from "../../../../shared/types";
import { Link } from "react-router-dom";
import { BookOpen, Sparkles, Swords, TreePine } from "lucide-react";
import type {
  CharacterContext,
  CharacterDraft,
  CharacterRecord,
  DerivedCharacter,
} from "../../../../shared/types";
import { titleCase } from "../../../../shared/rules";
import { LegalityLedger } from "../LegalityLedger";
import { ActionCost, Badge } from "../../ui";
import type { Dispatch, SetStateAction } from "react";

/* The Feats tab of the character sheet, split out of CharacterSheetView.tsx. */

export interface FeatsTabProps {
  character: CharacterRecord;
  classData: ClassData | null;
  context: CharacterContext;
  derived: DerivedCharacter;
  draft: CharacterDraft;
  levelPlan: {
    level: number;
    items: { key: string; label: string; detail: string; href?: string | undefined }[];
  }[];
  prerequisiteOverrideByFeat: Map<string, PrerequisiteOverrideSummary>;
  selectedFeatIds: Set<string>;
  setShowFullPlan: Dispatch<SetStateAction<boolean>>;
  showFullPlan: boolean;
}

export function FeatsTab({
  character,
  classData,
  context,
  derived,
  draft,
  levelPlan,
  prerequisiteOverrideByFeat,
  selectedFeatIds,
  setShowFullPlan,
  showFullPlan,
}: FeatsTabProps) {
  return (
    <div className="pb-stack">
      <div className="pb-build-overview">
        <section className="pb-build-panel" aria-label="Build">
          <div className="pb-build-cards">
            <Link className="pb-build-card" to={`/library/ancestry/${draft.ancestryId}`}>
              <TreePine size={18} />
              <span>
                <em>Ancestry</em>
                <strong>{context.ancestry?.name ?? "Unselected"}</strong>
              </span>
            </Link>
            <Link
              className="pb-build-card"
              to={draft.backgroundId ? `/library/background/${draft.backgroundId}` : "/library"}
            >
              <BookOpen size={18} />
              <span>
                <em>Background</em>
                <strong>{context.background?.name ?? "Unselected"}</strong>
              </span>
            </Link>
            <Link
              className="pb-build-card"
              to={draft.classId ? `/library/class/${draft.classId}` : "/library"}
            >
              <Swords size={18} />
              <span>
                <em>Class</em>
                <strong>{classData?.name ?? "Unselected"}</strong>
              </span>
            </Link>
          </div>
          <div className="pb-build-summary">
            <div>
              <span>Heritage</span>
              <strong>{context.heritage?.name ?? "Not selected"}</strong>
            </div>
            <div>
              <span>Deity</span>
              <strong>{context.deity?.name ?? "None"}</strong>
            </div>
            <div>
              <span>Key ability</span>
              <strong>{draft.keyAbility?.toUpperCase() ?? "—"}</strong>
            </div>
            <div>
              <span>Size</span>
              <strong>{titleCase(derived.size)}</strong>
            </div>
          </div>
          <LegalityLedger
            issues={derived.validation}
            overrides={derived.prerequisiteOverrides ?? []}
          />
        </section>
        <section className="pb-plan-section" aria-label="Character plan">
          <div className="pb-build-heading">
            <span>Character plan</span>
            <Link to={`/characters/${character.id}/edit`}>Open planner</Link>
          </div>
          <div className="pb-plan">
            {levelPlan.map((entry) => (
              <div className="pb-plan-level" key={entry.level}>
                <div className="pb-plan-level-head">
                  <span>Level {entry.level}</span>
                  {entry.level === draft.level ? <em>Current</em> : null}
                </div>
                {entry.items.length ? (
                  entry.items.map((item) => (
                    <div className={`pb-plan-item ${item.href ? "is-link" : ""}`} key={item.key}>
                      <Sparkles size={11} />
                      <div>
                        {item.href ? (
                          <Link to={item.href}>{item.label}</Link>
                        ) : (
                          <span>{item.label}</span>
                        )}
                        <em>{item.detail}</em>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="pb-plan-empty">No choices recorded at this level.</p>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="pb-plan-toggle"
            onClick={() => setShowFullPlan((current) => !current)}
          >
            {showFullPlan ? "Show current level only" : "Show all 20 levels"}
          </button>
        </section>
      </div>
      <h3 className="pb-section-title">Feats</h3>
      {derived.selectedFeats.length ? (
        derived.selectedFeats.map((feat) => {
          const override = prerequisiteOverrideByFeat.get(feat.id);
          return (
            <div key={feat.id}>
              <div className="pb-feat-row">
                <Link to={`/library/feat/${feat.id}`}>
                  <strong>{feat.name}</strong>
                  <span>
                    Level {feat.level} · {feat.traits.slice(0, 3).join(", ") || "Feat"}
                  </span>
                </Link>
                {feat.actions || (feat.actionType && feat.actionType !== "passive") ? (
                  <ActionCost actions={feat.actions} actionType={feat.actionType} />
                ) : null}
                {selectedFeatIds.has(feat.id) ? <Badge tone="gold">Selected</Badge> : null}
                {override ? <Badge tone="gold">GM override</Badge> : null}
              </div>
              {override ? (
                <p className="pb-hint">
                  GM prerequisite override
                  {override.active ? "" : " (not currently needed)"}
                  {override.note ? `: ${override.note}` : "."}
                  {override.waived.length ? ` Waived: ${override.waived.join("; ")}.` : ""}
                </p>
              ) : null}
            </div>
          );
        })
      ) : (
        <p className="pb-empty">No feats selected.</p>
      )}
      {derived.grantedFeats.length ? (
        <div className="pb-subsection">
          <h3>Granted</h3>
          {derived.grantedFeats.map((feat) => (
            <div className="pb-feat-row" key={`granted-${feat.name}`}>
              {feat.id ? (
                <Link to={`/library/feat/${feat.id}`}>
                  <strong>{feat.name}</strong>
                  <span>Granted by {feat.source ?? "class"}</span>
                </Link>
              ) : (
                <div>
                  <strong>{feat.name}</strong>
                  <span>Granted by {feat.source ?? "class"}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

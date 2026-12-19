import type { ClassData, PublicUser } from "../../../../shared/types";
import { Link } from "react-router-dom";
import { FolderInput } from "lucide-react";
import type {
  CharacterContext,
  CharacterDraft,
  CharacterRecord,
  DerivedCharacter,
  DiceRollMeta,
} from "../../../../shared/types";
import { CharacterExportButtons } from "../../CharacterExportButtons";
import { CompanionWorkspace } from "../CompanionWorkspace";
import { Button } from "../../ui";
import type { Dispatch, SetStateAction } from "react";

/* The Details tab of the character sheet, split out of CharacterSheetView.tsx. */

export interface DetailsTabProps {
  canEdit: boolean;
  character: CharacterRecord;
  classData: ClassData | null;
  context: CharacterContext;
  currentUser: PublicUser | null;
  derived: DerivedCharacter;
  detailsForm: {
    name: string;
    age: string;
    gender: string;
    pronouns: string;
    height: string;
    weight: string;
    appearance: string;
    personality: string;
    beliefs: string;
    notes: string;
  };
  detailsSaving: boolean;
  draft: CharacterDraft;
  persist: (
    next: CharacterDraft | ((current: CharacterDraft) => CharacterDraft),
    options?: { silent?: boolean }
  ) => Promise<boolean>;
  postRoll: (
    formula: string,
    label: string,
    dc?: number | null,
    gmOnly?: boolean,
    upgradeSuccess?: boolean,
    meta?: DiceRollMeta | undefined
  ) => void;
  saveDetails: () => Promise<void>;
  saving: boolean;
  setMoveOpen: Dispatch<SetStateAction<boolean>>;
  updateDetails: (
    key:
      | "age"
      | "appearance"
      | "beliefs"
      | "gender"
      | "height"
      | "name"
      | "notes"
      | "personality"
      | "pronouns"
      | "weight",
    value: string
  ) => void;
}

export function DetailsTab({
  canEdit,
  character,
  classData,
  context,
  currentUser,
  derived,
  detailsForm,
  detailsSaving,
  draft,
  persist,
  postRoll,
  saveDetails,
  saving,
  setMoveOpen,
  updateDetails,
}: DetailsTabProps) {
  return (
    <div className="pb-stack">
      <div className="pb-detail-grid">
        <div>
          <span>Ancestry</span>
          <Link to={draft.ancestryId ? `/library/ancestry/${draft.ancestryId}` : "/library"}>
            {context.ancestry?.name ?? "—"}
          </Link>
        </div>
        <div>
          <span>Heritage</span>
          <strong>{context.heritage?.name ?? "—"}</strong>
        </div>
        <div>
          <span>Background</span>
          <Link to={draft.backgroundId ? `/library/background/${draft.backgroundId}` : "/library"}>
            {context.background?.name ?? "—"}
          </Link>
        </div>
        <div>
          <span>Class</span>
          <Link to={draft.classId ? `/library/class/${draft.classId}` : "/library"}>
            {classData?.name ?? "—"}
          </Link>
        </div>
        <div>
          <span>Deity</span>
          <strong>{context.deity?.name ?? "—"}</strong>
        </div>
        <div>
          <span>Key ability</span>
          <strong>{draft.keyAbility?.toUpperCase() ?? "—"}</strong>
        </div>
      </div>
      <div>
        <h3>Languages</h3>
        <p>{derived.languages.join(", ") || "—"}</p>
      </div>
      <div>
        <h3>Senses</h3>
        <p>{derived.senses.join(", ") || "Normal"}</p>
      </div>
      <CompanionWorkspace
        companions={draft.companions}
        monsters={context.monsters ?? {}}
        canEdit={canEdit}
        campaignId={character.campaignId}
        onSave={async (companions) => persist((current) => ({ ...current, companions }))}
        onRoll={(formula, label, kind) =>
          postRoll(
            formula,
            label,
            null,
            undefined,
            false,
            kind === "check"
              ? { rollKind: "check" }
              : kind === "attack"
                ? { rollKind: "attack" }
                : { rollKind: "damage" }
          )
        }
      />
      {derived.notes.length ? (
        <div>
          <h3>Manual tracking</h3>
          <ul className="pb-note-list">
            {derived.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="pb-detail-edit">
        <div className="pb-status-head">
          <h3>Edit details</h3>
          <span>Saved to the character sheet</span>
        </div>
        <fieldset className="pb-detail-fields" disabled={!canEdit}>
          <div className="pb-edit-grid">
            <label className="pb-edit-field">
              <span>Name</span>
              <input
                value={detailsForm.name}
                onChange={(event) => updateDetails("name", event.target.value)}
              />
            </label>
            <label className="pb-edit-field">
              <span>Age</span>
              <input
                value={detailsForm.age}
                onChange={(event) => updateDetails("age", event.target.value)}
              />
            </label>
            <label className="pb-edit-field">
              <span>Gender</span>
              <input
                value={detailsForm.gender}
                onChange={(event) => updateDetails("gender", event.target.value)}
              />
            </label>
            <label className="pb-edit-field">
              <span>Pronouns</span>
              <input
                value={detailsForm.pronouns}
                onChange={(event) => updateDetails("pronouns", event.target.value)}
              />
            </label>
            <label className="pb-edit-field">
              <span>Height</span>
              <input
                value={detailsForm.height}
                onChange={(event) => updateDetails("height", event.target.value)}
              />
            </label>
            <label className="pb-edit-field">
              <span>Weight</span>
              <input
                value={detailsForm.weight}
                onChange={(event) => updateDetails("weight", event.target.value)}
              />
            </label>
          </div>
          <label className="pb-edit-field is-full">
            <span>Appearance</span>
            <textarea
              value={detailsForm.appearance}
              onChange={(event) => updateDetails("appearance", event.target.value)}
            />
          </label>
          <label className="pb-edit-field is-full">
            <span>Personality</span>
            <textarea
              value={detailsForm.personality}
              onChange={(event) => updateDetails("personality", event.target.value)}
            />
          </label>
          <label className="pb-edit-field is-full">
            <span>Beliefs</span>
            <textarea
              value={detailsForm.beliefs}
              onChange={(event) => updateDetails("beliefs", event.target.value)}
            />
          </label>
          <label className="pb-edit-field is-full">
            <span>Notes</span>
            <textarea
              className="is-tall"
              value={detailsForm.notes}
              onChange={(event) => updateDetails("notes", event.target.value)}
            />
          </label>
        </fieldset>
        <div className="pb-edit-actions">
          <span className="pb-hint">
            {canEdit ? "Changes save to the shared character record." : "This sheet is read-only."}
          </span>
          <button
            type="button"
            className="pb-small-button is-primary"
            disabled={!canEdit || detailsSaving || saving}
            onClick={() => void saveDetails()}
          >
            {detailsSaving || saving ? "Saving…" : "Save details"}
          </button>
        </div>
      </div>
      <div className="pb-subsection portability-panel">
        <div className="pb-status-head">
          <h3>Export &amp; portability</h3>
          <span>Saved sheet</span>
        </div>
        <CharacterExportButtons characterId={character.id} characterName={draft.name} />
        {currentUser?.id === character.userId ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderInput size={14} />}
              onClick={() => setMoveOpen(true)}
            >
              Move campaign
            </Button>
            <span className="tiny muted">
              Moving unlinks linked tokens on the old campaign maps.
            </span>
          </div>
        ) : null}
        <p className="pb-hint">
          Runehall JSON keeps the full Runehall draft. Pathbuilder JSON can be imported back through
          Runehall or Pathbuilder. Foundry JSON carries PF2e actor numbers and embedded items for
          Foundry VTT.
        </p>
      </div>
    </div>
  );
}

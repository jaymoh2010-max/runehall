import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FolderInput, RotateCcw } from "lucide-react";
import type { CampaignSummary, CharacterRecord } from "../../shared/types";
import { rulesetLabel } from "../../shared/content";
import { api } from "../api";
import { errorMessage, useToasts } from "../stores";
import { Badge, Button, Modal, Spinner } from "./ui";

interface MoveCampaignResult {
  character: CharacterRecord;
  fromCampaignId: string | null;
  toCampaignId: string;
  unlinkedTokens: number;
}

export function MoveCampaignWizard({
  open,
  character,
  onClose,
  onMoved,
  elevated = false,
}: {
  open: boolean;
  character: CharacterRecord;
  onClose: () => void;
  onMoved: (character: CharacterRecord, toCampaignId: string) => void;
  elevated?: boolean;
}) {
  const toast = useToasts((state) => state.push);
  const [step, setStep] = useState<1 | 2>(1);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setTargetId("");
    setError("");
    setLoading(true);
    setLoadError("");
    let cancelled = false;
    api<{ campaigns: CampaignSummary[] }>("/api/campaigns")
      .then((result) => {
        if (!cancelled) setCampaigns(result.campaigns);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, character.id, character.campaignId, reloadKey]);

  const currentCampaign = useMemo(
    () => campaigns.find((campaign) => campaign.id === character.campaignId) ?? null,
    [campaigns, character.campaignId]
  );
  const targets = useMemo(
    () => campaigns.filter((campaign) => campaign.id !== character.campaignId),
    [campaigns, character.campaignId]
  );
  const target = targets.find((campaign) => campaign.id === targetId) ?? null;

  const move = async () => {
    if (!target || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await api<MoveCampaignResult>(
        `/api/characters/${character.id}/move-campaign`,
        {
          method: "POST",
          body: {
            campaignId: target.id,
            expectedRevision: character.revision,
          },
        }
      );
      toast(
        `${result.character.name} moved to ${target.name}.${
          result.unlinkedTokens
            ? ` ${result.unlinkedTokens} linked token${result.unlinkedTokens === 1 ? "" : "s"} unlinked on the old maps.`
            : ""
        }`,
        "success"
      );
      onMoved(result.character, result.toCampaignId);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => {
    if (submitting) return;
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Move campaign"
      subtitle="Move one hero to another campaign you belong to."
      elevated={elevated}
      footer={
        step === 1 ? (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!target || loading || Boolean(loadError)}
              onClick={() => {
                setError("");
                setStep(2);
              }}
            >
              Next: review <ArrowRight size={14} />
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" disabled={submitting} onClick={() => setStep(1)}>
              Back
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              disabled={!target || submitting}
              icon={<FolderInput size={14} />}
              onClick={() => void move()}
            >
              Move character
            </Button>
          </>
        )
      }
    >
      <div className="move-campaign-wizard stack">
        {error ? <div className="auth-error">{error}</div> : null}
        {step === 1 ? (
          <>
            <div className="move-campaign-current">
              <span className="tiny muted">Current campaign</span>
              <strong>
                {character.campaignId
                  ? (currentCampaign?.name ?? "Loading campaign.")
                  : "Unassigned"}
              </strong>
              <span className="tiny muted">
                {character.name}
                {character.summary
                  ? ` - Level ${character.summary.level} ${character.summary.className || "unfinished"}`
                  : ""}
              </span>
            </div>

            {loading ? (
              <Spinner label="Finding your campaigns." />
            ) : loadError ? (
              <div className="stack">
                <div className="auth-error">{loadError}</div>
                <Button
                  size="sm"
                  icon={<RotateCcw size={14} />}
                  onClick={() => setReloadKey((current) => current + 1)}
                >
                  Try again
                </Button>
              </div>
            ) : targets.length === 0 ? (
              <div className="move-campaign-empty">
                <p>
                  You are not a member of another campaign yet. Join or create another campaign
                  first, then return to move this hero.
                </p>
                <Link className="btn btn-secondary btn-sm" to="/campaigns" onClick={close}>
                  Open My Campaigns
                </Link>
              </div>
            ) : (
              <>
                <label className="field">
                  <span className="field-label">Destination campaign</span>
                  <select
                    className="select"
                    aria-label="Destination campaign"
                    value={targetId}
                    onChange={(event) => setTargetId(event.target.value)}
                  >
                    <option value="">Choose a campaign.</option>
                    {targets.map((campaign) => (
                      <option key={campaign.id} value={campaign.id}>
                        {campaign.name}
                      </option>
                    ))}
                  </select>
                </label>
                {target ? (
                  <div className="move-campaign-target">
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Badge tone={target.role === "gm" ? "gold" : "blue"}>
                        {target.role === "gm" ? "Game Master" : "Player"}
                      </Badge>
                      <Badge tone="violet">{rulesetLabel(target.ruleset)}</Badge>
                      <span className="tiny muted">
                        {target.characterCount}{" "}
                        {target.characterCount === 1 ? "character" : "characters"} -{" "}
                        {target.memberCount} {target.memberCount === 1 ? "member" : "members"}
                      </span>
                    </div>
                    <p className="tiny muted">
                      Runehall checks this hero against the destination ruleset before moving.
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : target ? (
          <>
            <div className="move-campaign-route" aria-label="Move summary">
              <div>
                <span className="tiny muted">From</span>
                <strong>
                  {character.campaignId
                    ? (currentCampaign?.name ?? "Current campaign")
                    : "Unassigned"}
                </strong>
              </div>
              <ArrowRight size={18} />
              <div>
                <span className="tiny muted">To</span>
                <strong>{target.name}</strong>
              </div>
            </div>
            <div className="move-campaign-review">
              <div className="row wrap" style={{ gap: 6 }}>
                <Badge tone={target.role === "gm" ? "gold" : "blue"}>
                  {target.role === "gm" ? "Game Master" : "Player"}
                </Badge>
                <Badge tone="violet">{rulesetLabel(target.ruleset)}</Badge>
              </div>
              <p>
                <strong>Moves with the hero:</strong> sheet, build choices, inventory, coins,
                companions, and play state.
              </p>
              {character.campaignId ? (
                <p>
                  <strong>Old maps:</strong> tokens linked to this character or its companions in
                  the old campaign are unlinked and stay on those maps as unowned tokens. The old
                  campaign&apos;s chat, journal, and scenes stay where they are.
                </p>
              ) : (
                <p>
                  This unassigned hero will join the campaign party. Its sheet, gear, coins,
                  companions, and play state move with it.
                </p>
              )}
              <p className="tiny muted">
                If the hero changed in another tab, the move stops instead of overwriting the newer
                sheet.
              </p>
            </div>
          </>
        ) : (
          <div className="auth-error">Choose a destination campaign first.</div>
        )}
      </div>
    </Modal>
  );
}

import type { CharacterDraft, CharacterContext } from "../shared/types";
import { normalizeCampaignSourcePacks } from "../shared/content";
import { getCampaign } from "./access";
import { contextForDraft } from "./compendium";
import type { CharacterRow } from "./db";
import { parseJson } from "./util";

/**
 * Campaign variants such as Free Archetype and Automatic Bonus Progression
 * change derived statistics. Every server-side recomputation must use the
 * character's campaign context, not the bare `contextForDraft` defaults.
 */
export function contextForCampaign(
  campaignId: string | null | undefined,
  draft: CharacterDraft
): CharacterContext {
  const campaign = campaignId ? getCampaign(campaignId) : null;
  return {
    ...contextForDraft(
      draft,
      Boolean(campaign?.free_archetype),
      Boolean(campaign?.automatic_bonus_progression)
    ),
    sourcePacks: normalizeCampaignSourcePacks(parseJson(campaign?.source_packs, [])),
  };
}

export function contextForCharacter(row: CharacterRow, draft: CharacterDraft): CharacterContext {
  return contextForCampaign(row.campaign_id, draft);
}

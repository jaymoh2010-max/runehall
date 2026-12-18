import { db } from "./db";
import { parseJson } from "./util";

/**
 * An encounter is active once initiative has been started (including the
 * combat setup phase). Ending combat clears the initiative list back to `[]`.
 */
export function campaignHasActiveEncounter(campaignId: string): boolean {
  const row = db
    .prepare("SELECT initiative FROM campaign_state WHERE campaign_id = ?")
    .get(campaignId) as { initiative: string } | undefined;
  if (!row) return false;
  const entries = parseJson<unknown[]>(row.initiative, []);
  return Array.isArray(entries) && entries.length > 0;
}

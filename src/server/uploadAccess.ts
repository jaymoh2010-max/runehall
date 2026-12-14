export interface UploadAccessDatabase {
  prepare(query: string): {
    get(...params: unknown[]): unknown;
  };
}

/** Extract the safe filename from a same-origin upload URL. */
export function uploadFilename(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith("/uploads/")) return null;
  const filename = url.slice("/uploads/".length);
  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
    return null;
  }
  return filename;
}

/**
 * A character/token may reference a campaign upload only when the file was
 * uploaded by this user or already belongs to this campaign. Arbitrary
 * references must not become a membership grant for another campaign's files.
 */
export function canUseUploadReference(
  database: UploadAccessDatabase,
  userId: string,
  campaignId: string | null,
  url: unknown
): boolean {
  const filename = uploadFilename(url);
  if (!filename) return true;
  const asset = database
    .prepare("SELECT campaign_id, uploaded_by FROM uploaded_assets WHERE filename = ?")
    .get(filename) as { campaign_id: string | null; uploaded_by: string | null } | undefined;
  if (!asset) return true;
  if (asset.uploaded_by === userId) return true;
  return Boolean(campaignId && asset.campaign_id === campaignId);
}

/**
 * Uploaded files are normally scoped to the campaign that uploaded them.
 * Imported characters and tokens can keep a portrait/token URL from another
 * campaign, so allow the file when it is referenced by content in a campaign
 * the viewer belongs to (or is reviewing as a pending join request).
 */
export function uploadReferencedInUserCampaigns(
  database: UploadAccessDatabase,
  userId: string,
  filename: string
): boolean {
  const url = `/uploads/${filename}`;
  const ownPortrait = database
    .prepare(
      `SELECT 1 AS ok
       FROM characters c
       WHERE c.user_id = ?
         AND c.campaign_id IS NULL
         AND (
           (CASE WHEN json_valid(c.data) THEN json_extract(c.data, '$.portraitUrl') END) = ?
           OR (CASE WHEN json_valid(c.summary) THEN json_extract(c.summary, '$.portraitUrl') END) = ?
         )
       LIMIT 1`
    )
    .get(userId, url, url);
  if (ownPortrait) return true;

  const character = database
    .prepare(
      `SELECT 1 AS ok
       FROM characters c
       JOIN campaign_members m ON m.campaign_id = c.campaign_id
       WHERE m.user_id = ?
         AND c.campaign_id IS NOT NULL
         AND (
           (CASE WHEN json_valid(c.data) THEN json_extract(c.data, '$.portraitUrl') END) = ?
           OR (CASE WHEN json_valid(c.summary) THEN json_extract(c.summary, '$.portraitUrl') END) = ?
         )
       LIMIT 1`
    )
    .get(userId, url, url);
  if (character) return true;

  const token = database
    .prepare(
      `SELECT 1 AS ok
       FROM tokens t
       JOIN scenes s ON s.id = t.scene_id
       JOIN campaign_members m ON m.campaign_id = s.campaign_id
       WHERE m.user_id = ? AND t.image_url = ?
       LIMIT 1`
    )
    .get(userId, url);
  if (token) return true;

  const pending = database
    .prepare(
      `SELECT 1 AS ok
       FROM campaign_join_requests r
       JOIN campaigns c ON c.id = r.campaign_id
       JOIN characters ch ON ch.id = r.character_id
       WHERE r.status = 'pending'
         AND c.gm_id = ?
         AND (CASE WHEN json_valid(ch.data) THEN json_extract(ch.data, '$.portraitUrl') END) = ?
       LIMIT 1`
    )
    .get(userId, url);
  return Boolean(pending);
}

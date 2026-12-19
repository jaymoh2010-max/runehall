import { assignCampaignMemberColor, getMembership, getUserByUsername } from "./access";
import fs from "node:fs";
import path from "node:path";
import { contextForCampaign } from "./campaignContext";
import { db, transaction } from "./db";
import { clearTurnUndo } from "./turnUndo";
import { characterSummary, normalizeCharacterDraft } from "../shared/rules";
import {
  normalizeCampaignRuleset,
  normalizeCampaignSourcePacks,
  rulesetContentMode,
  rulesetIncludesLegacy,
} from "../shared/content";
import { normalizeSessionZeroChecklist } from "../shared/sessionZero";
import {
  normalizeHazardComplexity,
  normalizeNpcAttitude,
  normalizeNpcKind,
  normalizeReputation,
} from "../shared/people";
import { normalizeChapterLevel, normalizeChapterStatus } from "../shared/chapters";
import { normalizeTokenTurnEffects } from "../shared/tokenTurnEffects";
import { normalizeThrallTokenData } from "../shared/thralls";
import { legacySceneMapLayers, normalizeMapLayers, SIMPLE_MAP_LAYERS } from "../shared/mapLayers";
import {
  normalizeAmbientLight,
  normalizeLightColor,
  normalizePartyVisionScope,
  normalizeTokenVisionMode,
} from "../shared/lighting";
import {
  normalizeJournalAttachments,
  normalizeJournalKind,
  normalizeQuestStatus,
} from "../shared/journal";
import {
  DEFAULT_SESSION_MINUTES,
  isRsvpStatus,
  normalizeScheduleInput,
} from "../shared/sessionSchedule";
import { normalizeTokenConditions } from "../shared/tokens";
import { MAX_SCENE_FOG_CELLS } from "../shared/fog";
import { normalizeAoeTemplates } from "../shared/templates";
import { normalizeWalls } from "../shared/walls";
import { normalizeSceneLights } from "../shared/sceneLights";
import { normalizeSceneProps } from "../shared/props";
import { normalizeSceneDrawings } from "../shared/drawings";
import {
  clamp,
  inviteCode,
  newId,
  now,
  safeInt,
  safeString,
  sanitizeUserText,
  uploadsDir,
} from "./util";
import { checkUploadQuota } from "./uploadQuota";
import { collectUploadUrls } from "../shared/campaignArchive";
import {
  MAX_EMBEDDED_ASSET_BYTES,
  MAX_EMBEDDED_TOTAL_BYTES,
  embeddedAssetCandidate,
  preflightCampaignImport,
  record,
  records,
  type CampaignImportRecord,
} from "./campaignImportLimits";

type RecordValue = CampaignImportRecord;

/** Resolve a bundled library track served directly from the source media tree. */
function bundledAudioFile(filename: string): string | null {
  const filePath = path.join(path.resolve("media", "audio-library"), filename);
  try {
    const stat = fs.statSync(filePath);
    if (stat.isFile() && stat.size > 0) return filePath;
  } catch {
    // The track is missing from this install.
  }
  return null;
}

export interface CampaignImportStats {
  characters: number;
  reassignedCharacters: number;
  members: number;
  scenes: number;
  tokens: number;
  messages: number;
  journal: number;
  encounters: number;
  npcs: number;
  knowledge: number;
  chapters: number;
  sessions: number;
  audioTracks: number;
  embeddedAssets: number;
}

export interface CampaignImportResult {
  campaignId: string;
  stats: CampaignImportStats;
}

function uniqueAssetFilename(
  uploadsPath: string,
  filename: string,
  isTaken: (candidate: string) => boolean
): string {
  const extension = path.extname(filename);
  const base = path.basename(filename, extension);
  for (let index = 2; index < 10_000; index += 1) {
    const candidate = `${base}-${index}${extension}`;
    if (!isTaken(candidate) && !fs.existsSync(path.join(uploadsPath, candidate))) return candidate;
  }
  throw new Error("Could not find a free filename for an embedded asset.");
}

/** Rewrite embedded-asset URLs after collision-safe renaming. */
function remapUploadUrls(value: unknown, remap: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return remap.get(value) ?? value;
  if (Array.isArray(value)) return value.map((entry) => remapUploadUrls(entry, remap));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as RecordValue).map(([key, entry]) => [
        key,
        remapUploadUrls(entry, remap),
      ])
    );
  }
  return value;
}

interface MessageReferenceMaps {
  messages: ReadonlyMap<string, string>;
  characters: ReadonlyMap<string, string>;
  tokens: ReadonlyMap<string, string>;
}

/**
 * Chat roll metadata can point at a request message, a character, or a token.
 * Rewrite those ids to the imported copies; a missing character/token link is
 * cleared rather than left pointing at a row that does not exist here.
 */
function remapMessageReferences(value: unknown, maps: MessageReferenceMaps): unknown {
  if (Array.isArray(value)) return value.map((entry) => remapMessageReferences(entry, maps));
  if (!value || typeof value !== "object") return value;
  const next: RecordValue = {};
  for (const [key, entry] of Object.entries(value as RecordValue)) {
    if (typeof entry === "string" && key === "requestId") {
      next[key] = maps.messages.get(entry) ?? entry;
    } else if (typeof entry === "string" && key === "characterId") {
      next[key] = maps.characters.get(entry) ?? null;
    } else if (typeof entry === "string" && key === "tokenId") {
      next[key] = maps.tokens.get(entry) ?? null;
    } else {
      next[key] = remapMessageReferences(entry, maps);
    }
  }
  return next;
}

function text(value: unknown, fallback = "", max = 500): string {
  return safeString(value, fallback, max);
}

function longText(value: unknown, fallback = "", max = 20_000): string {
  return value === undefined ? fallback : sanitizeUserText(value, max);
}

function numberValue(value: unknown, fallback = 0, min = -1_000_000, max = 1_000_000): number {
  return safeInt(value, fallback, min, max);
}

function timestamp(value: unknown, fallback = now()): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
}

function uniqueInviteCode(): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = inviteCode();
    if (!db.prepare("SELECT id FROM campaigns WHERE invite_code = ?").get(code)) return code;
  }
  return inviteCode();
}

export interface CampaignImportOptions {
  /** Explicitly map matching local usernames to campaign members. */
  linkMembers?: boolean;
}

export function importCampaign(
  userId: string,
  raw: unknown,
  options: CampaignImportOptions = {}
): CampaignImportResult {
  // Validate structure, row limits, and embedded-asset sizes before opening a
  // write transaction or writing files.
  preflightCampaignImport(raw);
  const linkMembers = options.linkMembers === true;
  let payload = record(raw);
  const campaignData = record(payload.campaign);
  const name = text(campaignData.name, "Imported campaign", 80);
  if (!name) throw new Error("The export does not contain a campaign name.");
  const description = longText(campaignData.description, "", 2000);
  const ruleset = normalizeCampaignRuleset(campaignData.ruleset);
  const sourcePacks = normalizeCampaignSourcePacks(campaignData.sourcePacks);
  const freeArchetype = campaignData.freeArchetype === true;
  const automaticBonusProgression = campaignData.automaticBonusProgression === true;
  const mapLayersEnabled = campaignData.mapLayersEnabled !== false;
  const mapLayers = normalizeMapLayers(campaignData.mapLayers, SIMPLE_MAP_LAYERS);

  const stats: CampaignImportStats = {
    characters: 0,
    reassignedCharacters: 0,
    members: 0,
    scenes: 0,
    tokens: 0,
    messages: 0,
    journal: 0,
    encounters: 0,
    npcs: 0,
    knowledge: 0,
    chapters: 0,
    sessions: 0,
    audioTracks: 0,
    embeddedAssets: 0,
  };

  const writtenAssets: string[] = [];
  try {
    return transaction(() => {
      const campaignId = newId("camp");
      const ts = now();
      db.prepare(
        "INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, source_packs, created_at, updated_at, last_played_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(
        campaignId,
        name,
        description,
        userId,
        uniqueInviteCode(),
        ruleset,
        JSON.stringify(sourcePacks),
        ts,
        ts,
        ts
      );
      db.prepare(
        "UPDATE campaigns SET free_archetype = ?, automatic_bonus_progression = ?, map_layers_enabled = ?, map_layers = ? WHERE id = ?"
      ).run(
        freeArchetype ? 1 : 0,
        automaticBonusProgression ? 1 : 0,
        mapLayersEnabled ? 1 : 0,
        JSON.stringify(mapLayers),
        campaignId
      );
      db.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, 'gm', ?, ?)"
      ).run(campaignId, userId, ts, assignCampaignMemberColor(campaignId));

      const embeddedAssets = record(payload.embeddedAssets);
      let embeddedBytes = 0;
      const assetUrlRemap = new Map<string, string>();
      for (const [assetUrl, encoded] of Object.entries(embeddedAssets)) {
        const candidate = embeddedAssetCandidate(assetUrl);
        if (!candidate || typeof encoded !== "string") continue;
        const { filename, mimeType } = candidate;
        const data = Buffer.from(encoded, "base64");
        if (!data.length) continue;
        if (data.length > MAX_EMBEDDED_ASSET_BYTES) {
          throw new Error("An embedded asset in this archive is larger than 25 MB.");
        }
        embeddedBytes += data.length;
        if (embeddedBytes > MAX_EMBEDDED_TOTAL_BYTES) {
          throw new Error("Embedded campaign assets exceed the 50 MB import limit.");
        }
        // Never overwrite a file that may belong to another campaign. A
        // collision gets a suffix and every URL in the archive is remapped.
        const filenameTaken = (candidate: string) =>
          Boolean(db.prepare("SELECT id FROM uploaded_assets WHERE filename = ?").get(candidate)) ||
          fs.existsSync(path.join(uploadsDir(), candidate));
        let storedFilename = filename;
        if (filenameTaken(filename)) {
          storedFilename = uniqueAssetFilename(uploadsDir(), filename, filenameTaken);
          assetUrlRemap.set(assetUrl, `/uploads/${storedFilename}`);
        }
        const quota = checkUploadQuota(campaignId, userId, data.length);
        if (!quota.ok) throw new Error(quota.error);
        fs.writeFileSync(path.join(uploadsDir(), storedFilename), data);
        writtenAssets.push(storedFilename);
        db.prepare(
          `INSERT INTO uploaded_assets
           (id, filename, original_name, mime_type, size, campaign_id, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("asset"),
          storedFilename,
          storedFilename,
          mimeType,
          data.length,
          campaignId,
          userId,
          ts
        );
        stats.embeddedAssets += 1;
      }
      if (assetUrlRemap.size) {
        payload = remapUploadUrls(payload, assetUrlRemap) as RecordValue;
      }

      // Portable archives usually do not embed uploads. If the importer can
      // already read an asset (same uploader or source-campaign member), copy
      // it into the new campaign so maps, handouts, and audio keep working.
      const portableAssetRemap = new Map<string, string>();
      for (const url of collectUploadUrls(payload)) {
        if (assetUrlRemap.has(url)) continue;
        const candidate = embeddedAssetCandidate(url);
        if (!candidate) continue;
        const asset = db
          .prepare(
            "SELECT filename, original_name, campaign_id, uploaded_by FROM uploaded_assets WHERE filename = ?"
          )
          .get(candidate.filename) as
          | {
              filename: string;
              original_name: string;
              campaign_id: string | null;
              uploaded_by: string | null;
            }
          | undefined;
        if (!asset) continue;
        if (asset.campaign_id === campaignId) continue;
        const accessible =
          asset.uploaded_by === userId ||
          Boolean(asset.campaign_id && getMembership(asset.campaign_id, userId));
        if (!accessible) continue;
        const source = path.join(uploadsDir(), asset.filename);
        let size = 0;
        try {
          size = fs.statSync(source).size;
        } catch {
          continue;
        }
        if (!size) continue;
        const quota = checkUploadQuota(campaignId, userId, size);
        if (!quota.ok) continue;
        let storedFilename = asset.filename;
        if (
          Boolean(
            db.prepare("SELECT id FROM uploaded_assets WHERE filename = ?").get(storedFilename)
          ) ||
          fs.existsSync(path.join(uploadsDir(), storedFilename))
        ) {
          const taken = (name: string) =>
            Boolean(db.prepare("SELECT id FROM uploaded_assets WHERE filename = ?").get(name)) ||
            fs.existsSync(path.join(uploadsDir(), name));
          storedFilename = uniqueAssetFilename(uploadsDir(), storedFilename, taken);
        }
        try {
          fs.copyFileSync(source, path.join(uploadsDir(), storedFilename));
          // Track the file before the insert so a failed row write does not
          // leave an untracked copy behind when the import continues.
          writtenAssets.push(storedFilename);
          db.prepare(
            `INSERT INTO uploaded_assets
             (id, filename, original_name, mime_type, size, campaign_id, uploaded_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            newId("asset"),
            storedFilename,
            asset.original_name || asset.filename,
            candidate.mimeType,
            size,
            campaignId,
            userId,
            ts
          );
          portableAssetRemap.set(url, `/uploads/${storedFilename}`);
        } catch {
          // Leave the original URL if the file cannot be copied; the campaign
          // still imports and the missing asset is visible to the GM.
          const trackedIndex = writtenAssets.lastIndexOf(storedFilename);
          if (trackedIndex >= 0) writtenAssets.splice(trackedIndex, 1);
          try {
            fs.rmSync(path.join(uploadsDir(), storedFilename), { force: true });
          } catch {
            // Best-effort; cleanup-assets can remove a stuck orphan file.
          }
        }
      }
      if (portableAssetRemap.size) {
        payload = remapUploadUrls(payload, portableAssetRemap) as RecordValue;
      }

      const memberUserByExportId = new Map<string, string>();
      const memberIds = new Set<string>([userId]);
      const mapExportUser = (value: unknown): string | null => {
        const exportId = text(value, "", 120);
        if (!exportId) return null;
        return memberUserByExportId.get(exportId) ?? (memberIds.has(exportId) ? exportId : null);
      };
      for (const member of records(payload.members, 500, "members")) {
        const exportId = text(member.id, "", 120);
        // The importer becomes the new GM; map the exported GM's IDs so their
        // tokens, initiative entries, and attendance records stay owned.
        if (member.role === "gm") {
          if (exportId) memberUserByExportId.set(exportId, userId);
          continue;
        }
        if (member.role !== "player") continue;
        if (!linkMembers) continue;
        const username = text(member.username, "", 80);
        const local = username ? getUserByUsername(username) : null;
        if (!local) continue;
        if (!memberIds.has(local.id)) {
          db.prepare(
            "INSERT OR IGNORE INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, 'player', ?, ?)"
          ).run(campaignId, local.id, ts, assignCampaignMemberColor(campaignId));
          memberIds.add(local.id);
          stats.members += 1;
        }
        if (exportId) memberUserByExportId.set(exportId, local.id);
      }

      // Soundtrack files are not embedded in the JSON export. Restore metadata
      // only when the referenced upload or bundled library file exists here.
      for (const track of records(payload.audioTracks, 2_000, "audioTracks")) {
        const rawUrl = text(track.url, "", 500);
        const mimeType = text(track.mimeType, "audio/mpeg", 80);
        if (!["audio/mpeg", "audio/ogg", "audio/wav", "audio/webm"].includes(mimeType)) continue;
        let size = 0;
        const uploadMatch = /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(rawUrl);
        if (uploadMatch) {
          const filename = uploadMatch[1];
          if (filename === "." || filename === "..") continue;
          const asset = db
            .prepare("SELECT campaign_id, uploaded_by FROM uploaded_assets WHERE filename = ?")
            .get(filename) as
            { campaign_id: string | null; uploaded_by: string | null } | undefined;
          const ownsAsset =
            asset &&
            (asset.campaign_id === campaignId ||
              (asset.campaign_id === null && asset.uploaded_by === userId) ||
              (asset.campaign_id !== null && Boolean(getMembership(asset.campaign_id, userId))));
          if (!ownsAsset) continue;
          try {
            const stat = fs.statSync(path.join(uploadsDir(), filename));
            if (!stat.isFile() || stat.size === 0) continue;
            size = stat.size;
          } catch {
            continue;
          }
        } else {
          const libraryMatch = /^\/audio-library\/([A-Za-z0-9._-]+)$/.exec(rawUrl);
          if (!libraryMatch) continue;
          const filePath = bundledAudioFile(libraryMatch[1]);
          if (!filePath) continue;
          try {
            size = fs.statSync(filePath).size;
          } catch {
            continue;
          }
          if (size === 0) continue;
        }
        try {
          db.prepare(
            `INSERT INTO campaign_audio_tracks
            (id, campaign_id, name, url, mime_type, size, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            newId("audio"),
            campaignId,
            text(track.name, "Imported track", 140),
            rawUrl,
            mimeType,
            size,
            numberValue(track.sortOrder, stats.audioTracks, 0, 1_000_000),
            timestamp(track.createdAt, ts)
          );
          stats.audioTracks += 1;
        } catch {
          // Skip a track whose file is missing or unreadable.
        }
      }

      const characterMap = new Map<string, string>();
      const companionMap = new Map<string, { id: string; ownerId: string } | null>();
      for (const character of records(payload.characters, 2_000, "characters")) {
        const oldId = text(character.id, "", 120);
        if (!oldId) continue;
        try {
          const draft = normalizeCharacterDraft(
            character.data,
            text(character.name, "Imported character", 120)
          );
          draft.contentMode = rulesetContentMode(ruleset);
          draft.includeLegacy = rulesetIncludesLegacy(ruleset);
          const summary = characterSummary(draft, contextForCampaign(campaignId, draft));
          const exportOwner = text(character.userId, "", 120);
          const mappedOwner = memberUserByExportId.get(exportOwner);
          const ownerId = mappedOwner ?? userId;
          const companionIds = draft.companions.map((companion) => {
            const oldCompanionId = companion.id;
            companion.id = newId("comp");
            return { oldCompanionId, id: companion.id };
          });
          if (!mappedOwner) stats.reassignedCharacters += 1;
          const characterId = newId("char");
          db.prepare(
            "INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          ).run(
            characterId,
            ownerId,
            campaignId,
            draft.name,
            JSON.stringify(draft),
            JSON.stringify(summary),
            ts,
            ts
          );
          characterMap.set(oldId, characterId);
          for (const { oldCompanionId, id } of companionIds) {
            // Old character copies could share a companion ID; detach ambiguous links.
            companionMap.set(
              oldCompanionId,
              companionMap.has(oldCompanionId) ? null : { id, ownerId }
            );
          }
          stats.characters += 1;
        } catch {
          // Skip a malformed character rather than aborting the whole import.
        }
      }

      const sceneMap = new Map<string, string>();
      const pendingSceneTemplates: {
        sceneId: string;
        templates: ReturnType<typeof normalizeAoeTemplates>;
      }[] = [];
      const legacyLayerScenes = new Set<string>();
      for (const scene of records(payload.scenes, 5_000, "scenes")) {
        const oldId = text(scene.id, "", 120);
        if (!oldId) continue;
        const sceneId = newId("scene");
        const sceneWidth = clamp(numberValue(scene.width, 1600, 100, 10_000), 100, 10_000);
        const sceneHeight = clamp(numberValue(scene.height, 1000, 100, 10_000), 100, 10_000);
        const legacyLayers = scene.mapLayers === undefined;
        if (legacyLayers) legacyLayerScenes.add(sceneId);
        pendingSceneTemplates.push({
          sceneId,
          templates: normalizeAoeTemplates(scene.templates),
        });
        const sceneMapLayers = legacyLayers
          ? JSON.stringify(legacySceneMapLayers(scene))
          : scene.mapLayers === null
            ? null
            : JSON.stringify(normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS));
        const sceneDrawings = normalizeSceneDrawings(scene.drawings, sceneWidth, sceneHeight).map(
          (drawing) => ({
            ...drawing,
            ownerId: mapExportUser(drawing.ownerId) ?? "",
          })
        );
        db.prepare(
          `INSERT INTO scenes
          (id, campaign_id, name, image_url, thumbnail_url, width, height, grid_size, grid_offset_x, grid_offset_y, fog_enabled, fog_revealed, templates, walls, lights, los_enabled, wall_collision, ambient_light, vision_scope, props, drawings, prop_collision, map_layers, visible, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          sceneId,
          campaignId,
          text(scene.name, "Imported scene", 80),
          scene.imageUrl ? text(scene.imageUrl, "", 500) : null,
          scene.thumbnailUrl ? text(scene.thumbnailUrl, "", 500) : null,
          sceneWidth,
          sceneHeight,
          clamp(numberValue(scene.gridSize, 70, 20, 300), 20, 300),
          clamp(Number(scene.gridOffsetX) || 0, -300, 300),
          clamp(Number(scene.gridOffsetY) || 0, -300, 300),
          scene.fogEnabled === false ? 0 : 1,
          JSON.stringify(
            Array.isArray(scene.revealed)
              ? scene.revealed
                  .filter((cell): cell is string => typeof cell === "string")
                  .slice(0, MAX_SCENE_FOG_CELLS)
              : []
          ),
          JSON.stringify([]),
          JSON.stringify(normalizeWalls(scene.walls)),
          JSON.stringify(normalizeSceneLights(scene.lights)),
          scene.losEnabled === true ? 1 : 0,
          scene.wallCollision === true ? 1 : 0,
          normalizeAmbientLight(scene.ambientLight),
          normalizePartyVisionScope(scene.visionScope),
          JSON.stringify(normalizeSceneProps(scene.props)),
          JSON.stringify(sceneDrawings),
          scene.propCollision === true ? 1 : 0,
          sceneMapLayers,
          scene.visible === false ? 0 : 1,
          numberValue(scene.sortOrder, sceneMap.size),
          ts,
          ts
        );
        sceneMap.set(oldId, sceneId);
        stats.scenes += 1;
      }
      if (!sceneMap.size) {
        const sceneId = `scene_${newId("")}`;
        db.prepare(
          `INSERT INTO scenes
          (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y, fog_enabled, fog_revealed, sort_order, created_at, updated_at)
         VALUES (?, ?, 'The First Step', NULL, 1600, 1000, 70, 0, 0, 1, '[]', 0, ?, ?)`
        ).run(sceneId, campaignId, ts, ts);
        sceneMap.set("__default__", sceneId);
        stats.scenes += 1;
      }

      const groupMap = new Map<string, string>();
      const tokenMap = new Map<string, string>();
      const tokenEncounterRefs: { tokenId: string; oldEncounterId: string }[] = [];
      const tokenMountRefs: { tokenId: string; oldMountId: string }[] = [];
      for (const token of records(payload.tokens, 200_000, "tokens")) {
        const oldId = text(token.id, "", 120);
        const oldSceneId = text(token.sceneId, "", 120);
        const sceneId = sceneMap.get(oldSceneId);
        if (!oldId || !sceneId) continue;
        const oldGroup = text(token.groupId, "", 80);
        let groupId: string | null = null;
        if (oldGroup) {
          groupId = groupMap.get(oldGroup) ?? newId("grp");
          groupMap.set(oldGroup, groupId);
        }
        const oldCharacter = text(token.characterId, "", 120);
        const characterId = oldCharacter ? (characterMap.get(oldCharacter) ?? null) : null;
        const oldCompanion = text(token.companionId, "", 120);
        const companion = companionMap.get(oldCompanion);
        const oldEncounter = text(token.encounterId, "", 120);
        const oldOwner = text(token.ownerId, "", 120);
        const ownerId = oldCompanion
          ? (companion?.ownerId ?? null)
          : oldOwner
            ? (memberUserByExportId.get(oldOwner) ?? (memberIds.has(oldOwner) ? oldOwner : null))
            : null;
        const tokenId = newId("tok");
        let thrall = normalizeThrallTokenData(token.thrall);
        if (thrall) {
          const mappedCharacter = characterMap.get(thrall.ownerCharacterId);
          const mappedUser =
            memberUserByExportId.get(thrall.ownerUserId) ??
            (memberIds.has(thrall.ownerUserId) ? thrall.ownerUserId : null);
          thrall = {
            ...thrall,
            ownerCharacterId: mappedCharacter ?? thrall.ownerCharacterId,
            ownerUserId: mappedUser ?? ownerId ?? thrall.ownerUserId,
          };
        }
        db.prepare(
          `INSERT INTO tokens
          (id, scene_id, name, image_url, character_id, companion_id, monster_id, owner_id, x, y, size, vision_radius, light_radius, light_color, vision_mode, color, hp_current, hp_max, ac, initiative_bonus, group_id, group_name, conditions, turn_effects, hidden, locked, sort_order, created_at, updated_at, thrall, gm_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          tokenId,
          sceneId,
          text(token.name, "Token", 80),
          token.imageUrl ? text(token.imageUrl, "", 500) : null,
          characterId,
          companion?.id ?? null,
          token.monsterId ? text(token.monsterId, "", 120) || null : null,
          ownerId,
          numberValue(token.x, 0),
          numberValue(token.y, 0),
          clamp(numberValue(token.size, 1, 1, 6), 1, 6),
          clamp(numberValue(token.visionRadius, 60, 0, 240), 0, 240),
          clamp(numberValue(token.lightRadius, 0, 0, 240), 0, 240),
          normalizeLightColor(token.lightColor),
          normalizeTokenVisionMode(token.visionMode),
          text(token.color, "#c8a96b", 30),
          token.hpCurrent === null || token.hpCurrent === undefined
            ? null
            : numberValue(token.hpCurrent, 0),
          token.hpMax === null || token.hpMax === undefined ? null : numberValue(token.hpMax, 0),
          token.ac === null || token.ac === undefined ? null : numberValue(token.ac, 0, -100, 1000),
          token.initiativeBonus === null || token.initiativeBonus === undefined
            ? null
            : numberValue(token.initiativeBonus, 0, -100, 1000),
          groupId,
          groupId ? text(token.groupName, "Group", 80) : null,
          JSON.stringify(normalizeTokenConditions(token.conditions)),
          JSON.stringify(normalizeTokenTurnEffects(token.turnEffects)),
          token.hidden ? 1 : 0,
          token.locked ? 1 : 0,
          numberValue(token.sortOrder, 0),
          ts,
          ts,
          thrall ? JSON.stringify(thrall) : null,
          longText(token.gmNotes, "", 4000)
        );
        tokenMap.set(oldId, tokenId);
        const oldMount = text(token.mountedOnId, "", 120);
        if (oldMount) tokenMountRefs.push({ tokenId, oldMountId: oldMount });
        if (oldEncounter) tokenEncounterRefs.push({ tokenId, oldEncounterId: oldEncounter });
        stats.tokens += 1;
      }
      for (const { tokenId, oldMountId } of tokenMountRefs) {
        const mountedOnId = tokenMap.get(oldMountId);
        if (mountedOnId) {
          db.prepare("UPDATE tokens SET mounted_on_id = ? WHERE id = ?").run(mountedOnId, tokenId);
        }
      }

      for (const pending of pendingSceneTemplates) {
        const templates = pending.templates.map((template) => ({
          ...template,
          casterUserId: template.casterUserId
            ? mapExportUser(template.casterUserId)
            : template.casterUserId,
          casterTokenId: template.casterTokenId
            ? (tokenMap.get(template.casterTokenId) ?? null)
            : template.casterTokenId,
        }));
        db.prepare("UPDATE scenes SET templates = ? WHERE id = ?").run(
          JSON.stringify(templates),
          pending.sceneId
        );
      }

      // Old archives predate scene map layers, so token lights and vision
      // could not be inferred from the scene fields alone. Turn the lighting
      // layer on when such a token survives the import.
      for (const sceneId of legacyLayerScenes) {
        const light = db
          .prepare(
            `SELECT 1 FROM tokens WHERE scene_id = ? AND
             (light_radius > 0 OR vision_radius <> 60 OR vision_mode <> 'normal') LIMIT 1`
          )
          .get(sceneId);
        if (!light) continue;
        const scene = db.prepare("SELECT map_layers FROM scenes WHERE id = ?").get(sceneId) as
          { map_layers: string | null } | undefined;
        if (!scene?.map_layers) continue;
        let layers;
        try {
          layers = normalizeMapLayers(JSON.parse(scene.map_layers), SIMPLE_MAP_LAYERS);
        } catch {
          continue;
        }
        if (layers.lighting) continue;
        layers.lighting = true;
        db.prepare("UPDATE scenes SET map_layers = ? WHERE id = ?").run(
          JSON.stringify(layers),
          sceneId
        );
      }

      const stateData = record(payload.state);
      const oldActiveScene = text(stateData.activeSceneId, "", 120);
      const activeSceneId = sceneMap.get(oldActiveScene) ?? [...sceneMap.values()][0] ?? null;
      const initiative = Array.isArray(stateData.initiative)
        ? stateData.initiative
            .filter((entry): entry is RecordValue => Boolean(entry) && typeof entry === "object")
            .slice(0, 200)
            .map((entry) => {
              const oldToken = text(entry.tokenId, "", 120);
              const oldScene = text(entry.sceneId, "", 120);
              const oldOwner = text(entry.ownerId, "", 120);
              const oldGroup = text(entry.groupId, "", 80);
              const pendingStart =
                entry.pendingStart && typeof entry.pendingStart === "object"
                  ? (entry.pendingStart as RecordValue)
                  : null;
              const pendingCharacterId = pendingStart
                ? (characterMap.get(text(pendingStart.characterId, "", 120)) ?? null)
                : null;
              const pendingTokenId = pendingStart
                ? (tokenMap.get(text(pendingStart.tokenId, "", 120)) ?? null)
                : null;
              return {
                id: text(entry.id, newId("init"), 80),
                tokenId: oldToken ? (tokenMap.get(oldToken) ?? null) : null,
                name: text(entry.name, "Combatant", 80),
                initiative: numberValue(entry.initiative, 0, -100, 1000),
                color: text(entry.color, "#c8a96b", 30),
                ownerId: oldOwner
                  ? (memberUserByExportId.get(oldOwner) ??
                    (memberIds.has(oldOwner) ? oldOwner : null))
                  : null,
                sceneId: oldScene ? (sceneMap.get(oldScene) ?? null) : null,
                groupId: oldGroup ? (groupMap.get(oldGroup) ?? null) : null,
                tieBreak: numberValue(entry.tieBreak, 0, -10_000, 10_000),
                perception:
                  entry.perception === undefined
                    ? undefined
                    : numberValue(entry.perception, 0, -100, 1000),
                delayed: entry.delayed === true,
                readied: entry.readied === true,
                movementUsed: numberValue(entry.movementUsed, 0, 0, 100_000),
                diagonalSteps: numberValue(entry.diagonalSteps, 0, 0, 10_000),
                actionsUsed: clamp(numberValue(entry.actionsUsed, 0, 0, 4), 0, 4),
                reactionsUsed: clamp(numberValue(entry.reactionsUsed, 0, 0, 1), 0, 1),
                pending: entry.pending === true,
                pendingStart:
                  pendingStart?.kind === "dying" && pendingCharacterId && pendingTokenId
                    ? {
                        kind: "dying" as const,
                        characterId: pendingCharacterId,
                        tokenId: pendingTokenId,
                        heroPoints: numberValue(pendingStart.heroPoints, 0, 0, 99),
                        recoveryDc: numberValue(pendingStart.recoveryDc, 0, 0, 100),
                      }
                    : null,
              };
            })
        : [];
      db.prepare(
        "INSERT OR REPLACE INTO campaign_state (campaign_id, active_scene_id, initiative, round, turn_index, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(
        campaignId,
        activeSceneId,
        JSON.stringify(initiative),
        // Round 0 is the combat-setup phase and must survive an archive
        // round-trip; older archives without a round still default to 1.
        numberValue(stateData.round, 1, 0, 999),
        numberValue(stateData.turnIndex, 0, 0, 200),
        ts
      );
      // Imported turn state has no matching undo snapshot.
      clearTurnUndo(campaignId);

      const importedMessages = records(payload.messages, 200_000, "messages").map((message) => ({
        message,
        id: newId("msg"),
      }));
      const messageIds = new Map<string, string>();
      for (const { message, id } of importedMessages) {
        const oldId = text(message.id, "", 120);
        if (oldId) messageIds.set(oldId, id);
      }
      for (const { message, id } of importedMessages) {
        const oldScene = text(message.sceneId, "", 120);
        const oldUser = text(message.userId, "", 120);
        const visibility = message.visibility === "gm" ? "gm" : "all";
        const data = remapMessageReferences(message.data, {
          messages: messageIds,
          characters: characterMap,
          tokens: tokenMap,
        });
        db.prepare(
          "INSERT INTO messages (id, campaign_id, scene_id, user_id, author_name, type, content, data, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          id,
          campaignId,
          oldScene ? (sceneMap.get(oldScene) ?? null) : null,
          oldUser
            ? (memberUserByExportId.get(oldUser) ?? (memberIds.has(oldUser) ? oldUser : null))
            : null,
          text(message.authorName, "Imported user", 80),
          text(message.type, "chat", 20),
          longText(message.content, "", 5000),
          data && typeof data === "object" ? JSON.stringify(data) : null,
          visibility,
          timestamp(message.createdAt, ts)
        );
        stats.messages += 1;
      }

      for (const entry of records(payload.journal, 50_000, "journal")) {
        db.prepare(
          `INSERT INTO journal_entries
          (id, campaign_id, title, content, visible, kind, attachments, quest_status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("journal"),
          campaignId,
          text(entry.title, "Imported entry", 140),
          longText(entry.content, "", 100_000),
          entry.visible === false ? 0 : 1,
          normalizeJournalKind(entry.kind),
          JSON.stringify(normalizeJournalAttachments(entry.attachments)),
          normalizeQuestStatus(entry.questStatus),
          (() => {
            const oldAuthor = text(entry.createdBy, "", 120);
            return oldAuthor
              ? (memberUserByExportId.get(oldAuthor) ??
                  (memberIds.has(oldAuthor) ? oldAuthor : null))
              : userId;
          })(),
          timestamp(entry.createdAt, ts),
          timestamp(entry.updatedAt, ts)
        );
        stats.journal += 1;
      }

      const encounterMap = new Map<string, string>();
      for (const encounter of records(payload.encounters, 20_000, "encounters")) {
        const encounterId = newId("enc");
        const oldEncounterId = text(encounter.id, "", 120);
        const oldScene = text(encounter.sceneId, "", 120);
        if (oldEncounterId) encounterMap.set(oldEncounterId, encounterId);
        db.prepare(
          "INSERT INTO encounters (id, campaign_id, name, description, scene_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          encounterId,
          campaignId,
          text(encounter.name, "Imported encounter", 100),
          longText(encounter.description, "", 4000),
          oldScene ? (sceneMap.get(oldScene) ?? null) : null,
          numberValue(encounter.sortOrder, 0),
          ts,
          ts
        );
        for (const combatant of records(encounter.combatants, 500, "combatants")) {
          db.prepare(
            `INSERT INTO encounter_combatants
            (id, encounter_id, monster_id, name, level, count, hp, ac, perception, notes, wave, sort_order, created_at, updated_at, hazard_id, hazard_complexity)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            newId("encm"),
            encounterId,
            combatant.monsterId ? text(combatant.monsterId, "", 120) : null,
            text(combatant.name, "Combatant", 100),
            numberValue(combatant.level, 1, -1, 30),
            clamp(numberValue(combatant.count, 1, 1, 50), 1, 50),
            combatant.hp === null || combatant.hp === undefined
              ? null
              : numberValue(combatant.hp, 0),
            combatant.ac === null || combatant.ac === undefined
              ? null
              : numberValue(combatant.ac, 0, -100, 1000),
            combatant.perception === null || combatant.perception === undefined
              ? null
              : numberValue(combatant.perception, 0, -100, 1000),
            longText(combatant.notes, "", 2000),
            clamp(numberValue(combatant.wave, 1, 1, 20), 1, 20),
            numberValue(combatant.sortOrder, 0),
            ts,
            ts,
            combatant.hazardId ? text(combatant.hazardId, "", 120) || null : null,
            combatant.hazardComplexity === "simple" || combatant.hazardComplexity === "complex"
              ? combatant.hazardComplexity
              : null
          );
        }
        stats.encounters += 1;
      }

      // Tokens were imported before encounters, so connect a launched token to
      // the imported copy of its encounter once the encounter ids exist.
      const linkEncounter = db.prepare(
        "UPDATE tokens SET encounter_id = ?, updated_at = ? WHERE id = ?"
      );
      for (const reference of tokenEncounterRefs) {
        const encounterId = encounterMap.get(reference.oldEncounterId);
        if (encounterId) linkEncounter.run(encounterId, ts, reference.tokenId);
      }

      const importedSessionZero = record(payload.sessionZero);
      if (Object.keys(importedSessionZero).length) {
        db.prepare(
          `INSERT INTO campaign_session_zero
           (campaign_id, pitch, genre, tone, themes, expectations, house_rules,
            content_limits, safety_tools, allowed_sources, party_goal, party_hooks,
            gm_notes, checklist, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          campaignId,
          longText(importedSessionZero.pitch, "", 20_000),
          text(importedSessionZero.genre, "", 120),
          text(importedSessionZero.tone, "", 200),
          longText(importedSessionZero.themes, "", 4_000),
          longText(importedSessionZero.expectations, "", 8_000),
          longText(importedSessionZero.houseRules, "", 8_000),
          longText(importedSessionZero.contentLimits, "", 8_000),
          longText(importedSessionZero.safetyTools, "", 8_000),
          longText(importedSessionZero.allowedSources, "", 4_000),
          longText(importedSessionZero.partyGoal, "", 4_000),
          longText(importedSessionZero.partyHooks, "", 8_000),
          longText(importedSessionZero.gmNotes, "", 20_000),
          JSON.stringify(normalizeSessionZeroChecklist(importedSessionZero.checklist)),
          ts,
          ts
        );
      }

      const factionMap = new Map<string, string>();
      for (const faction of records(payload.factions, 5_000, "factions")) {
        const oldId = text(faction.id, "", 120);
        const factionId = newId("faction");
        if (oldId) factionMap.set(oldId, factionId);
        db.prepare(
          `INSERT INTO campaign_factions
           (id, campaign_id, name, description, goals, assets, attitude, reputation, visible,
            gm_notes, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          factionId,
          campaignId,
          text(faction.name, "Imported faction", 120),
          longText(faction.description, "", 4_000),
          longText(faction.goals, "", 4_000),
          longText(faction.assets, "", 4_000),
          normalizeNpcAttitude(faction.attitude),
          normalizeReputation(faction.reputation),
          faction.visible === true ? 1 : 0,
          longText(faction.gmNotes, "", 8_000),
          numberValue(faction.sortOrder, 0),
          ts,
          ts
        );
      }

      for (const entry of records(payload.knowledge, 20_000, "knowledge entries")) {
        db.prepare(
          `INSERT INTO campaign_knowledge
           (id, campaign_id, title, content, visible, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("knowledge"),
          campaignId,
          text(entry.title, "Imported knowledge", 160),
          longText(entry.content, "", 50_000),
          entry.visible === true ? 1 : 0,
          numberValue(entry.sortOrder, 0),
          ts,
          ts
        );
        stats.knowledge += 1;
      }

      for (const chapter of records(payload.chapters, 1_000, "chapters")) {
        const levelStart = normalizeChapterLevel(chapter.levelStart, 1);
        db.prepare(
          `INSERT INTO campaign_chapters
           (id, campaign_id, title, summary, level_start, level_end, status, visible, gm_notes,
            sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("chapter"),
          campaignId,
          text(chapter.title, "Imported chapter", 160),
          longText(chapter.summary, "", 8_000),
          levelStart,
          Math.max(levelStart, normalizeChapterLevel(chapter.levelEnd, levelStart)),
          normalizeChapterStatus(chapter.status),
          chapter.visible === false ? 0 : 1,
          longText(chapter.gmNotes, "", 8_000),
          numberValue(chapter.sortOrder, 0),
          ts,
          ts
        );
        stats.chapters += 1;
      }

      for (const npc of records(payload.npcs, 20_000, "NPCs")) {
        const kind = normalizeNpcKind(npc.kind);
        db.prepare(
          `INSERT INTO campaign_npcs
          (id, campaign_id, kind, complexity, name, level, hp, ac, perception, size, color,
           image_url, description, faction_id, role, location, attitude, public_description,
           trigger, disable_text, routine, secrets, visible, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("npc"),
          campaignId,
          kind,
          normalizeHazardComplexity(npc.complexity),
          text(npc.name, "Imported NPC", 120),
          numberValue(npc.level, 1, -1, 30),
          npc.hp === null || npc.hp === undefined ? null : numberValue(npc.hp, 0),
          npc.ac === null || npc.ac === undefined ? null : numberValue(npc.ac, 0, -100, 1000),
          npc.perception === null || npc.perception === undefined
            ? null
            : numberValue(npc.perception, 0, -100, 1000),
          clamp(numberValue(npc.size, 1, 1, 6), 1, 6),
          text(npc.color, "#b06767", 30),
          npc.imageUrl ? text(npc.imageUrl, "", 500) : null,
          longText(npc.description, "", 20_000),
          text(npc.factionId, "", 120)
            ? (factionMap.get(text(npc.factionId, "", 120)) ?? null)
            : null,
          text(npc.role, "", 120),
          text(npc.location, "", 120),
          normalizeNpcAttitude(npc.attitude),
          longText(npc.publicDescription, "", 4_000),
          longText(npc.trigger, "", 4_000),
          longText(npc.disable, "", 4_000),
          longText(npc.routine, "", 8_000),
          longText(npc.secrets, "", 8_000),
          kind === "npc" && npc.visible === true ? 1 : 0,
          numberValue(npc.sortOrder, 0),
          ts,
          ts
        );
        stats.npcs += 1;
      }

      let activeSessionImported = false;
      for (const [index, session] of records(payload.sessions, 20_000, "sessions").entries()) {
        const startedAt = timestamp(session.startedAt, ts);
        const wantsActive = session.status === "active" && !activeSessionImported;
        if (wantsActive) activeSessionImported = true;
        db.prepare(
          `INSERT INTO campaign_sessions
           (id, campaign_id, number, title, summary, status, started_at, ended_at,
            started_by, ended_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId("sess"),
          campaignId,
          index + 1,
          text(session.title, `Session ${index + 1}`, 140),
          longText(session.summary, "", 20_000),
          wantsActive ? "active" : "ended",
          startedAt,
          wantsActive ? null : timestamp(session.endedAt, startedAt),
          mapExportUser(session.startedBy),
          wantsActive ? null : mapExportUser(session.endedBy),
          startedAt,
          timestamp(session.updatedAt, startedAt)
        );
        stats.sessions += 1;
      }

      const importedSchedule = record(payload.schedule);
      if (importedSchedule) {
        const normalized = normalizeScheduleInput(importedSchedule);
        const hasSchedule =
          normalized.nextSessionAt !== null ||
          normalized.note !== "" ||
          normalized.durationMinutes !== DEFAULT_SESSION_MINUTES;
        if (hasSchedule) {
          db.prepare(
            `INSERT INTO campaign_schedule
               (campaign_id, next_session_at, duration_minutes, note, updated_at, updated_by)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            campaignId,
            normalized.nextSessionAt,
            normalized.durationMinutes,
            normalized.note,
            timestamp(importedSchedule.updatedAt, ts),
            mapExportUser(importedSchedule.updatedBy) ?? userId
          );
        }
        for (const rsvp of records(importedSchedule.rsvps, 500, "schedule.rsvps")) {
          const rsvpUserId = mapExportUser(rsvp.userId);
          if (!rsvpUserId || !memberIds.has(rsvpUserId) || !isRsvpStatus(rsvp.status)) continue;
          db.prepare(
            `INSERT INTO campaign_schedule_rsvps (campaign_id, user_id, status, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(campaign_id, user_id) DO UPDATE SET
               status = excluded.status,
               updated_at = excluded.updated_at`
          ).run(campaignId, rsvpUserId, rsvp.status, timestamp(rsvp.updatedAt, ts));
        }
      }

      return { campaignId, stats };
    });
  } catch (error) {
    for (const filename of writtenAssets) {
      try {
        fs.rmSync(path.join(uploadsDir(), filename), { force: true });
      } catch {
        // Best-effort cleanup; the original import error is more useful.
      }
    }
    throw error;
  }
}

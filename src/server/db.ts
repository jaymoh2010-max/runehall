import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { dataDir, now } from "./util";
import { applyMigrationsTo, type MigrationRunResult } from "./migrate";

export const databasePath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(dataDir(), "runehall.db");

function databaseHasContent(filePath: string): boolean {
  try {
    return fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

const databaseExistedAtStart = databaseHasContent(databasePath);
const sqlite = new DatabaseSync(databasePath);

/**
 * Compiled statements, keyed by SQL text. Call sites prepare inline on every
 * request; reusing the compiled statement skips SQLite's parse/plan step.
 * node:sqlite is synchronous, so a statement is never used by two callers at
 * once. A few call sites build SQL dynamically (column lists), so the cache is
 * bounded and evicts the least recently used entry.
 */
const STATEMENT_CACHE_LIMIT = 400;
const statementCache = new Map<string, ReturnType<typeof sqlite.prepare>>();

function cachedStatement(query: string): ReturnType<typeof sqlite.prepare> {
  const cached = statementCache.get(query);
  if (cached) {
    // Refresh recency: Map iteration order is insertion order.
    statementCache.delete(query);
    statementCache.set(query, cached);
    return cached;
  }
  const statement = sqlite.prepare(query);
  statementCache.set(query, statement);
  if (statementCache.size > STATEMENT_CACHE_LIMIT) {
    const oldest = statementCache.keys().next().value;
    if (oldest !== undefined) statementCache.delete(oldest);
  }
  return statement;
}

/** Test/diagnostic hook: number of compiled statements currently cached. */
export function statementCacheSize(): number {
  return statementCache.size;
}

// node:sqlite's generated types are intentionally conservative about row
// shapes. The repository uses explicit row interfaces below, so keep a thin
// wrapper that preserves those casts at the call sites.
export const db = {
  exec(sql: string): void {
    sqlite.exec(sql);
  },
  prepare(query: string) {
    const statement = cachedStatement(query);
    return {
      get: (...params: unknown[]): any => statement.get(...(params as never[])) as any,
      all: (...params: unknown[]): any[] => statement.all(...(params as never[])) as any[],
      run: (...params: unknown[]): any => statement.run(...(params as never[])) as any,
    };
  },
};

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA busy_timeout = 5000;");

/**
 * Apply pending migrations in order. A verified pre-migration snapshot is
 * created before the first pending migration; if an upgrade fails, the
 * snapshot is restored automatically and startup aborts.
 */
export function applyMigrations(): MigrationRunResult {
  return applyMigrationsTo(sqlite, {
    databasePath,
    databaseExisted: databaseExistedAtStart,
  });
}

export const migrationStatus = applyMigrations();

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  avatar_url: string | null;
  is_admin: number;
  created_at: number;
  disabled_at: number | null;
  disabled_reason: string;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  expires_at: number;
  created_at: number;
  user_agent: string;
  ip: string;
  last_seen_at: number;
}

export interface AuditLogRow {
  id: string;
  created_at: number;
  actor_id: string | null;
  actor_name: string;
  action: string;
  target_type: string;
  target_id: string | null;
  detail: string;
  ip: string;
}

export interface RegistrationInviteRow {
  id: string;
  code: string;
  note: string;
  created_by: string | null;
  created_at: number;
  expires_at: number | null;
  used_by: string | null;
  used_at: number | null;
}

export interface CampaignRow {
  id: string;
  name: string;
  description: string;
  gm_id: string;
  invite_code: string;
  ruleset: string;
  source_packs: string;
  free_archetype: number;
  automatic_bonus_progression: number;
  player_item_grant: number;
  map_layers_enabled: number;
  map_layers: string;
  audio_track_id: string | null;
  audio_playing: number;
  audio_position: number;
  audio_updated_at: number | null;
  revision: number;
  created_at: number;
  updated_at: number;
  last_played_at: number | null;
}

export interface CampaignSessionRow {
  id: string;
  campaign_id: string;
  number: number;
  title: string;
  summary: string;
  status: string;
  started_at: number;
  ended_at: number | null;
  started_by: string | null;
  ended_by: string | null;
  created_at: number;
  updated_at: number;
}

export interface CampaignScheduleRow {
  campaign_id: string;
  next_session_at: number | null;
  duration_minutes: number;
  note: string;
  updated_at: number;
  updated_by: string | null;
}

export interface CampaignScheduleRsvpRow {
  campaign_id: string;
  user_id: string;
  status: string;
  updated_at: number;
}

export interface CampaignSessionZeroRow {
  campaign_id: string;
  pitch: string;
  genre: string;
  tone: string;
  themes: string;
  expectations: string;
  house_rules: string;
  content_limits: string;
  safety_tools: string;
  allowed_sources: string;
  party_goal: string;
  party_hooks: string;
  gm_notes: string;
  checklist: string;
  created_at: number;
  updated_at: number;
}

export interface CharacterRow {
  id: string;
  user_id: string;
  campaign_id: string | null;
  name: string;
  data: string;
  summary: string | null;
  revision: number;
  created_at: number;
  updated_at: number;
}

export interface CampaignJoinRequestRow {
  id: string;
  campaign_id: string;
  user_id: string;
  character_id: string | null;
  status: "pending" | "approved" | "declined";
  source: "pathbuilder" | "existing";
  report: string | null;
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
}

export interface SceneRow {
  id: string;
  campaign_id: string;
  name: string;
  image_url: string | null;
  thumbnail_url: string | null;
  width: number;
  height: number;
  grid_size: number;
  grid_offset_x: number;
  grid_offset_y: number;
  fog_enabled: number;
  fog_revealed: string;
  templates: string;
  walls: string;
  lights: string;
  los_enabled: number;
  wall_collision: number;
  ambient_light: string;
  vision_scope: string;
  props: string;
  drawings: string;
  prop_collision: number;
  map_layers: string | null;
  visible: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface TokenRow {
  id: string;
  scene_id: string;
  name: string;
  image_url: string | null;
  character_id: string | null;
  encounter_id: string | null;
  companion_id: string | null;
  monster_id: string | null;
  thrall?: string | null;
  summon?: string | null;
  /** Private GM notes; stripped from every player payload. */
  gm_notes?: string | null;
  owner_id: string | null;
  x: number;
  y: number;
  size: number;
  vision_radius: number;
  light_radius: number;
  light_color: string;
  vision_mode: string;
  color: string;
  hp_current: number | null;
  hp_max: number | null;
  ac: number | null;
  initiative_bonus: number | null;
  group_id: string | null;
  group_name: string | null;
  mounted_on_id: string | null;
  conditions: string;
  turn_effects: string;
  hidden: number;
  locked: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  campaign_id: string;
  scene_id: string | null;
  user_id: string | null;
  author_name: string;
  type: string;
  content: string;
  data: string | null;
  visibility: string;
  created_at: number;
}

export interface AudioTrackRow {
  id: string;
  campaign_id: string;
  name: string;
  url: string;
  mime_type: string;
  size: number;
  sort_order: number;
  created_at: number;
}

export interface AudioLibraryTrackRow {
  id: string;
  title: string;
  mood: string;
  url: string;
  mime_type: string;
  size: number;
  author: string;
  license: string;
  source_url: string;
  sort_order: number;
}

export interface JournalRow {
  id: string;
  campaign_id: string;
  title: string;
  content: string;
  visible: number;
  kind: string;
  attachments: string;
  quest_status: string;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

export interface EncounterRow {
  id: string;
  campaign_id: string;
  name: string;
  description: string;
  scene_id: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface EncounterCombatantRow {
  id: string;
  encounter_id: string;
  monster_id: string | null;
  name: string;
  level: number;
  count: number;
  hp: number | null;
  ac: number | null;
  perception: number | null;
  notes: string;
  wave: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
  hazard_id?: string | null;
  hazard_complexity?: string | null;
}

export interface CampaignNpcRow {
  id: string;
  campaign_id: string;
  kind: string;
  complexity: string;
  name: string;
  level: number;
  hp: number | null;
  ac: number | null;
  perception: number | null;
  size: number;
  color: string;
  image_url: string | null;
  description: string;
  faction_id: string | null;
  role: string;
  location: string;
  attitude: string;
  public_description: string;
  trigger: string;
  disable_text: string;
  routine: string;
  secrets: string;
  visible: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface CampaignFactionRow {
  id: string;
  campaign_id: string;
  name: string;
  description: string;
  goals: string;
  assets: string;
  attitude: string;
  reputation: number;
  visible: number;
  gm_notes: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface CampaignKnowledgeRow {
  id: string;
  campaign_id: string;
  title: string;
  content: string;
  visible: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface CampaignChapterRow {
  id: string;
  campaign_id: string;
  title: string;
  summary: string;
  level_start: number;
  level_end: number;
  status: string;
  visible: number;
  gm_notes: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface UploadedAssetRow {
  id: string;
  filename: string;
  original_name: string;
  mime_type: string;
  size: number;
  campaign_id: string | null;
  uploaded_by: string | null;
  created_at: number;
}

let transactionDepth = 0;

/**
 * Run `fn` atomically. Nested calls use savepoints, so a helper that opens a
 * transaction can be called from inside another one: an inner failure rolls
 * back only the inner work (and rethrows), and nothing commits until the
 * outermost call finishes.
 */
export function transaction<T>(fn: () => T): T {
  const depth = transactionDepth;
  const savepoint = `rh_tx_${depth}`;
  db.exec(depth === 0 ? "BEGIN" : `SAVEPOINT ${savepoint}`);
  transactionDepth = depth + 1;
  try {
    const result = fn();
    db.exec(depth === 0 ? "COMMIT" : `RELEASE ${savepoint}`);
    return result;
  } catch (error) {
    db.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    throw error;
  } finally {
    transactionDepth = depth;
  }
}

export function createDefaultScene(campaignId: string, gmId: string): string {
  const id = `scene_${cryptoRandom()}`;
  const ts = now();
  db.prepare(
    `INSERT INTO scenes (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y, fog_enabled, fog_revealed, sort_order, created_at, updated_at)
     VALUES (?, ?, 'The First Step', NULL, 1600, 1000, 70, 0, 0, 1, '[]', 0, ?, ?)`
  ).run(id, campaignId, ts, ts);
  db.prepare(
    `INSERT OR REPLACE INTO campaign_state (campaign_id, active_scene_id, initiative, round, turn_index, updated_at)
     VALUES (?, ?, '[]', 1, 0, ?)`
  ).run(campaignId, id, ts);
  db.prepare(`UPDATE campaigns SET last_played_at = ? WHERE id = ?`).run(ts, campaignId);
  return id;
}

function cryptoRandom(): string {
  // small helper to avoid importing crypto in every callsite
  const array = new Uint8Array(12);
  globalThis.crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

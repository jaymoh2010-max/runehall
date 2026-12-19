export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Append-only schema migrations. Never edit a migration that has shipped;
 * add a new one instead. Each migration runs exactly once and is recorded in
 * schema_migrations.
 */
export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        avatar_url TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        gm_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        invite_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_played_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS campaign_members (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('gm', 'player')),
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        summary TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scenes (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        image_url TEXT,
        width INTEGER NOT NULL DEFAULT 1600,
        height INTEGER NOT NULL DEFAULT 1000,
        grid_size INTEGER NOT NULL DEFAULT 70,
        grid_offset_x REAL NOT NULL DEFAULT 0,
        grid_offset_y REAL NOT NULL DEFAULT 0,
        fog_enabled INTEGER NOT NULL DEFAULT 1,
        fog_revealed TEXT NOT NULL DEFAULT '[]',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tokens (
        id TEXT PRIMARY KEY,
        scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        image_url TEXT,
        character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        size INTEGER NOT NULL DEFAULT 1,
        color TEXT NOT NULL DEFAULT '#c8a96b',
        hp_current INTEGER,
        hp_max INTEGER,
        ac INTEGER,
        conditions TEXT NOT NULL DEFAULT '[]',
        hidden INTEGER NOT NULL DEFAULT 0,
        locked INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        author_name TEXT NOT NULL,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        data TEXT,
        visibility TEXT NOT NULL DEFAULT 'all' CHECK (visibility IN ('all', 'gm')),
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS campaign_state (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        active_scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
        initiative TEXT NOT NULL DEFAULT '[]',
        round INTEGER NOT NULL DEFAULT 1,
        turn_index INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        visible INTEGER NOT NULL DEFAULT 1,
        created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_campaign_members_user ON campaign_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_characters_user ON characters(user_id);
      CREATE INDEX IF NOT EXISTS idx_characters_campaign ON characters(campaign_id);
      CREATE INDEX IF NOT EXISTS idx_scenes_campaign ON scenes(campaign_id);
      CREATE INDEX IF NOT EXISTS idx_tokens_scene ON tokens(scene_id);
      CREATE INDEX IF NOT EXISTS idx_messages_campaign_created ON messages(campaign_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_journal_campaign ON journal_entries(campaign_id);
    `,
  },
  {
    version: 2,
    name: "campaign_ruleset",
    sql: `
      ALTER TABLE campaigns ADD COLUMN ruleset TEXT NOT NULL DEFAULT 'core';
    `,
  },
  {
    version: 3,
    name: "backfill_preexisting_campaign_rulesets",
    sql: `
      -- Campaigns created before the ruleset feature had access to all
      -- content. Preserve that permissive behavior for existing tables; new
      -- campaigns always write an explicit ruleset during creation.
      UPDATE campaigns
      SET ruleset = 'legacy'
      WHERE ruleset = 'core'
        AND created_at < (SELECT applied_at FROM schema_migrations WHERE version = 2);
    `,
  },
  {
    version: 4,
    name: "campaign_xp_mode_and_encounters",
    sql: `
      ALTER TABLE campaigns ADD COLUMN xp_mode TEXT NOT NULL DEFAULT 'milestone';
      ALTER TABLE tokens ADD COLUMN initiative_bonus INTEGER;

      CREATE TABLE IF NOT EXISTS encounters (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        scene_id TEXT REFERENCES scenes(id) ON DELETE SET NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS encounter_combatants (
        id TEXT PRIMARY KEY,
        encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
        monster_id TEXT,
        name TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        count INTEGER NOT NULL DEFAULT 1,
        hp INTEGER,
        ac INTEGER,
        perception INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_encounters_campaign ON encounters(campaign_id);
      CREATE INDEX IF NOT EXISTS idx_encounter_combatants_encounter ON encounter_combatants(encounter_id);
    `,
  },
  {
    version: 5,
    name: "loot_parcels",
    sql: `
      CREATE TABLE IF NOT EXISTS loot_parcels (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        items TEXT NOT NULL DEFAULT '[]',
        gp INTEGER NOT NULL DEFAULT 0,
        sp INTEGER NOT NULL DEFAULT 0,
        cp INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'distributed')),
        distributed_to TEXT REFERENCES characters(id) ON DELETE SET NULL,
        distributed_to_name TEXT,
        distributed_at INTEGER,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_loot_parcels_campaign ON loot_parcels(campaign_id);
    `,
  },
  {
    version: 6,
    name: "journal_handouts_and_attachments",
    sql: `
      ALTER TABLE journal_entries ADD COLUMN kind TEXT NOT NULL DEFAULT 'note';
      ALTER TABLE journal_entries ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 7,
    name: "campaign_dashboard",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_dashboard (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        last_session_summary TEXT NOT NULL DEFAULT '',
        next_session_at INTEGER,
        next_session_teaser TEXT NOT NULL DEFAULT '',
        next_session_notes TEXT NOT NULL DEFAULT '',
        threads TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 8,
    name: "token_groups",
    sql: `
      ALTER TABLE tokens ADD COLUMN group_id TEXT;
      ALTER TABLE tokens ADD COLUMN group_name TEXT;
      CREATE INDEX IF NOT EXISTS idx_tokens_group ON tokens(group_id);
    `,
  },
  {
    version: 9,
    name: "campaign_npcs",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_npcs (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        hp INTEGER,
        ac INTEGER,
        perception INTEGER,
        size INTEGER NOT NULL DEFAULT 1,
        color TEXT NOT NULL DEFAULT '#b06767',
        image_url TEXT,
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_campaign_npcs_campaign ON campaign_npcs(campaign_id);
    `,
  },
  {
    version: 10,
    name: "campaign_sessions",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_sessions (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        scheduled_at INTEGER NOT NULL,
        duration_minutes INTEGER NOT NULL DEFAULT 180,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'played', 'canceled')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS session_attendance (
        session_id TEXT NOT NULL REFERENCES campaign_sessions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'unmarked' CHECK (status IN ('attended', 'late', 'absent', 'excused', 'unmarked')),
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_campaign_sessions_campaign ON campaign_sessions(campaign_id, scheduled_at);
    `,
  },
  {
    version: 11,
    name: "registration_controls_and_audit_log",
    sql: `
      ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;

      -- The oldest account on an existing install becomes the administrator.
      UPDATE users SET is_admin = 1
      WHERE id = (SELECT id FROM users ORDER BY created_at ASC, id ASC LIMIT 1);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS registration_invites (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        note TEXT NOT NULL DEFAULT '',
        created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        used_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_registration_invites_code ON registration_invites(code);

      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        actor_name TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        target_type TEXT NOT NULL DEFAULT '',
        target_id TEXT,
        detail TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action, created_at DESC);
    `,
  },
  {
    version: 12,
    name: "campaign_and_character_revisions",
    sql: `
      ALTER TABLE campaigns ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

      CREATE INDEX IF NOT EXISTS idx_campaigns_revision ON campaigns(id, revision);
      CREATE INDEX IF NOT EXISTS idx_characters_revision ON characters(id, revision);
    `,
  },
  {
    version: 13,
    name: "shared_scene_templates",
    sql: `
      ALTER TABLE scenes ADD COLUMN templates TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 14,
    name: "encounter_waves",
    sql: `
      ALTER TABLE encounter_combatants ADD COLUMN wave INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 15,
    name: "uploaded_assets",
    sql: `
      CREATE TABLE IF NOT EXISTS uploaded_assets (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL UNIQUE,
        original_name TEXT NOT NULL DEFAULT '',
        mime_type TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
        uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_uploaded_assets_campaign ON uploaded_assets(campaign_id);
    `,
  },
  {
    version: 16,
    name: "session_agenda_and_checkins",
    sql: `
      ALTER TABLE campaign_sessions ADD COLUMN agenda TEXT NOT NULL DEFAULT '[]';

      CREATE TABLE IF NOT EXISTS session_checkins (
        session_id TEXT NOT NULL REFERENCES campaign_sessions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('yes', 'maybe', 'no')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_session_checkins_session ON session_checkins(session_id);
    `,
  },
  {
    version: 17,
    name: "scene_thumbnails",
    sql: `
      ALTER TABLE scenes ADD COLUMN thumbnail_url TEXT;
    `,
  },
  {
    version: 18,
    name: "scene_walls_and_line_of_sight",
    sql: `
      ALTER TABLE scenes ADD COLUMN walls TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE scenes ADD COLUMN los_enabled INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 19,
    name: "token_vision_radius",
    sql: `
      ALTER TABLE tokens ADD COLUMN vision_radius INTEGER NOT NULL DEFAULT 60;
    `,
  },
  {
    version: 20,
    name: "lighting_and_vision_senses",
    sql: `
      ALTER TABLE scenes ADD COLUMN ambient_light TEXT NOT NULL DEFAULT 'bright';
      ALTER TABLE scenes ADD COLUMN vision_scope TEXT NOT NULL DEFAULT 'shared';
      ALTER TABLE tokens ADD COLUMN light_radius INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE tokens ADD COLUMN vision_mode TEXT NOT NULL DEFAULT 'normal';
    `,
  },
  {
    version: 21,
    name: "scene_props",
    sql: `
      ALTER TABLE scenes ADD COLUMN props TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 22,
    name: "scene_prop_collision",
    sql: `
      ALTER TABLE scenes ADD COLUMN prop_collision INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 23,
    name: "scene_wall_collision",
    sql: `
      ALTER TABLE scenes ADD COLUMN wall_collision INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 24,
    name: "token_light_color",
    sql: `
      ALTER TABLE tokens ADD COLUMN light_color TEXT NOT NULL DEFAULT '#ffd27d';
    `,
  },
  {
    version: 25,
    name: "journal_quest_rewards",
    sql: `
      ALTER TABLE journal_entries ADD COLUMN quest_status TEXT NOT NULL DEFAULT 'none';
      ALTER TABLE journal_entries ADD COLUMN quest_xp INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE journal_entries ADD COLUMN quest_rewarded_at INTEGER;
    `,
  },
  {
    version: 26,
    name: "campaign_world_calendar",
    sql: `
      ALTER TABLE campaigns ADD COLUMN world_year INTEGER NOT NULL DEFAULT 4726;
      ALTER TABLE campaigns ADD COLUMN world_month INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE campaigns ADD COLUMN world_day INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 27,
    name: "campaign_audio",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_audio_tracks (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_audio_campaign ON campaign_audio_tracks(campaign_id);
      ALTER TABLE campaigns ADD COLUMN audio_track_id TEXT;
      ALTER TABLE campaigns ADD COLUMN audio_playing INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE campaigns ADD COLUMN audio_position REAL NOT NULL DEFAULT 0;
      ALTER TABLE campaigns ADD COLUMN audio_updated_at INTEGER;
    `,
  },
  {
    version: 28,
    name: "campaign_join_requests",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_join_requests (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        character_id TEXT REFERENCES characters(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
        source TEXT NOT NULL DEFAULT 'pathbuilder' CHECK (source IN ('pathbuilder', 'existing')),
        report TEXT,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_join_requests_campaign
        ON campaign_join_requests(campaign_id, status, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_join_requests_pending
        ON campaign_join_requests(campaign_id, user_id)
        WHERE status = 'pending';
    `,
  },
  {
    version: 29,
    name: "audio_library",
    sql: `
      CREATE TABLE IF NOT EXISTS audio_library_tracks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mood TEXT NOT NULL CHECK (mood IN ('battle', 'exploration', 'tavern', 'relaxing', 'mystery')),
        url TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        author TEXT NOT NULL DEFAULT '',
        license TEXT NOT NULL DEFAULT 'CC0 1.0',
        source_url TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_audio_library_mood
        ON audio_library_tracks(mood, sort_order);

      INSERT OR IGNORE INTO audio_library_tracks
        (id, title, mood, url, mime_type, size, author, license, source_url, sort_order)
      VALUES
        ('lib:battle-theme-a', 'Battle Theme A', 'battle', '/audio-library/battle-theme-a.mp3', 'audio/mpeg', 3289143, 'cynicmusic', 'CC0 1.0', 'https://opengameart.org/content/battle-theme-a', 10),
        ('lib:jrpg-epic-rock-battle', 'JRPG Epic Rock Battle', 'battle', '/audio-library/jrpg-epic-rock-battle.mp3', 'audio/mpeg', 2893343, 'HydroGene', 'CC0 1.0', 'https://opengameart.org/content/jrpg-epic-rock-battle-theme-1', 20),
        ('lib:fighting-is-not-an-option', 'Fighting Is Not an Option', 'battle', '/audio-library/fighting-is-not-an-option.mp3', 'audio/mpeg', 1406059, 'Cleyton Kauffman', 'CC0 1.0', 'https://opengameart.org/content/rpg-battle-theme-ii', 30),
        ('lib:a-new-town', 'A New Town', 'exploration', '/audio-library/a-new-town.mp3', 'audio/mpeg', 766291, 'cynicmusic', 'CC0 1.0', 'https://opengameart.org/content/a-new-town-rpg-theme', 40),
        ('lib:magic-town', 'Magic Town', 'exploration', '/audio-library/magic-town.mp3', 'audio/mpeg', 1338809, 'controllerhead', 'CC0 1.0', 'https://opengameart.org/content/magic-town', 50),
        ('lib:mystical-town', 'Mystical Town', 'exploration', '/audio-library/mystical-town.ogg', 'audio/ogg', 1779561, 'symphony', 'CC0 1.0', 'https://opengameart.org/content/mystical-rpg-maker-town-theme', 60),
        ('lib:tavern', 'Tavern', 'tavern', '/audio-library/tavern.ogg', 'audio/ogg', 1034582, 'yd', 'CC0 1.0', 'https://opengameart.org/content/tavern-0', 70),
        ('lib:old-tower-inn', 'The Old Tower Inn', 'tavern', '/audio-library/old-tower-inn.mp3', 'audio/mpeg', 2535801, 'RandomMind', 'CC0 1.0', 'https://opengameart.org/content/medieval-the-old-tower-inn', 80),
        ('lib:heavenly-loop', 'Heavenly Loop', 'relaxing', '/audio-library/heavenly-loop.ogg', 'audio/ogg', 1224922, 'isaiah658', 'CC0 1.0', 'https://opengameart.org/content/heavenly-loop', 90),
        ('lib:ambient-relaxing-loop', 'Ambient Relaxing Loop', 'relaxing', '/audio-library/ambient-relaxing-loop.ogg', 'audio/ogg', 1284993, 'isaiah658', 'CC0 1.0', 'https://opengameart.org/content/ambient-relaxing-loop', 100),
        ('lib:town-theme-rpg', 'Town Theme', 'relaxing', '/audio-library/town-theme-rpg.mp3', 'audio/mpeg', 1316581, 'cynicmusic', 'CC0 1.0', 'https://opengameart.org/content/town-theme-rpg', 110),
        ('lib:dark-cavern-ambient', 'Dark Cavern', 'mystery', '/audio-library/dark-cavern-ambient.ogg', 'audio/ogg', 1693463, 'Paul Wortmann', 'CC0 1.0', 'https://opengameart.org/content/dark-cavern-ambient', 120),
        ('lib:dungeon-deep', 'Dungeon Deep', 'mystery', '/audio-library/dungeon-deep.mp3', 'audio/mpeg', 1161970, 'Eldritch Grim', 'CC0 1.0', 'https://opengameart.org/content/dungeon-deep-0', 130),
        ('lib:whispers-in-the-fog', 'Whispers in the Fog', 'mystery', '/audio-library/whispers-in-the-fog.ogg', 'audio/ogg', 204349, 'Ruhinre', 'CC0 1.0', 'https://opengameart.org/content/whispers-in-the-fog', 140);
    `,
  },
  {
    version: 30,
    name: "encounter_token_provenance",
    sql: `
      ALTER TABLE tokens ADD COLUMN encounter_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_tokens_encounter ON tokens(encounter_id);
    `,
  },
  {
    version: 31,
    name: "campaign_advancement_speed",
    sql: `
      ALTER TABLE campaigns ADD COLUMN advancement_speed TEXT NOT NULL DEFAULT 'medium';
    `,
  },
  {
    version: 32,
    name: "xp_award_ledger",
    sql: `
      CREATE TABLE IF NOT EXISTS xp_awards (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        kind TEXT NOT NULL DEFAULT 'other',
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        recipient_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_xp_awards_campaign
        ON xp_awards(campaign_id, created_at DESC);
    `,
  },
  {
    version: 33,
    name: "campaign_settlement_level",
    sql: `
      ALTER TABLE campaigns ADD COLUMN settlement_level INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 34,
    name: "campaign_turn_marks",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_turn_marks (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        mark TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, mark)
      );
    `,
  },
  {
    version: 35,
    name: "token_turn_effects",
    sql: `
      ALTER TABLE tokens ADD COLUMN turn_effects TEXT NOT NULL DEFAULT '{}';
    `,
  },
  {
    version: 36,
    name: "campaign_shop_stock",
    sql: `
      ALTER TABLE campaigns ADD COLUMN shop_mode TEXT NOT NULL DEFAULT 'open';
      CREATE TABLE IF NOT EXISTS campaign_shop_stock (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, item_id)
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_shop_stock_campaign
        ON campaign_shop_stock(campaign_id, quantity);
    `,
  },
  {
    version: 37,
    name: "campaign_travel",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_travel (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        origin TEXT NOT NULL DEFAULT '',
        destination TEXT NOT NULL DEFAULT '',
        terrain TEXT NOT NULL DEFAULT 'normal',
        distance_miles REAL NOT NULL DEFAULT 0,
        progress_miles REAL NOT NULL DEFAULT 0,
        party_speed INTEGER NOT NULL DEFAULT 25,
        weather TEXT NOT NULL DEFAULT 'clear',
        notes TEXT NOT NULL DEFAULT '',
        watches TEXT NOT NULL DEFAULT '{}',
        activities TEXT NOT NULL DEFAULT '{}',
        days_travelled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 38,
    name: "campaign_session_zero",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_session_zero (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        pitch TEXT NOT NULL DEFAULT '',
        genre TEXT NOT NULL DEFAULT '',
        tone TEXT NOT NULL DEFAULT '',
        themes TEXT NOT NULL DEFAULT '',
        expectations TEXT NOT NULL DEFAULT '',
        house_rules TEXT NOT NULL DEFAULT '',
        content_limits TEXT NOT NULL DEFAULT '',
        safety_tools TEXT NOT NULL DEFAULT '',
        gm_notes TEXT NOT NULL DEFAULT '',
        checklist TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS campaign_safety_preferences (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lines TEXT NOT NULL DEFAULT '',
        veils TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        anonymous INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, user_id)
      );
    `,
  },
  {
    version: 39,
    name: "campaign_factions_and_npc_social",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_factions (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        goals TEXT NOT NULL DEFAULT '',
        assets TEXT NOT NULL DEFAULT '',
        attitude TEXT NOT NULL DEFAULT 'indifferent',
        reputation INTEGER NOT NULL DEFAULT 0,
        visible INTEGER NOT NULL DEFAULT 0,
        gm_notes TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_factions_campaign
        ON campaign_factions(campaign_id);
      ALTER TABLE campaign_npcs ADD COLUMN faction_id TEXT;
      ALTER TABLE campaign_npcs ADD COLUMN role TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN location TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN attitude TEXT NOT NULL DEFAULT 'indifferent';
      ALTER TABLE campaign_npcs ADD COLUMN public_description TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN secrets TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN visible INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 40,
    name: "campaign_player_notes_and_knowledge",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_player_notes (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_player_notes_owner
        ON campaign_player_notes(campaign_id, user_id, updated_at);
      CREATE TABLE IF NOT EXISTS campaign_knowledge (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        visible INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_knowledge_campaign
        ON campaign_knowledge(campaign_id, sort_order);
    `,
  },
  {
    version: 41,
    name: "campaign_travel_waypoints_and_encounters",
    sql: `
      ALTER TABLE campaign_travel ADD COLUMN waypoints TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE campaign_travel ADD COLUMN encounter_checks TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 42,
    name: "campaign_session_zero_sources_and_party_hooks",
    sql: `
      ALTER TABLE campaign_session_zero ADD COLUMN allowed_sources TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_session_zero ADD COLUMN party_goal TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_session_zero ADD COLUMN party_hooks TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 43,
    name: "campaign_chapters",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_chapters (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        level_start INTEGER NOT NULL DEFAULT 1,
        level_end INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'planned',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_chapters_campaign
        ON campaign_chapters(campaign_id, sort_order);
    `,
  },
  {
    version: 44,
    name: "campaign_merchants",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_merchants (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'open',
        stock TEXT NOT NULL DEFAULT '[]',
        active INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_merchants_campaign
        ON campaign_merchants(campaign_id, sort_order);
    `,
  },
  {
    version: 45,
    name: "loot_parcel_levels",
    sql: `
      ALTER TABLE loot_parcels ADD COLUMN level INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 46,
    name: "scene_and_chapter_visibility",
    sql: `
      ALTER TABLE scenes ADD COLUMN visible INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE campaign_chapters ADD COLUMN visible INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE campaign_chapters ADD COLUMN gm_notes TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 47,
    name: "token_monster_link",
    sql: `
      ALTER TABLE tokens ADD COLUMN monster_id TEXT;
    `,
  },
  {
    version: 48,
    name: "campaign_player_requests",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_requests (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        gm_note TEXT NOT NULL DEFAULT '',
        resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_requests_campaign
        ON campaign_requests(campaign_id, status, created_at);
    `,
  },
  {
    version: 49,
    name: "session_metadata_and_account_suspension",
    sql: `
      ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
      ALTER TABLE sessions ADD COLUMN ip TEXT NOT NULL DEFAULT '';
      ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN disabled_at INTEGER;
      ALTER TABLE users ADD COLUMN disabled_reason TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 50,
    name: "campaign_clocks",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_clocks (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        segments INTEGER NOT NULL DEFAULT 4,
        filled INTEGER NOT NULL DEFAULT 0,
        visible INTEGER NOT NULL DEFAULT 1,
        player_editable INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_clocks_campaign
        ON campaign_clocks(campaign_id, sort_order);
    `,
  },
  {
    version: 51,
    name: "campaign_free_archetype",
    sql: `
      ALTER TABLE campaigns ADD COLUMN free_archetype INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 52,
    name: "campaign_automatic_bonus_progression",
    sql: `
      ALTER TABLE campaigns ADD COLUMN automatic_bonus_progression INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 53,
    name: "campaign_hazards",
    sql: `
      ALTER TABLE campaign_npcs ADD COLUMN kind TEXT NOT NULL DEFAULT 'npc';
      ALTER TABLE campaign_npcs ADD COLUMN complexity TEXT NOT NULL DEFAULT 'complex';
      ALTER TABLE campaign_npcs ADD COLUMN trigger TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN disable_text TEXT NOT NULL DEFAULT '';
      ALTER TABLE campaign_npcs ADD COLUMN routine TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 54,
    name: "session_recurrence",
    sql: `
      ALTER TABLE campaign_sessions ADD COLUMN recurrence TEXT NOT NULL DEFAULT 'none';
    `,
  },
  {
    version: 55,
    name: "travel_day_history",
    sql: `
      ALTER TABLE campaign_travel ADD COLUMN history TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 56,
    name: "campaign_player_item_grant",
    sql: `
      ALTER TABLE campaigns ADD COLUMN player_item_grant INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 57,
    name: "scene_drawings",
    sql: `
      ALTER TABLE scenes ADD COLUMN drawings TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 58,
    name: "remove_unexposed_campaign_features",
    sql: `
      DROP TABLE IF EXISTS session_checkins;
      DROP TABLE IF EXISTS session_attendance;
      DROP TABLE IF EXISTS campaign_sessions;
      DROP TABLE IF EXISTS campaign_clocks;
      DROP TABLE IF EXISTS campaign_dashboard;
      DROP TABLE IF EXISTS loot_parcels;
      DROP TABLE IF EXISTS campaign_shop_stock;
      DROP TABLE IF EXISTS campaign_merchants;
      DROP TABLE IF EXISTS campaign_travel;
      ALTER TABLE campaigns DROP COLUMN settlement_level;
      ALTER TABLE campaigns DROP COLUMN shop_mode;
    `,
  },
  {
    version: 59,
    name: "schema_migration_checksums",
    sql: `
      ALTER TABLE schema_migrations ADD COLUMN checksum TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 60,
    name: "token_mounts",
    sql: `
      ALTER TABLE tokens ADD COLUMN mounted_on_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_tokens_mounted_on ON tokens(mounted_on_id);
    `,
  },
  {
    version: 61,
    name: "campaign_member_pointer_colors",
    sql: `
      ALTER TABLE campaign_members ADD COLUMN color TEXT NOT NULL DEFAULT '';

      WITH ranked AS (
        SELECT
          campaign_id,
          user_id,
          ROW_NUMBER() OVER (
            PARTITION BY campaign_id
            ORDER BY CASE WHEN role = 'gm' THEN 0 ELSE 1 END, joined_at, user_id
          ) - 1 AS color_index
        FROM campaign_members
      )
      UPDATE campaign_members
      SET color = COALESCE(
        (
          SELECT CASE
            WHEN ranked.color_index < 12 THEN
              CASE ranked.color_index
                WHEN 0 THEN '#8b6cf6'
                WHEN 1 THEN '#35b9a6'
                WHEN 2 THEN '#e9b23c'
                WHEN 3 THEN '#4f9cf5'
                WHEN 4 THEN '#67c96b'
                WHEN 5 THEN '#ef79b3'
                WHEN 6 THEN '#f08a3c'
                WHEN 7 THEN '#59c3e6'
                WHEN 8 THEN '#c084fc'
                WHEN 9 THEN '#a3d65c'
                WHEN 10 THEN '#ff8f70'
                WHEN 11 THEN '#f4c95d'
              END
            ELSE 'hsl(' || ((ranked.color_index * 137) % 360) || ' 72% 58%)'
          END
          FROM ranked
          WHERE ranked.campaign_id = campaign_members.campaign_id
            AND ranked.user_id = campaign_members.user_id
        ),
        '#8b6cf6'
      )
      WHERE color = '';
    `,
  },
  {
    version: 62,
    name: "campaign_session_log",
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_sessions (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        started_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        ended_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_sessions_number
        ON campaign_sessions(campaign_id, number);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_sessions_active
        ON campaign_sessions(campaign_id) WHERE status = 'active';
    `,
  },
  {
    version: 63,
    name: "retain_legacy_progression_archive",
    sql: `
      -- Legacy XP and campaign-request tables stay in place so an existing
      -- hosted database never loses historical rows during an upgrade.
      SELECT 1;
    `,
  },
  {
    version: 64,
    name: "retain_retired_archive_tables",
    sql: `
      -- Session-zero, safety, and player-note tables are export/import
      -- archive data. Keep them even though the live UI no longer uses them.
      SELECT 1;
    `,
  },
  {
    version: 65,
    name: "turn_undo_snapshots",
    sql: `
      -- One-step GM undo for the last turn/round automation. The snapshot is
      -- transient table state, so it deliberately stays out of campaign export.
      CREATE TABLE IF NOT EXISTS turn_undo (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 66,
    name: "campaign_and_scene_map_layers",
    sql: `
      -- Advanced map layers are opt-in. The campaign master switch and defaults
      -- are overridable per scene; NULL on a scene means "inherit".
      ALTER TABLE campaigns ADD COLUMN map_layers_enabled INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE campaigns ADD COLUMN map_layers TEXT NOT NULL DEFAULT '{"walls":false,"props":false,"lighting":false,"collision":false}';
      ALTER TABLE scenes ADD COLUMN map_layers TEXT;
    `,
  },
  {
    version: 67,
    name: "backfill_scene_map_layers",
    sql: `
      -- Scenes authored before the map-layer switch kept walls, props, and
      -- lighting in separate columns. Without an explicit override they would
      -- inherit the new all-off defaults and silently lose line of sight.
      -- Backfill only scenes that actually used one of those features.
      UPDATE scenes
      SET map_layers =
        '{"walls":' ||
        CASE WHEN los_enabled <> 0
               OR (walls IS NOT NULL AND walls NOT IN ('', '[]'))
             THEN 'true' ELSE 'false' END ||
        ',"props":' ||
        CASE WHEN props IS NOT NULL AND props NOT IN ('', '[]') THEN 'true' ELSE 'false' END ||
        ',"lighting":' ||
        CASE WHEN los_enabled <> 0
               OR (walls IS NOT NULL AND walls NOT IN ('', '[]'))
               OR (ambient_light IS NOT NULL AND ambient_light <> 'bright')
               OR (vision_scope IS NOT NULL AND vision_scope <> 'shared')
               OR EXISTS (
                 SELECT 1 FROM tokens t
                 WHERE t.scene_id = scenes.id
                   AND (
                     t.light_radius > 0
                     OR t.vision_radius <> 60
                     OR t.vision_mode <> 'normal'
                   )
               )
             THEN 'true' ELSE 'false' END ||
        ',"collision":' ||
        CASE WHEN wall_collision <> 0 OR prop_collision <> 0 THEN 'true' ELSE 'false' END ||
        '}'
      WHERE map_layers IS NULL
        AND (
          los_enabled <> 0
          OR wall_collision <> 0
          OR prop_collision <> 0
          OR (walls IS NOT NULL AND walls NOT IN ('', '[]'))
          OR (props IS NOT NULL AND props NOT IN ('', '[]'))
          OR (ambient_light IS NOT NULL AND ambient_light <> 'bright')
          OR (vision_scope IS NOT NULL AND vision_scope <> 'shared')
          OR EXISTS (
            SELECT 1 FROM tokens t
            WHERE t.scene_id = scenes.id
              AND (
                t.light_radius > 0
                OR t.vision_radius <> 60
                OR t.vision_mode <> 'normal'
              )
          )
        );
    `,
  },
  {
    version: 68,
    name: "expand_audio_library",
    sql: `
      -- The bundled soundtrack grows from five moods to ten. Rebuild the table
      -- so the mood CHECK accepts intense, ambush, travel, town, and caverns
      -- while preserving every pre-existing library row.
      CREATE TABLE audio_library_tracks_v2 (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mood TEXT NOT NULL CHECK (mood IN (
          'battle', 'intense', 'ambush', 'exploration', 'travel',
          'town', 'tavern', 'relaxing', 'mystery', 'caverns'
        )),
        url TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        author TEXT NOT NULL DEFAULT '',
        license TEXT NOT NULL DEFAULT 'CC0 1.0',
        source_url TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      INSERT INTO audio_library_tracks_v2
        (id, title, mood, url, mime_type, size, author, license, source_url, sort_order)
      SELECT id, title, mood, url, mime_type, size, author, license, source_url, sort_order
      FROM audio_library_tracks;

      DROP TABLE audio_library_tracks;
      ALTER TABLE audio_library_tracks_v2 RENAME TO audio_library_tracks;

      CREATE INDEX IF NOT EXISTS idx_audio_library_mood
        ON audio_library_tracks(mood, sort_order);

      -- Keep existing tracks in the library but move town and dungeon pieces
      -- to the more specific moods and group every category by sort_order.
      UPDATE audio_library_tracks SET mood = 'battle', sort_order = 10 WHERE id = 'lib:battle-theme-a';
      UPDATE audio_library_tracks SET mood = 'battle', sort_order = 20 WHERE id = 'lib:jrpg-epic-rock-battle';
      UPDATE audio_library_tracks SET mood = 'battle', sort_order = 30 WHERE id = 'lib:fighting-is-not-an-option';
      UPDATE audio_library_tracks SET mood = 'town', sort_order = 510 WHERE id = 'lib:a-new-town';
      UPDATE audio_library_tracks SET mood = 'town', sort_order = 520 WHERE id = 'lib:magic-town';
      UPDATE audio_library_tracks SET mood = 'town', sort_order = 530 WHERE id = 'lib:mystical-town';
      UPDATE audio_library_tracks SET mood = 'town', sort_order = 540 WHERE id = 'lib:town-theme-rpg';
      UPDATE audio_library_tracks SET mood = 'tavern', sort_order = 610 WHERE id = 'lib:tavern';
      UPDATE audio_library_tracks SET mood = 'tavern', sort_order = 620 WHERE id = 'lib:old-tower-inn';
      UPDATE audio_library_tracks SET mood = 'relaxing', sort_order = 710 WHERE id = 'lib:heavenly-loop';
      UPDATE audio_library_tracks SET mood = 'relaxing', sort_order = 720 WHERE id = 'lib:ambient-relaxing-loop';
      UPDATE audio_library_tracks SET mood = 'mystery', sort_order = 810 WHERE id = 'lib:whispers-in-the-fog';
      UPDATE audio_library_tracks SET mood = 'caverns', sort_order = 910 WHERE id = 'lib:dark-cavern-ambient';
      UPDATE audio_library_tracks SET mood = 'caverns', sort_order = 920 WHERE id = 'lib:dungeon-deep';

      INSERT OR IGNORE INTO audio_library_tracks
        (id, title, mood, url, mime_type, size, author, license, source_url, sort_order)
      VALUES
        ('lib:five-armies', 'Five Armies', 'battle', '/audio-library/five-armies.ogg', 'audio/ogg', 1734406, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100875', 40),
        ('lib:volatile-reaction', 'Volatile Reaction', 'battle', '/audio-library/volatile-reaction.ogg', 'audio/ogg', 1954885, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400039', 50),
        ('lib:curse-of-the-scarab', 'Curse of the Scarab', 'battle', '/audio-library/curse-of-the-scarab.ogg', 'audio/ogg', 3883673, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1600014', 60),
        ('lib:black-vortex', 'Black Vortex', 'intense', '/audio-library/black-vortex.ogg', 'audio/ogg', 1936949, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300037', 110),
        ('lib:the-escalation', 'The Escalation', 'intense', '/audio-library/the-escalation.ogg', 'audio/ogg', 3809025, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400041', 120),
        ('lib:juggernaut', 'Juggernaut', 'intense', '/audio-library/juggernaut.ogg', 'audio/ogg', 2658773, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/juggernaut/', 130),
        ('lib:gates-of-glory', 'Gates of Glory', 'intense', '/audio-library/gates-of-glory.ogg', 'audio/ogg', 1750931, 'Alexander Nakarada', 'CC BY 4.0', 'https://creatorchords.com/music/gates-of-glory/', 140),
        ('lib:ambush', 'Ambush', 'ambush', '/audio-library/ambush.ogg', 'audio/ogg', 368108, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100334', 210),
        ('lib:sneaky-snitch', 'Sneaky Snitch', 'ambush', '/audio-library/sneaky-snitch.ogg', 'audio/ogg', 1522977, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100772', 220),
        ('lib:interloper', 'Interloper', 'ambush', '/audio-library/interloper.ogg', 'audio/ogg', 2568430, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100401', 230),
        ('lib:tension', 'Tension', 'ambush', '/audio-library/tension.ogg', 'audio/ogg', 1943241, 'Alexander Nakarada', 'CC BY 4.0', 'https://creatorchords.com/music/tension/', 240),
        ('lib:call-to-adventure', 'Call to Adventure', 'exploration', '/audio-library/call-to-adventure.ogg', 'audio/ogg', 2767816, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300022', 310),
        ('lib:lord-of-the-land', 'Lord of the Land', 'exploration', '/audio-library/lord-of-the-land.ogg', 'audio/ogg', 2065955, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400022', 320),
        ('lib:into-the-wilds', 'Into The Wilds', 'exploration', '/audio-library/into-the-wilds.ogg', 'audio/ogg', 2745750, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/into-the-wilds/', 330),
        ('lib:titan', 'Titan', 'exploration', '/audio-library/titan.ogg', 'audio/ogg', 2003425, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/titan/', 340),
        ('lib:achaidh-cheide', 'Achaidh Cheide', 'travel', '/audio-library/achaidh-cheide.ogg', 'audio/ogg', 1457054, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100340', 410),
        ('lib:skye-cuillin', 'Skye Cuillin', 'travel', '/audio-library/skye-cuillin.ogg', 'audio/ogg', 2046240, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100346', 420),
        ('lib:morning', 'Morning', 'travel', '/audio-library/morning.ogg', 'audio/ogg', 1591534, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2300003', 430),
        ('lib:adventure', 'Adventure', 'travel', '/audio-library/adventure.ogg', 'audio/ogg', 3029932, 'Alexander Nakarada', 'CC BY 4.0', 'https://creatorchords.com/music/adventure/', 440),
        ('lib:the-legend-of-kvothe', 'The Legend of Kvothe', 'travel', '/audio-library/the-legend-of-kvothe.ogg', 'audio/ogg', 3893540, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/the-legend-of-kvothe/', 450),
        ('lib:thatched-villagers', 'Thatched Villagers', 'town', '/audio-library/thatched-villagers.ogg', 'audio/ogg', 2928378, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100720', 550),
        ('lib:minstrel-guild', 'Minstrel Guild', 'town', '/audio-library/minstrel-guild.ogg', 'audio/ogg', 2284695, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1200098', 560),
        ('lib:mystery-bazaar', 'Mystery Bazaar', 'town', '/audio-library/mystery-bazaar.ogg', 'audio/ogg', 1867084, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700005', 570),
        ('lib:market-day', 'Market Day', 'town', '/audio-library/market-day.ogg', 'audio/ogg', 1642522, 'RandomMind', 'CC0 1.0', 'https://opengameart.org/content/medieval-market-day', 580),
        ('lib:fiddles-mcginty', 'Fiddles McGinty', 'tavern', '/audio-library/fiddles-mcginty.ogg', 'audio/ogg', 2353735, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400051', 630),
        ('lib:the-britons', 'The Britons', 'tavern', '/audio-library/the-britons.ogg', 'audio/ogg', 3401020, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2600004', 640),
        ('lib:lively-tavern', 'Lively Tavern', 'tavern', '/audio-library/lively-tavern.ogg', 'audio/ogg', 2583318, 'Alexander Nakarada', 'CC BY 4.0', 'https://creatorchords.com/music/lively-tavern/', 650),
        ('lib:honour-among-thieves', 'Honour Among Thieves', 'tavern', '/audio-library/honour-among-thieves.ogg', 'audio/ogg', 2828775, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/honour-among-thieves/', 660),
        ('lib:minstrel-dance', 'Minstrel Dance', 'tavern', '/audio-library/minstrel-dance.ogg', 'audio/ogg', 1496749, 'RandomMind', 'CC0 1.0', 'https://opengameart.org/content/medieval-minstrel-dance', 670),
        ('lib:eternal-hope', 'Eternal Hope', 'relaxing', '/audio-library/eternal-hope.ogg', 'audio/ogg', 2612718, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100238', 730),
        ('lib:this-too-shall-pass', 'This Too Shall Pass', 'relaxing', '/audio-library/this-too-shall-pass.ogg', 'audio/ogg', 4895282, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/this-too-shall-pass/', 740),
        ('lib:harvest-season', 'Harvest Season', 'relaxing', '/audio-library/harvest-season.ogg', 'audio/ogg', 2304058, 'RandomMind', 'CC0 1.0', 'https://opengameart.org/content/medieval-harvest-season', 750),
        ('lib:oppressive-gloom', 'Oppressive Gloom', 'mystery', '/audio-library/oppressive-gloom.ogg', 'audio/ogg', 2179503, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100885', 820),
        ('lib:gathering-darkness', 'Gathering Darkness', 'mystery', '/audio-library/gathering-darkness.ogg', 'audio/ogg', 2769790, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100849', 830),
        ('lib:the-long-dark', 'The Long Dark', 'mystery', '/audio-library/the-long-dark.ogg', 'audio/ogg', 4565637, 'Scott Buckley', 'CC BY 4.0', 'https://www.scottbuckley.com.au/library/the-long-dark/', 840),
        ('lib:dungeons-and-dragons', 'Dungeons and Dragons', 'mystery', '/audio-library/dungeons-and-dragons.ogg', 'audio/ogg', 3516937, 'Alexander Nakarada', 'CC BY 4.0', 'https://creatorchords.com/music/dungeons-and-dragons/', 850),
        ('lib:ossuary-1-a-beginning', 'Ossuary 1 - A Beginning', 'caverns', '/audio-library/ossuary-1-a-beginning.ogg', 'audio/ogg', 1931409, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1500043', 930),
        ('lib:ossuary-6-air', 'Ossuary 6 - Air', 'caverns', '/audio-library/ossuary-6-air.ogg', 'audio/ogg', 2503822, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1500048', 940),
        ('lib:chee-zee-caves-v2', 'Chee Zee Caves V2', 'caverns', '/audio-library/chee-zee-caves-v2.ogg', 'audio/ogg', 2835452, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100853', 950),
        ('lib:drums-of-the-deep', 'Drums of the Deep', 'caverns', '/audio-library/drums-of-the-deep.ogg', 'audio/ogg', 1746420, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400021', 960),
        ('lib:the-descent', 'The Descent', 'caverns', '/audio-library/the-descent.ogg', 'audio/ogg', 2128293, 'Kevin MacLeod', 'CC BY 4.0', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1200094', 970);
    `,
  },
  {
    version: 69,
    name: "scene_lights",
    sql: `
      -- Universal VTT (and authored) maps can carry scene-level point lights.
      -- Stored as a JSON array; older scenes default to no map lights.
      ALTER TABLE scenes ADD COLUMN lights TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 70,
    name: "session_schedule",
    sql: `
      -- Next-session planning and member RSVPs stay separate from the session
      -- log so scheduling can be cleared or edited without touching history.
      CREATE TABLE IF NOT EXISTS campaign_schedule (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        next_session_at INTEGER,
        duration_minutes INTEGER NOT NULL DEFAULT 180,
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE TABLE IF NOT EXISTS campaign_schedule_rsvps (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('yes', 'maybe', 'no')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_schedule_rsvps_campaign
        ON campaign_schedule_rsvps(campaign_id);
    `,
  },
  {
    version: 71,
    name: "companion_tokens",
    sql: `
      -- A table token may represent a companion workspace entry. The token
      -- keeps its own HP/AC snapshot and is linked by id for placement/sync.
      ALTER TABLE tokens ADD COLUMN companion_id TEXT;
    `,
  },
  {
    version: 72,
    name: "account_recovery_email",
    sql: `ALTER TABLE users ADD COLUMN recovery_email TEXT;`,
  },
  {
    version: 73,
    name: "campaign_source_packs",
    sql: `ALTER TABLE campaigns ADD COLUMN source_packs TEXT NOT NULL DEFAULT '[]';`,
  },
  {
    version: 74,
    name: "necromancer_thrall_tokens",
    sql: `ALTER TABLE tokens ADD COLUMN thrall TEXT;`,
  },
  {
    version: 75,
    name: "spell_summon_tokens",
    sql: `ALTER TABLE tokens ADD COLUMN summon TEXT;
          CREATE INDEX IF NOT EXISTS tokens_summon ON tokens(summon) WHERE summon IS NOT NULL;`,
  },
  {
    version: 76,
    name: "token_gm_notes",
    // Private GM notes on a map token; never sent to player sockets.
    sql: `ALTER TABLE tokens ADD COLUMN gm_notes TEXT NOT NULL DEFAULT '';`,
  },
  {
    version: 77,
    name: "encounter_hazards",
    // Compendium hazards in the encounter builder; complexity drives hazard XP.
    sql: `ALTER TABLE encounter_combatants ADD COLUMN hazard_id TEXT;
          ALTER TABLE encounter_combatants ADD COLUMN hazard_complexity TEXT;`,
  },
];

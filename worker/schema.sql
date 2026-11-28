-- ==============================================================================
-- Recall Flashcards - Cloudflare D1 Relational SQLite Schema
-- Strictly partitioned by user_id to enforce single-user & multi-user data isolation.
-- ==============================================================================

-- 1. User Sessions
CREATE TABLE IF NOT EXISTS user_sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions(expires_at);

-- 2. User Metadata & Tokens (e.g. Google Drive refresh token for cron backups)
CREATE TABLE IF NOT EXISTS user_meta (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, key)
);
CREATE INDEX IF NOT EXISTS idx_user_meta_user_key ON user_meta(user_id, key);

-- 3. Folders / Courses (keyed by user_id, id)
CREATE TABLE IF NOT EXISTS folders (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    name_updated_at TEXT NOT NULL,
    description TEXT,
    color TEXT,
    settings_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_folders_user_updated ON folders(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_folders_user_synced ON folders(user_id, synced_at);

-- 4. Decks (keyed by user_id, id)
CREATE TABLE IF NOT EXISTS decks (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    folder_id TEXT,
    folder_id_updated_at TEXT,
    name TEXT NOT NULL,
    name_updated_at TEXT NOT NULL,
    title TEXT,
    description TEXT,
    settings_json TEXT NOT NULL,
    match_scores_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_decks_user_updated ON decks(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_decks_user_synced ON decks(user_id, synced_at);
CREATE INDEX IF NOT EXISTS idx_decks_user_folder ON decks(user_id, folder_id);

-- 5. Flashcards (keyed by user_id, id)
CREATE TABLE IF NOT EXISTS cards (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    deck_id TEXT NOT NULL,
    front TEXT NOT NULL,
    back TEXT NOT NULL,
    tags_json TEXT,
    image_url TEXT,
    answer_image_url TEXT,
    question_image_url TEXT,
    content_updated_at TEXT NOT NULL,
    starred INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    flags_updated_at TEXT NOT NULL,
    test_misses INTEGER NOT NULL DEFAULT 0,
    game_misses INTEGER NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    interval INTEGER NOT NULL DEFAULT 0,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    due_date TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'new',
    step INTEGER,
    due_at INTEGER,
    relearning INTEGER DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    last_reviewed INTEGER,
    reset_at INTEGER,
    last_replayed_review_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    fsrs_json TEXT,
    sm2_json TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_cards_user_updated ON cards(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_cards_user_synced ON cards(user_id, synced_at);
CREATE INDEX IF NOT EXISTS idx_cards_user_deck ON cards(user_id, deck_id);

-- 6. Review Logs (APPEND-ONLY, IMMUTABLE)
-- Keyed by user_id, id: duplicate submissions are ignored, historical entries are never deleted.
CREATE TABLE IF NOT EXISTS review_logs (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    card_id TEXT NOT NULL,
    reviewed_at INTEGER NOT NULL,
    rating INTEGER NOT NULL,
    interval INTEGER NOT NULL,
    ease_factor REAL NOT NULL,
    state_before TEXT NOT NULL,
    hlc TEXT NOT NULL,
    synced_at TEXT,
    stability REAL,
    difficulty REAL,
    scheduled_days REAL,
    scheduler TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_hlc ON review_logs(user_id, hlc);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_synced ON review_logs(user_id, synced_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_card ON review_logs(user_id, card_id);

-- 7. Daily Activity & Streaks (keyed by user_id, day)
CREATE TABLE IF NOT EXISTS stats (
    user_id TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS idx_stats_user_day ON stats(user_id, day);
CREATE INDEX IF NOT EXISTS idx_stats_user_updated ON stats(user_id, updated_at);

-- 8. Tasks (To-Do List + Wednesday Roundup Import)
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT,
    space TEXT NOT NULL DEFAULT 'uni',
    done INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    completed_day TEXT,
    due_date TEXT,
    due_time TEXT,
    reminder_minutes_before INTEGER,
    recurrence_json TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    effort TEXT NOT NULL DEFAULT 'quick',
    estimated_minutes INTEGER,
    subtasks_json TEXT,
    linked_deck_id TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    source_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    focused_minutes INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_user_source_id ON tasks(user_id, source_id) WHERE source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_user_updated ON tasks(user_id, updated_at);

-- 9. Work Shifts (Code Ninjas calendar blocks)
CREATE TABLE IF NOT EXISTS work_shifts (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    date TEXT,
    days_of_week_json TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    notes TEXT,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_work_shifts_user_updated ON work_shifts(user_id, updated_at);

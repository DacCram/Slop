-- ==============================================================================
-- Slopnotes - Dedicated Cloudflare D1 Relational SQLite Schema (slopnotes-db)
-- Completely isolated from Slopcards (recall-db).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS user_sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS user_meta (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS notebooks (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notes_notebooks_synced ON notebooks(user_id, synced_at);

CREATE TABLE IF NOT EXISTS sections (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    notebook_id TEXT NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notes_sections_synced ON sections(user_id, synced_at);

CREATE TABLE IF NOT EXISTS pages (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    section_id TEXT NOT NULL,
    notebook_id TEXT NOT NULL,
    title TEXT NOT NULL,
    ocr_text TEXT NOT NULL DEFAULT '',
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notes_pages_synced ON pages(user_id, synced_at);

CREATE TABLE IF NOT EXISTS templates (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    synced_at TEXT,
    PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notes_templates_synced ON templates(user_id, synced_at);

CREATE TABLE IF NOT EXISTS stats (
    user_id TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS idx_notes_stats_updated ON stats(user_id, updated_at);

CREATE TABLE IF NOT EXISTS blobs (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    chunk_count INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS blob_chunks (
    user_id TEXT NOT NULL,
    blob_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    data_b64 TEXT NOT NULL,
    PRIMARY KEY (user_id, blob_id, chunk_index)
);

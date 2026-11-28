-- ==============================================================================
-- Migration 0001: Additive composite indexes for monotonic sync-pull cursors
-- Section 4 Step 2:
--   cards(user_id, updated_at)
--   decks(user_id, updated_at)
--   folders(user_id, updated_at)
--   review_logs(user_id, hlc)
--   user_meta(user_id, key)
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_cards_user_updated ON cards(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_decks_user_updated ON decks(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_folders_user_updated ON folders(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_hlc ON review_logs(user_id, hlc);
CREATE INDEX IF NOT EXISTS idx_user_meta_user_key ON user_meta(user_id, key);

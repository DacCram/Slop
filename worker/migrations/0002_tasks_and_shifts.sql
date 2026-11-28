-- ==============================================================================
-- Migration 0002: Tasks & Work Shifts (To-Do List + Weekly Roundup Import)
-- ==============================================================================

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

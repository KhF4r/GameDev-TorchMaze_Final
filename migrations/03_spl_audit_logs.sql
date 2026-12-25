CREATE TABLE IF NOT EXISTS spl_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    puzzle_code TEXT NOT NULL,
    submitted_result TEXT NOT NULL,
    is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    room INTEGER NOT NULL CHECK (room BETWEEN 1 AND 6),
    attempt_id TEXT NOT NULL CHECK (length(attempt_id) BETWEEN 1 AND 128),
    reported_correct INTEGER NOT NULL CHECK (reported_correct IN (0, 1)),
    UNIQUE (user_id, attempt_id)
);

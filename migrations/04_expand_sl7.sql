-- Perluas batas sub-level (1..7), terminal (1..9), dan status tamat tanpa kehilangan save lama.
CREATE TABLE player_saves_new (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    current_level INTEGER NOT NULL DEFAULT 1 CHECK (current_level BETWEEN 1 AND 7),
    unlocked_level INTEGER NOT NULL DEFAULT 1 CHECK (unlocked_level BETWEEN 1 AND 7),
    pos_x REAL NOT NULL DEFAULT 48.0,
    pos_y REAL NOT NULL DEFAULT 48.0,
    hp INTEGER NOT NULL DEFAULT 100 CHECK (hp BETWEEN 0 AND 100),
    battery REAL NOT NULL DEFAULT 100.0,
    has_melee INTEGER NOT NULL DEFAULT 0 CHECK (has_melee IN (0, 1)),
    has_handgun INTEGER NOT NULL DEFAULT 0 CHECK (has_handgun IN (0, 1)),
    ammo INTEGER NOT NULL DEFAULT 0,
    active_weapon INTEGER NOT NULL DEFAULT 0 CHECK (active_weapon IN (0, 1)),
    audio_log_sl3 INTEGER NOT NULL DEFAULT 0 CHECK (audio_log_sl3 IN (0, 1)),
    spotted_count INTEGER NOT NULL DEFAULT 0,
    puzzle_t01_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t01_done IN (0, 1)),
    puzzle_t03_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t03_done IN (0, 1)),
    puzzle_t04_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t04_done IN (0, 1)),
    puzzle_t05_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t05_done IN (0, 1)),
    puzzle_t07_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t07_done IN (0, 1)),
    puzzle_t11_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t11_done IN (0, 1)),
    puzzle_t01_sl4_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t01_sl4_done IN (0, 1)),
    puzzle_t03_sl5_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t03_sl5_done IN (0, 1)),
    puzzle_t04_sl6_done INTEGER NOT NULL DEFAULT 0 CHECK (puzzle_t04_sl6_done IN (0, 1)),
    game_won INTEGER NOT NULL DEFAULT 0 CHECK (game_won IN (0, 1)),
    defeated_enemies_json TEXT NOT NULL DEFAULT '[]',
    collected_items_json TEXT NOT NULL DEFAULT '[]'
);

INSERT INTO player_saves_new (
    user_id, updated_at, current_level, unlocked_level, pos_x, pos_y, hp, battery,
    has_melee, has_handgun, ammo, active_weapon, audio_log_sl3, spotted_count,
    puzzle_t01_done, puzzle_t03_done, puzzle_t04_done,
    puzzle_t05_done, puzzle_t07_done, puzzle_t11_done,
    defeated_enemies_json, collected_items_json
)
SELECT
    user_id, updated_at, current_level, unlocked_level, pos_x, pos_y, hp, battery,
    has_melee, has_handgun, ammo, active_weapon, audio_log_sl3, spotted_count,
    puzzle_t01_done, puzzle_t03_done, puzzle_t04_done,
    puzzle_t05_done, puzzle_t07_done, puzzle_t11_done,
    defeated_enemies_json, collected_items_json
FROM player_saves;

DROP TABLE player_saves;
ALTER TABLE player_saves_new RENAME TO player_saves;

CREATE TABLE spl_audit_logs_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    puzzle_code TEXT NOT NULL,
    submitted_result TEXT NOT NULL,
    is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    room INTEGER NOT NULL CHECK (room BETWEEN 1 AND 9),
    attempt_id TEXT NOT NULL CHECK (length(attempt_id) BETWEEN 1 AND 128),
    reported_correct INTEGER NOT NULL CHECK (reported_correct IN (0, 1)),
    UNIQUE (user_id, attempt_id)
);

INSERT INTO spl_audit_logs_new (
    id, user_id, puzzle_code, submitted_result, is_correct, created_at, room, attempt_id, reported_correct
)
SELECT
    id, user_id, puzzle_code, submitted_result, is_correct, created_at, room, attempt_id, reported_correct
FROM spl_audit_logs;

DROP TABLE spl_audit_logs;
ALTER TABLE spl_audit_logs_new RENAME TO spl_audit_logs;

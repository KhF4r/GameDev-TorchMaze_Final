mod lab;

use argon2::{
    password_hash::{
        Error as PasswordError, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
    },
    Argon2,
};
use axum::{
    extract::State,
    http::{header, HeaderMap, HeaderValue, StatusCode},
    routing::{get, post},
    Json, Router,
};
use lab::{audit_logs, clear_audit_logs, lab_attempt};
use rand_core::{OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use tower_http::services::ServeDir;

const SESSION_COOKIE: &str = "torch_maze_session";
const SESSION_TTL: Duration = Duration::from_secs(8 * 60 * 60);

type ApiError = (StatusCode, Json<ErrorResponse>);

struct AppState {
    db: Mutex<Connection>,
    sessions: Mutex<HashMap<String, Session>>,
    auth_slots: Semaphore,
}

struct Session {
    user_id: i64,
    expires_at: Instant,
}

#[derive(Deserialize)]
struct Credentials {
    username: String,
    password: String,
}

#[derive(Debug, Serialize)]
struct ErrorResponse {
    error: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct PlayerState {
    pub current_level: u8,
    pub unlocked_level: u8,
    pub pos_x: f32,
    pub pos_y: f32,
    pub hp: i32,
    pub battery: f32,
    pub has_melee: bool,
    pub has_handgun: bool,
    pub ammo: i32,
    pub active_weapon: u8,
    pub audio_log_sl3: bool,
    pub spotted_count: u32,
    pub puzzles_done: [bool; 9],
    pub game_won: bool,
    pub defeated_enemies: Vec<String>,
    pub collected_items: Vec<String>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Serialize)]
struct StateResponse {
    state: PlayerState,
}

fn api_error(status: StatusCode, error: &'static str) -> ApiError {
    (status, Json(ErrorResponse { error }))
}

fn internal_error(error: impl std::fmt::Display) -> ApiError {
    eprintln!("{error}");
    api_error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Terjadi kesalahan server.",
    )
}

fn lock<T>(mutex: &Mutex<T>) -> Result<MutexGuard<'_, T>, ApiError> {
    mutex.lock().map_err(internal_error)
}

fn migrate_schema(conn: &mut Connection) -> rusqlite::Result<()> {
    conn.pragma_update(None, "foreign_keys", true)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );",
    )?;
    for (name, sql) in [
        ("01_init.sql", include_str!("../../migrations/01_init.sql")),
        (
            "02_torch_maze_state.sql",
            include_str!("../../migrations/02_torch_maze_state.sql"),
        ),
        (
            "03_spl_audit_logs.sql",
            include_str!("../../migrations/03_spl_audit_logs.sql"),
        ),
        (
            "04_expand_sl7.sql",
            include_str!("../../migrations/04_expand_sl7.sql"),
        ),
    ] {
        let applied = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE name = ?1)",
            [name],
            |row| row.get::<_, bool>(0),
        )?;
        if !applied {
            tx.execute_batch(sql)?;
            tx.execute("INSERT INTO schema_migrations (name) VALUES (?1)", [name])?;
        }
    }
    tx.commit()
}

#[tokio::main]
async fn main() {
    let server_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let db_path = server_dir.join("game.db");
    let public_dir = server_dir.join("../public");
    let port = std::env::var("TORCH_MAZE_PORT").map_or(43110, |value| {
        value
            .parse::<u16>()
            .expect("TORCH_MAZE_PORT harus berupa nomor port")
    });
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port))
        .await
        .expect("Gagal membuka port");
    let port = listener.local_addr().unwrap().port();
    let mut conn = Connection::open(&db_path).expect("Gagal membuka game.db");
    migrate_schema(&mut conn).expect("Gagal menjalankan migrasi SQLite");

    let app = Router::new()
        .route("/api/login", post(login_or_register).get(current_state))
        .route("/api/save", post(save_state))
        .route("/api/reset-save", post(reset_save))
        .route("/api/dev/save", post(dev_save_state))
        .route("/api/lab", post(lab_attempt))
        .route("/api/audit-logs", get(audit_logs).delete(clear_audit_logs))
        .fallback_service(ServeDir::new(&public_dir))
        .with_state(Arc::new(AppState {
            db: Mutex::new(conn),
            sessions: Mutex::new(HashMap::new()),
            auth_slots: Semaphore::new(2),
        }));

    println!("Database SQLite: {}", db_path.display());
    println!("Folder statis: {}", public_dir.display());
    println!("Torch Maze berjalan di http://localhost:{port}");
    axum::serve(listener, app).await.unwrap();
}

fn session_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|cookies| cookies.split(';'))
        .filter_map(|cookie| cookie.trim().split_once('='))
        .find_map(|(name, value)| (name == SESSION_COOKIE).then_some(value))
}

fn session_user(state: &AppState, headers: &HeaderMap) -> Result<i64, ApiError> {
    let sessions = lock(&state.sessions)?;
    session_token(headers)
        .and_then(|token| sessions.get(token))
        .filter(|session| session.expires_at > Instant::now())
        .map(|session| session.user_id)
        .ok_or_else(|| {
            api_error(
                StatusCode::UNAUTHORIZED,
                "Sesi berakhir. Silakan login kembali.",
            )
        })
}

fn find_user(conn: &Connection, username: &str) -> rusqlite::Result<Option<(i64, String)>> {
    conn.query_row(
        "SELECT id, password_hash FROM users WHERE username = ?1",
        [username],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
}

fn read_state(conn: &Connection, user_id: i64) -> rusqlite::Result<PlayerState> {
    conn.query_row(
        "SELECT current_level, unlocked_level, pos_x, pos_y, hp, battery,
                has_melee, has_handgun, ammo, active_weapon, audio_log_sl3, spotted_count,
                puzzle_t01_done, puzzle_t03_done, puzzle_t04_done,
                puzzle_t05_done, puzzle_t07_done, puzzle_t11_done,
                puzzle_t01_sl4_done, puzzle_t03_sl5_done, puzzle_t04_sl6_done,
                game_won, defeated_enemies_json, collected_items_json, updated_at
         FROM player_saves WHERE user_id = ?1",
        [user_id],
        |row| {
            let defeated_json: String = row.get(22)?;
            let collected_json: String = row.get(23)?;
            Ok(PlayerState {
                current_level: row.get::<_, i64>(0)? as u8,
                unlocked_level: row.get::<_, i64>(1)? as u8,
                pos_x: row.get::<_, f64>(2)? as f32,
                pos_y: row.get::<_, f64>(3)? as f32,
                hp: row.get(4)?,
                battery: row.get::<_, f64>(5)? as f32,
                has_melee: row.get(6)?,
                has_handgun: row.get(7)?,
                ammo: row.get(8)?,
                active_weapon: row.get::<_, i64>(9)? as u8,
                audio_log_sl3: row.get(10)?,
                spotted_count: row.get::<_, i64>(11)? as u32,
                puzzles_done: [
                    row.get(12)?,
                    row.get(13)?,
                    row.get(14)?,
                    row.get(15)?,
                    row.get(16)?,
                    row.get(17)?,
                    row.get(18)?,
                    row.get(19)?,
                    row.get(20)?,
                ],
                game_won: row.get(21)?,
                defeated_enemies: serde_json::from_str(&defeated_json).unwrap_or_default(),
                collected_items: serde_json::from_str(&collected_json).unwrap_or_default(),
                updated_at: row.get(24)?,
            })
        },
    )
}

fn authenticate(db: &Mutex<Connection>, req: Credentials) -> Result<(i64, StateResponse), ApiError> {
    let username = req.username.trim();
    let existing = {
        let conn = lock(db)?;
        find_user(&conn, username).map_err(internal_error)?
    };
    let (user_id, stored_hash) = match existing {
        Some(user) => user,
        None => {
            let salt = SaltString::generate(&mut OsRng);
            let hash = Argon2::default()
                .hash_password(req.password.as_bytes(), &salt)
                .map_err(internal_error)?
                .to_string();
            let conn = lock(db)?;
            conn.execute(
                "INSERT INTO users (username, password_hash) VALUES (?1, ?2)
                 ON CONFLICT (username) DO NOTHING",
                params![username, hash],
            )
            .map_err(internal_error)?;
            find_user(&conn, username)
                .map_err(internal_error)?
                .ok_or_else(|| internal_error("Akun tidak ditemukan setelah registrasi"))?
        }
    };
    let parsed_hash = PasswordHash::new(&stored_hash).map_err(internal_error)?;
    match Argon2::default().verify_password(req.password.as_bytes(), &parsed_hash) {
        Ok(()) => (),
        Err(PasswordError::Password) => {
            return Err(api_error(
                StatusCode::UNAUTHORIZED,
                "Kata sandi untuk akun ini salah.",
            ));
        }
        Err(error) => return Err(internal_error(error)),
    }

    let mut conn = lock(db)?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(internal_error)?;
    tx.execute(
        "INSERT INTO player_saves (user_id) VALUES (?1) ON CONFLICT (user_id) DO NOTHING",
        [user_id],
    )
    .map_err(internal_error)?;
    let state = read_state(&tx, user_id).map_err(internal_error)?;
    tx.commit().map_err(internal_error)?;
    Ok((user_id, StateResponse { state }))
}

async fn login_or_register(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<Credentials>,
) -> Result<(HeaderMap, Json<StateResponse>), ApiError> {
    if req.username.trim().is_empty() || req.password.is_empty() {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Nama pengguna dan kata sandi wajib diisi.",
        ));
    }
    let auth_state = Arc::clone(&state);
    let (user_id, response) = tokio::task::spawn_blocking(move || {
        let _permit = auth_state.auth_slots.try_acquire().map_err(|_| {
            api_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "Server sedang sibuk. Coba login lagi.",
            )
        })?;
        authenticate(&auth_state.db, req)
    })
    .await
    .map_err(internal_error)??;

    let mut random = [0; 32];
    OsRng.try_fill_bytes(&mut random).map_err(internal_error)?;
    let token = SaltString::encode_b64(&random)
        .map_err(internal_error)?
        .to_string();
    let cookie = format!(
        "{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}",
        SESSION_TTL.as_secs(),
    );
    let mut response_headers = HeaderMap::new();
    response_headers.insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).map_err(internal_error)?,
    );
    response_headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));

    let mut sessions = lock(&state.sessions)?;
    let now = Instant::now();
    sessions.retain(|_, session| session.expires_at > now);
    if let Some(previous) = session_token(&headers) {
        sessions.remove(previous);
    }
    sessions.insert(
        token,
        Session {
            user_id,
            expires_at: now + SESSION_TTL,
        },
    );
    Ok((response_headers, Json(response)))
}

async fn current_state(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<([(header::HeaderName, &'static str); 1], Json<StateResponse>), ApiError> {
    let user_id = session_user(&state, &headers)?;
    let data = tokio::task::spawn_blocking(move || {
        let conn = lock(&state.db)?;
        read_state(&conn, user_id)
            .map(|state| StateResponse { state })
            .map_err(internal_error)
    })
    .await
    .map_err(internal_error)??;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(data)))
}

async fn save_state(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<PlayerState>,
) -> Result<Json<StateResponse>, ApiError> {
    let user_id = session_user(&state, &headers)?;
    if !(1..=7).contains(&req.current_level)
        || req.defeated_enemies.len() > 64
        || req.collected_items.len() > 128
    {
        return Err(api_error(StatusCode::BAD_REQUEST, "Data save tidak valid."));
    }
    tokio::task::spawn_blocking(move || {
        let mut conn = lock(&state.db)?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(internal_error)?;
        let current = read_state(&tx, user_id).map_err(internal_error)?;
        // Pastikan flag puzzle & unlocked_level tidak dapat diturunkan atau dipalsukan dari client.
        let safe_level = req.current_level.min(current.unlocked_level);
        let defeated_json = serde_json::to_string(&req.defeated_enemies).map_err(internal_error)?;
        let collected_json = serde_json::to_string(&req.collected_items).map_err(internal_error)?;
        tx.execute(
            "UPDATE player_saves SET
                current_level = ?1,
                pos_x = ?2,
                pos_y = ?3,
                hp = ?4,
                battery = ?5,
                has_melee = ?6,
                has_handgun = ?7,
                ammo = ?8,
                active_weapon = ?9,
                audio_log_sl3 = MAX(audio_log_sl3, ?10),
                spotted_count = MAX(spotted_count, ?11),
                game_won = MAX(game_won, ?12),
                defeated_enemies_json = ?13,
                collected_items_json = ?14,
                updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?15",
            params![
                safe_level,
                req.pos_x,
                req.pos_y,
                req.hp.clamp(0, 100),
                req.battery.clamp(0.0, 100.0),
                req.has_melee,
                req.has_handgun,
                req.ammo.max(0),
                req.active_weapon.min(1),
                req.audio_log_sl3,
                req.spotted_count,
                req.game_won,
                defeated_json,
                collected_json,
                user_id
            ],
        )
        .map_err(internal_error)?;
        let updated = read_state(&tx, user_id).map_err(internal_error)?;
        tx.commit().map_err(internal_error)?;
        Ok(StateResponse { state: updated })
    })
    .await
    .map_err(internal_error)?
    .map(Json)
}

async fn reset_save(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<StateResponse>, ApiError> {
    let user_id = session_user(&state, &headers)?;
    tokio::task::spawn_blocking(move || {
        let mut conn = lock(&state.db)?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(internal_error)?;
        tx.execute("DELETE FROM player_saves WHERE user_id = ?1", [user_id])
            .map_err(internal_error)?;
        tx.execute("INSERT INTO player_saves (user_id) VALUES (?1)", [user_id])
            .map_err(internal_error)?;
        let updated = read_state(&tx, user_id).map_err(internal_error)?;
        tx.commit().map_err(internal_error)?;
        Ok(StateResponse { state: updated })
    })
    .await
    .map_err(internal_error)?
    .map(Json)
}

async fn dev_save_state(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<PlayerState>,
) -> Result<Json<StateResponse>, ApiError> {
    let user_id = session_user(&state, &headers)?;
    if !(1..=7).contains(&req.current_level)
        || !(1..=7).contains(&req.unlocked_level)
        || req.defeated_enemies.len() > 64
        || req.collected_items.len() > 128
    {
        return Err(api_error(StatusCode::BAD_REQUEST, "Data dev save tidak valid."));
    }
    tokio::task::spawn_blocking(move || {
        let mut conn = lock(&state.db)?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(internal_error)?;
        let defeated_json = serde_json::to_string(&req.defeated_enemies).map_err(internal_error)?;
        let collected_json = serde_json::to_string(&req.collected_items).map_err(internal_error)?;
        tx.execute(
            "UPDATE player_saves SET
                current_level = ?1,
                unlocked_level = ?2,
                pos_x = ?3,
                pos_y = ?4,
                hp = ?5,
                battery = ?6,
                has_melee = ?7,
                has_handgun = ?8,
                ammo = ?9,
                active_weapon = ?10,
                audio_log_sl3 = ?11,
                spotted_count = ?12,
                puzzle_t01_done = ?13,
                puzzle_t03_done = ?14,
                puzzle_t04_done = ?15,
                puzzle_t05_done = ?16,
                puzzle_t07_done = ?17,
                puzzle_t11_done = ?18,
                puzzle_t01_sl4_done = ?19,
                puzzle_t03_sl5_done = ?20,
                puzzle_t04_sl6_done = ?21,
                game_won = ?22,
                defeated_enemies_json = ?23,
                collected_items_json = ?24,
                updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?25",
            params![
                req.current_level,
                req.unlocked_level.max(req.current_level),
                req.pos_x,
                req.pos_y,
                req.hp.clamp(0, 100),
                req.battery.clamp(0.0, 100.0),
                req.has_melee,
                req.has_handgun,
                req.ammo.max(0),
                req.active_weapon.min(1),
                req.audio_log_sl3,
                req.spotted_count,
                req.puzzles_done[0],
                req.puzzles_done[1],
                req.puzzles_done[2],
                req.puzzles_done[3],
                req.puzzles_done[4],
                req.puzzles_done[5],
                req.puzzles_done[6],
                req.puzzles_done[7],
                req.puzzles_done[8],
                req.game_won,
                defeated_json,
                collected_json,
                user_id
            ],
        )
        .map_err(internal_error)?;
        let updated = read_state(&tx, user_id).map_err(internal_error)?;
        tx.commit().map_err(internal_error)?;
        Ok(StateResponse { state: updated })
    })
    .await
    .map_err(internal_error)?
    .map(Json)
}

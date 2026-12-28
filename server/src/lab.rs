use super::*;

#[derive(Debug, Serialize)]
pub(super) struct AuditLogEntry {
    id: i64,
    room: u8,
    puzzle_code: String,
    attempt_id: String,
    submitted_result: String,
    reported_correct: bool,
    is_correct: bool,
    created_at: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct LabAttempt {
    room: u8,
    attempt_id: String,
    submitted_result: String,
    is_correct: bool,
}

impl LabAttempt {
    fn validate(&self) -> Result<(), ApiError> {
        let invalid = || api_error(StatusCode::BAD_REQUEST, "Format percobaan terminal tidak valid.");
        if !(1..=9).contains(&self.room)
            || self.attempt_id.trim().is_empty()
            || self.attempt_id.len() > 128
            || self.submitted_result.len() > 4096
        {
            return Err(invalid());
        }
        let fields: Vec<String> =
            serde_json::from_str(&self.submitted_result).map_err(|_| invalid())?;
        if fields.is_empty() || fields.len() > 32 || fields.iter().any(|s| s.len() > 256) {
            return Err(invalid());
        }
        Ok(())
    }
}

pub(super) async fn lab_attempt(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<LabAttempt>,
) -> Result<Json<LabAttemptResponse>, ApiError> {
    let user_id = session_user(&state, &headers)?;
    req.validate()?;
    tokio::task::spawn_blocking(move || {
        persist_attempt(&state.db, user_id, req, game_wasm::lab_check)
    })
    .await
    .map_err(internal_error)?
    .map(Json)
}

#[derive(Serialize)]
pub(super) struct LabAttemptResponse {
    verified: bool,
    state: PlayerState,
}

fn persist_attempt(
    db: &Mutex<Connection>,
    user_id: i64,
    req: LabAttempt,
    verify: fn(u32, &str) -> bool,
) -> Result<LabAttemptResponse, ApiError> {
    let mut conn = lock(db)?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(internal_error)?;

    let prior: Option<(u8, String, bool, bool)> = tx
        .query_row(
            "SELECT room, submitted_result, reported_correct, is_correct
             FROM spl_audit_logs WHERE user_id = ?1 AND attempt_id = ?2",
            params![user_id, req.attempt_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(internal_error)?;

    if let Some((room, result, reported, verified)) = prior {
        if room != req.room || result != req.submitted_result || reported != req.is_correct {
            return Err(api_error(
                StatusCode::CONFLICT,
                "ID percobaan sudah dipakai untuk jawaban lain.",
            ));
        }
        let state = read_state(&tx, user_id).map_err(internal_error)?;
        return Ok(LabAttemptResponse { verified, state });
    }

    let (code, flag) = match req.room {
        1 => ("SL1_T01", "puzzle_t01_done"),
        2 => ("SL2_T03", "puzzle_t03_done"),
        3 => ("SL2_T04", "puzzle_t04_done"),
        4 => ("SL3_T05", "puzzle_t05_done"),
        5 => ("SL3_T07", "puzzle_t07_done"),
        6 => ("SL3_T11", "puzzle_t11_done"),
        7 => ("SL4_T01B", "puzzle_t01_sl4_done"),
        8 => ("SL5_T03B", "puzzle_t03_sl5_done"),
        9 => ("SL6_T04B", "puzzle_t04_sl6_done"),
        _ => return Err(api_error(StatusCode::BAD_REQUEST, "Nomor terminal tidak valid.")),
    };

    let verified = req.is_correct
        && std::panic::catch_unwind(|| verify(u32::from(req.room), &req.submitted_result))
            .map_err(|_| {
                api_error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Verifikasi terminal belum tersedia.",
                )
            })?;

    tx.execute(
        "INSERT INTO spl_audit_logs
            (user_id, room, puzzle_code, attempt_id, submitted_result, reported_correct, is_correct)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            user_id,
            req.room,
            code,
            req.attempt_id,
            req.submitted_result,
            req.is_correct,
            verified
        ],
    )
    .map_err(internal_error)?;

    if verified {
        tx.execute(
            &format!(
                "UPDATE player_saves SET {flag} = 1, updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = ?1"
            ),
            [user_id],
        )
        .map_err(internal_error)?;
        let unlock_to: Option<u8> = match req.room {
            1 => Some(2),
            3 => Some(3),
            6 => Some(4),
            7 => Some(5),
            8 => Some(6),
            9 => Some(7),
            _ => None,
        };
        if let Some(lvl) = unlock_to {
            tx.execute(
                "UPDATE player_saves SET unlocked_level = MAX(unlocked_level, ?1) WHERE user_id = ?2",
                params![lvl, user_id],
            )
            .map_err(internal_error)?;
        }
    }

    let state = read_state(&tx, user_id).map_err(internal_error)?;
    tx.commit().map_err(internal_error)?;
    Ok(LabAttemptResponse { verified, state })
}

pub(super) async fn audit_logs(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<([(header::HeaderName, &'static str); 1], Json<Vec<AuditLogEntry>>), ApiError> {
    let user_id = session_user(&state, &headers)?;
    let logs = tokio::task::spawn_blocking(move || {
        let conn = lock(&state.db)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, room, puzzle_code, attempt_id, submitted_result, reported_correct, is_correct, created_at
                 FROM spl_audit_logs WHERE user_id = ?1 ORDER BY id DESC LIMIT 100",
            )
            .map_err(internal_error)?;
        let rows = stmt
            .query_map([user_id], |r| {
                Ok(AuditLogEntry {
                    id: r.get(0)?,
                    room: r.get(1)?,
                    puzzle_code: r.get(2)?,
                    attempt_id: r.get(3)?,
                    submitted_result: r.get(4)?,
                    reported_correct: r.get(5)?,
                    is_correct: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(internal_error)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(internal_error)
    })
    .await
    .map_err(internal_error)??;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(logs)))
}

pub(super) async fn clear_audit_logs(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    let user_id = session_user(&state, &headers)?;
    let deleted = tokio::task::spawn_blocking(move || {
        let conn = lock(&state.db)?;
        conn.execute("DELETE FROM spl_audit_logs WHERE user_id = ?1", [user_id])
            .map_err(internal_error)
    })
    .await
    .map_err(internal_error)??;
    Ok(Json(serde_json::json!({ "deleted": deleted })))
}

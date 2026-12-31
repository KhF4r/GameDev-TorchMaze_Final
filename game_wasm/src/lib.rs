mod ai;
mod combat;
mod gfx;
mod levels;
mod sprites;
mod linalg;
pub mod matrix_lab;

use ai::{Enemy, EnemyAlertState};
use combat::{CombatOutcome, CombatState, WEAPON_HANDGUN, WEAPON_MELEE};
use levels::{
    build_levels, LevelDef, PickupKind, MAP_H, MAP_W, TILE_CREST, TILE_DOOR, TILE_ELEVATOR,
    TILE_SIZE, TILE_TERMINAL, TILE_WALL,
};
use linalg::Vec2;
use matrix_lab::*;
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

pub const MODE_EXPLORE: u8 = 0;
pub const MODE_COMBAT: u8 = 1;
pub const MODE_GAME_OVER: u8 = 2;
pub const MODE_VICTORY: u8 = 3;

// Senter menyapu otomatis saat pemain diam
const SWEEP_DELAY: f32 = 0.9; // detik diam sebelum mulai menyapu
const SWEEP_PERIOD: f32 = 3.6; // detik per siklus naik-turun
const SWEEP_AMPLITUDE: f32 = 0.62; // radian (~35 derajat) ke atas/bawah

const INPUT_UP: u16 = 1 << 0;
const INPUT_DOWN: u16 = 1 << 1;
const INPUT_LEFT: u16 = 1 << 2;
const INPUT_RIGHT: u16 = 1 << 3;
const INPUT_LIGHT: u16 = 1 << 4;
const INPUT_HEAVY: u16 = 1 << 5;
const INPUT_BLOCK: u16 = 1 << 6;
const INPUT_DASH: u16 = 1 << 7;

const BATTERY_DRAIN_PER_SEC: f32 = 1.4; // ~70 detik baterai penuh

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SaveSnapshot {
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
    pub puzzles_done: [bool; 9], // [T01, T03, T04, T05, T07, T11, T01-B, T03-B, T04-B]
    pub game_won: bool,
    pub defeated_enemies: Vec<String>,
    pub collected_items: Vec<String>,
}

#[derive(Serialize)]
struct QuestItem {
    text: String,
    done: bool,
}

#[derive(Serialize)]
struct ClueInfo {
    id: String,
    level: u8,
    target_code: String,
    rooms: Vec<u32>,
    text: String,
}

#[derive(Serialize)]
struct LevelPreview {
    level: u8,
    name: String,
    total_enemies: usize,
    remaining_enemies: usize,
    total_terminals: usize,
    solved_terminals: usize,
    total_pickups: usize,
    collected_pickups: usize,
    width: usize,
    height: usize,
    tiles: Vec<u8>,
}

#[derive(Serialize)]
struct MapDoor {
    tx: usize,
    ty: usize,
    locked: bool,
}

#[derive(Serialize)]
struct MapTerminal {
    tx: usize,
    ty: usize,
    code: String,
    solved: bool,
}

#[derive(Serialize)]
struct MapPickup {
    tx: usize,
    ty: usize,
    kind: &'static str,
}

#[derive(Serialize)]
struct MapClue {
    x: f32,
    y: f32,
}

#[derive(Serialize)]
struct MapEnemy {
    x: f32,
    y: f32,
    dx: f32,
    dy: f32,
    kind: u8,
    alert: u8, // 0=Patrol, 1=Warning, 2=Chase, 3=Search
    moving: bool,
}

#[derive(Serialize)]
struct MapPlayer {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    move_dx: f32,
    move_dy: f32,
    torch_dx: f32,
    torch_dy: f32,
    torch_on: bool,
    torch_fov_deg: f32,
    torch_range: f32,
    battery: f32,
    screen_x: f32,
    screen_y: f32,
}

#[derive(Serialize)]
struct MapSnapshot {
    mode: u8,
    level: u8,
    level_name: String,
    has_map: bool,
    width: usize,
    height: usize,
    tile_size: usize,
    tiles: Vec<u8>,
    doors: Vec<MapDoor>,
    terminals: Vec<MapTerminal>,
    pickups: Vec<MapPickup>,
    clues: Vec<MapClue>,
    enemies: Vec<MapEnemy>,
    player: MapPlayer,
}

#[derive(Serialize)]
struct UiPrompt {
    kind: &'static str, // "", "elevator", "terminal", "pickup", "enemy", "crest"
    label: String,
    room: u32,
    code: String,
}

#[derive(Serialize)]
struct UiSnapshot {
    mode: u8,
    current_level: u8,
    level_name: String,
    unlocked_level: u8,
    hp: i32,
    battery: f32,
    torch_on: bool,
    debug_light: bool,
    god_mode: bool,
    skip_cutscene: bool,
    has_melee: bool,
    has_handgun: bool,
    ammo: i32,
    mag_ammo: i32,
    active_weapon: u8,
    audio_log_sl3: bool,
    spotted_count: u32,
    puzzles_done: [bool; 9],
    quests: Vec<QuestItem>,
    collected_clues: Vec<ClueInfo>,
    remaining_enemies: usize,
    total_enemies: usize,
    prompt: UiPrompt,
    combat_enemy_name: String,
    combat_enemy_hp: i32,
    combat_enemy_max_hp: i32,
    combat_outcome: u8, // 0 ongoing, 1 victory, 2 defeat, 3 fled
    toast: String,
    game_won: bool,
    has_map: bool,
    player_screen_x: f32,
    player_screen_y: f32,
}

#[wasm_bindgen]
pub struct GameEngine {
    buffer: Vec<u8>,
    sprites: Option<sprites::SpriteAtlas>,
    hero_overlay: bool,
    levels: [LevelDef; 7],
    current_level: u8,
    unlocked_level: u8,
    mode: u8,
    player_pos: Vec2,
    player_vel: Vec2,
    last_move_dir: Vec2,
    torch_dir: Vec2,
    moving: bool,
    idle_time: f32,
    sweeping: bool,
    sweep_t: f32,
    sweep_base: Vec2,
    torch_on: bool,
    debug_light: bool,
    god_mode: bool,
    skip_cutscene: bool,
    hp: i32,
    battery: f32,
    has_melee: bool,
    has_handgun: bool,
    ammo: i32,
    active_weapon: u8,
    audio_log_sl3: bool,
    spotted_count: u32,
    puzzles_done: [bool; 9],
    game_won: bool,
    defeated_enemies: Vec<String>,
    collected_items: Vec<String>,
    dropped_clues: Vec<(String, f32, f32)>,
    enemies: Vec<Enemy>,
    combat: Option<CombatState>,
    combat_outcome_last: u8,
    invuln_timer: f32,
    cam_x: f32,
    cam_y: f32,
    input_mask: u16,
    prev_input_mask: u16,
    tick: u32,
    toast: String,
    toast_timer: f32,
    sfx_queue: Vec<&'static str>,
}

#[wasm_bindgen]
impl GameEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        let levels = build_levels();
        let start_x = (levels[0].spawn_tx * TILE_SIZE) as f32;
        let start_y = (levels[0].spawn_ty * TILE_SIZE) as f32;
        let mut engine = Self {
            buffer: vec![0; gfx::WIDTH * gfx::HEIGHT * 4],
            sprites: None,
            hero_overlay: false,
            levels,
            current_level: 1,
            unlocked_level: 1,
            mode: MODE_EXPLORE,
            player_pos: Vec2::new(start_x, start_y),
            player_vel: Vec2::zero(),
            last_move_dir: Vec2::new(1.0, 0.0),
            torch_dir: Vec2::new(1.0, 0.0),
            moving: false,
            idle_time: 0.0,
            sweeping: false,
            sweep_t: 0.0,
            sweep_base: Vec2::new(1.0, 0.0),
            torch_on: true,
            debug_light: false,
            god_mode: false,
            skip_cutscene: false,
            hp: 100,
            battery: 100.0,
            has_melee: false,
            has_handgun: false,
            ammo: 0,
            active_weapon: WEAPON_MELEE,
            audio_log_sl3: false,
            spotted_count: 0,
            puzzles_done: [false; 9],
            game_won: false,
            defeated_enemies: Vec::new(),
            collected_items: Vec::new(),
            dropped_clues: Vec::new(),
            enemies: Vec::new(),
            combat: None,
            combat_outcome_last: 0,
            invuln_timer: 0.0,
            cam_x: 0.0,
            cam_y: 0.0,
            input_mask: 0,
            prev_input_mask: 0,
            tick: 0,
            toast: "Temukan baterai & pipa besi, lalu buka Terminal T01.".to_string(),
            toast_timer: 4.5,
            sfx_queue: Vec::new(),
        };
        engine.spawn_level_enemies();
        engine.update_camera();
        engine.render();
        engine
    }

    pub fn get_width(&self) -> usize {
        gfx::WIDTH
    }

    pub fn get_height(&self) -> usize {
        gfx::HEIGHT
    }

    /// Dipanggil dari JS setelah PNG atlas didekode ke RGBA (lebar*tinggi*4 byte).
    pub fn load_sprite_atlas(&mut self, rgba: Vec<u8>, w: u32, h: u32) -> bool {
        if w == 0 || h == 0 || rgba.len() != (w as usize) * (h as usize) * 4 {
            return false;
        }
        self.sprites = Some(sprites::SpriteAtlas { rgba, w: w as usize, h: h as usize });
        true
    }

    /// true = sprite pemain digambar oleh lapisan HD di JS, jadi mesin tidak menggambar pemain.
    pub fn set_hero_overlay(&mut self, on: bool) {
        self.hero_overlay = on;
    }

    pub fn get_buffer_ptr(&self) -> *const u8 {
        self.buffer.as_ptr()
    }

    pub fn set_input(&mut self, mask: u16) {
        self.input_mask = mask;
    }

    pub fn set_aim_dir(&mut self, dx: f32, dy: f32) {
        let d = Vec2::new(dx, dy).normalize();
        if d.norm() > 0.1 {
            self.torch_dir = d;
            self.idle_time = 0.0; // pemain membidik manual -> hentikan sapuan otomatis
            self.sweeping = false;
        }
    }

    pub fn toggle_torch(&mut self) {
        if self.mode == MODE_EXPLORE {
            self.torch_on = !self.torch_on;
            self.sfx_queue.push("torch_click");
        }
    }

    pub fn toggle_debug_light(&mut self) -> bool {
        self.debug_light = !self.debug_light;
        self.debug_light
    }

    pub fn set_debug_light(&mut self, enabled: bool) {
        self.debug_light = enabled;
    }

    pub fn set_god_mode(&mut self, enabled: bool) {
        self.god_mode = enabled;
        self.set_toast(if enabled {
            "DEV: God Mode & 1-Hit Kill AKTIF."
        } else {
            "DEV: God Mode dimatikan."
        });
    }

    pub fn set_skip_cutscene(&mut self, enabled: bool) {
        self.skip_cutscene = enabled;
    }

    pub fn get_skip_cutscene(&self) -> bool {
        self.skip_cutscene
    }

    pub fn dev_unlock_all(&mut self) {
        self.unlocked_level = 7;
        self.has_melee = true;
        self.has_handgun = true;
        self.ammo = self.ammo.max(18);
        self.battery = 100.0;
        self.hp = 100;
        self.set_toast("DEV: Semua Sub-Level (SL-1..SL-7) & senjata dibuka.");
        self.sfx_queue.push("puzzle_ok");
    }

    pub fn dev_jump_level(&mut self, target: u8) -> bool {
        if !(1..=7).contains(&target) {
            return false;
        }
        self.unlocked_level = self.unlocked_level.max(target);
        self.travel_to_level(target)
    }

    pub fn dev_unlock_all_maps(&mut self) {
        for lvl in &self.levels {
            for p in &lvl.pickups {
                if p.kind == PickupKind::Map && !self.collected_items.iter().any(|id| id == p.id) {
                    self.collected_items.push(p.id.to_string());
                }
            }
        }
        self.set_toast("DEV: Semua Peta Sub-Level (SL-1..SL-7) dibuka.");
        self.sfx_queue.push("pickup");
    }

    pub fn reset_new_game(&mut self) {
        let start_x = (self.levels[0].spawn_tx * TILE_SIZE) as f32;
        let start_y = (self.levels[0].spawn_ty * TILE_SIZE) as f32;
        self.current_level = 1;
        self.unlocked_level = 1;
        self.mode = MODE_EXPLORE;
        self.player_pos = Vec2::new(start_x, start_y);
        self.player_vel = Vec2::zero();
        self.last_move_dir = Vec2::new(1.0, 0.0);
        self.torch_dir = Vec2::new(1.0, 0.0);
        self.moving = false;
        self.idle_time = 0.0;
        self.sweeping = false;
        self.sweep_t = 0.0;
        self.sweep_base = self.torch_dir;
        self.torch_on = true;
        self.hp = 100;
        self.battery = 100.0;
        self.has_melee = false;
        self.has_handgun = false;
        self.ammo = 0;
        self.active_weapon = WEAPON_MELEE;
        self.audio_log_sl3 = false;
        self.spotted_count = 0;
        self.puzzles_done = [false; 9];
        self.game_won = false;
        self.defeated_enemies.clear();
        self.collected_items.clear();
        self.dropped_clues.clear();
        self.combat = None;
        self.combat_outcome_last = 0;
        self.invuln_timer = 0.0;
        self.spawn_level_enemies();
        self.update_camera();
        self.set_toast("Mulai baru: Temukan baterai & pipa besi, lalu buka Terminal T01.");
        self.render();
    }

    pub fn get_level_preview_json(&self, level: u8) -> String {
        let idx = (level.clamp(1, 7) - 1) as usize;
        let lvl = &self.levels[idx];
        let total_enemies = lvl.enemies.len();
        let remaining_enemies = lvl
            .enemies
            .iter()
            .filter(|e| !self.defeated_enemies.iter().any(|id| id == e.id))
            .count();
        let total_terminals = lvl.terminals.len();
        let solved_terminals = lvl
            .terminals
            .iter()
            .filter(|tm| self.puzzles_done[(tm.room - 1) as usize])
            .count();
        let total_pickups = lvl.pickups.len();
        let collected_pickups = lvl
            .pickups
            .iter()
            .filter(|p| self.collected_items.iter().any(|id| id == p.id))
            .count();
        let mut tiles = Vec::with_capacity(MAP_W * MAP_H);
        for row in &lvl.tiles {
            tiles.extend_from_slice(row);
        }
        let preview = LevelPreview {
            level: lvl.level,
            name: lvl.name.to_string(),
            total_enemies,
            remaining_enemies,
            total_terminals,
            solved_terminals,
            total_pickups,
            collected_pickups,
            width: MAP_W,
            height: MAP_H,
            tiles,
        };
        serde_json::to_string(&preview).expect("serializable preview")
    }

    pub fn select_weapon(&mut self, weapon: u8) {
        if weapon == WEAPON_HANDGUN && !self.has_handgun {
            self.set_toast("Handgun belum ditemukan (cek ruang cache SL-2).");
            return;
        }
        self.active_weapon = weapon;
        self.sfx_queue.push("weapon_swap");
    }

    pub fn mark_puzzle_solved(&mut self, room: u32) {
        if (1..=9).contains(&room) {
            self.puzzles_done[(room - 1) as usize] = true;
            match room {
                1 => {
                    self.unlocked_level = self.unlocked_level.max(2);
                    self.set_toast("Terminal T01 aktif! Lift menuju SL-2 terbuka.");
                }
                2 => {
                    self.set_toast("Kunci T03 berhasil! Pintu cache Handgun di SL-2 terbuka.");
                }
                3 => {
                    self.unlocked_level = self.unlocked_level.max(3);
                    self.set_toast("Stabilizer SPL (T04) aktif! Lift menuju SL-3 terbuka.");
                }
                4 => {
                    self.set_toast("Bypass listrik T05 aktif! Pintu cache Audio Log terbuka.");
                }
                5 => {
                    self.set_toast("Orientasi motor T07 terkalibrasi.");
                }
                6 => {
                    self.unlocked_level = self.unlocked_level.max(4);
                    self.set_toast("Arsip T11 terverifikasi! Lift menuju SL-4 terbuka.");
                }
                7 => {
                    self.unlocked_level = self.unlocked_level.max(5);
                    self.set_toast("Terminal SL-4 aktif! Lift menuju SL-5 terbuka.");
                }
                8 => {
                    self.unlocked_level = self.unlocked_level.max(6);
                    self.set_toast("Karantina SL-5 terbuka! Lift menuju SL-6 terbuka.");
                }
                9 => {
                    self.unlocked_level = self.unlocked_level.max(7);
                    self.set_toast("Segel Core Chamber dibuka! Lift menuju SL-7 terbuka.");
                }
                _ => {}
            }
            self.sfx_queue.push("puzzle_ok");
        }
    }

    pub fn travel_to_level(&mut self, target: u8) -> bool {
        if !(1..=7).contains(&target) || target > self.unlocked_level {
            self.set_toast("Sub-level ini masih terkunci.");
            return false;
        }
        self.current_level = target;
        let (spawn_tx, spawn_ty, lvl_name) = {
            let lvl = &self.levels[(target - 1) as usize];
            (lvl.spawn_tx, lvl.spawn_ty, lvl.name)
        };
        self.player_pos = Vec2::new((spawn_tx * TILE_SIZE) as f32, (spawn_ty * TILE_SIZE) as f32);
        self.player_vel = Vec2::zero();
        self.moving = false;
        self.idle_time = 0.0;
        self.sweeping = false;
        self.sweep_t = 0.0;
        self.sweep_base = self.torch_dir;
        self.mode = MODE_EXPLORE;
        self.combat = None;
        self.spawn_level_enemies();
        self.update_camera();
        self.set_toast(&format!("Tiba di {lvl_name}"));
        self.sfx_queue.push("elevator");
        true
    }

    /// Aksi tombol `E`: pickup / terminal / lift.
    /// Mengembalikan string JSON aksi agar UI membuka overlay jika perlu.
    pub fn interact(&mut self) -> String {
        if self.mode != MODE_EXPLORE {
            return String::new();
        }
        let pc = self.player_center();
        let lvl_idx = (self.current_level - 1) as usize;

        // 1. Cek drop clue dari musuh yang dikalahkan
        if let Some(pos_idx) = self.dropped_clues.iter().position(|(_, cx, cy)| {
            pc.sub(Vec2::new(*cx + 8.0, *cy + 8.0)).norm() <= 22.0
        }) {
            let (clue_id, _, _) = self.dropped_clues.remove(pos_idx);
            if !self.collected_items.iter().any(|x| x == &clue_id) {
                self.collected_items.push(clue_id.clone());
            }
            let code = self.find_clue_code(&clue_id).unwrap_or("Terminal");
            self.set_toast(&format!("Clue {code} diambil! Lihat di Inventori [I] atau Terminal."));
            self.sfx_queue.push("pickup");
            return r#"{"action":"pickup"}"#.to_string();
        }

        // 1b. Cek pickup terdekat
        let mut picked: Option<(String, PickupKind, i32)> = None;
        for p in &self.levels[lvl_idx].pickups {
            if self.collected_items.iter().any(|id| id == p.id) {
                continue;
            }
            let px = (p.tx * TILE_SIZE + 8) as f32;
            let py = (p.ty * TILE_SIZE + 8) as f32;
            if pc.sub(Vec2::new(px, py)).norm() <= 20.0 {
                picked = Some((p.id.to_string(), p.kind, p.amount));
                break;
            }
        }
        if let Some((id, kind, amount)) = picked {
            self.collected_items.push(id);
            match kind {
                PickupKind::Battery => {
                    self.battery = (self.battery + amount as f32).min(100.0);
                    self.set_toast(&format!("Baterai +{}% diambil.", amount));
                    self.sfx_queue.push("pickup");
                }
                PickupKind::MeleePipe => {
                    self.has_melee = true;
                    self.active_weapon = WEAPON_MELEE;
                    self.set_toast("Mendapat Pipa Besi (Melee)! Tekan J/K saat combat.");
                    self.sfx_queue.push("pickup");
                }
                PickupKind::Handgun => {
                    self.has_handgun = true;
                    self.ammo += 6;
                    self.active_weapon = WEAPON_HANDGUN;
                    self.set_toast("Mendapat Handgun (+6 ammo)! Tekan 2 untuk memilih.");
                    self.sfx_queue.push("pickup");
                }
                PickupKind::Ammo => {
                    self.ammo += amount;
                    self.set_toast(&format!("Ammo +{} diambil.", amount));
                    self.sfx_queue.push("pickup");
                }
                PickupKind::AudioLogSl3 => {
                    self.audio_log_sl3 = true;
                    self.set_toast("Memutar Audio Log: Subjek 06 (19 Mei)...");
                    self.sfx_queue.push("audio_log");
                    return r#"{"action":"audio_log"}"#.to_string();
                }
                PickupKind::Medkit => {
                    self.hp = (self.hp + amount).min(100);
                    self.set_toast(&format!("Medkit +{} HP digunakan.", amount));
                    self.sfx_queue.push("pickup");
                }
                PickupKind::Map => {
                    self.set_toast("Peta lantai ditemukan! Minimap aktif — tahan [M] untuk peta besar.");
                    self.sfx_queue.push("pickup");
                }
            }
            return r#"{"action":"pickup"}"#.to_string();
        }

        // 1b. Cek interaksi Crest di SL-7 Core Chamber
        let cur_tx = (pc.x.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_W as i32 - 1) as usize;
        let cur_ty = (pc.y.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_H as i32 - 1) as usize;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let nx = (cur_tx as i32 + dx).clamp(0, MAP_W as i32 - 1) as usize;
                let ny = (cur_ty as i32 + dy).clamp(0, MAP_H as i32 - 1) as usize;
                if self.levels[lvl_idx].tiles[ny][nx] == TILE_CREST {
                    if self.defeated_enemies.iter().any(|id| id == "sl7_scientist") {
                        self.game_won = true;
                        self.mode = MODE_VICTORY;
                        self.sfx_queue.push("victory");
                        return r#"{"action":"victory"}"#.to_string();
                    } else {
                        self.set_toast("Ilmuwan Gila masih menjaga Core Chamber!");
                        return String::new();
                    }
                }
            }
        }

        // 2. Cek terminal terdekat
        for tm in &self.levels[lvl_idx].terminals {
            let tx = (tm.tx * TILE_SIZE + 8) as f32;
            let ty = (tm.ty * TILE_SIZE + 8) as f32;
            if pc.sub(Vec2::new(tx, ty)).norm() <= 24.0 {
                return format!(r#"{{"action":"terminal","room":{},"code":"{}"}}"#, tm.room, tm.code);
            }
        }

        // 3. Cek elevator terdekat
        let cur_tx = (pc.x.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_W as i32 - 1) as usize;
        let cur_ty = (pc.y.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_H as i32 - 1) as usize;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let nx = (cur_tx as i32 + dx).clamp(0, MAP_W as i32 - 1) as usize;
                let ny = (cur_ty as i32 + dy).clamp(0, MAP_H as i32 - 1) as usize;
                if self.levels[lvl_idx].tiles[ny][nx] == TILE_ELEVATOR {
                    return r#"{"action":"elevator"}"#.to_string();
                }
            }
        }

        // 4. Cek musuh dekat untuk engage combat manual
        if let Some(idx) = self.find_enemy_in_range(26.0) {
            self.start_combat(idx);
            return r#"{"action":"combat"}"#.to_string();
        }

        String::new()
    }

    pub fn flee_combat(&mut self) {
        if self.mode == MODE_COMBAT {
            if self.combat.as_ref().is_some_and(|c| c.enemy_kind == 6) {
                self.set_toast("Tidak bisa kabur dari Ilmuwan Gila di Core Chamber!");
                return;
            }
            if let Some(c) = self.combat.take() {
                self.hp = (c.player_hp - 8).max(1);
                self.ammo += c.mag_ammo;
            }
            self.mode = MODE_EXPLORE;
            self.combat_outcome_last = 3;
            self.invuln_timer = 2.4;
            self.set_toast("Berhasil kabur! (-8 HP)");
            self.sfx_queue.push("dash");
        }
    }

    pub fn reset_after_defeat(&mut self) {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        self.player_pos = Vec2::new((lvl.spawn_tx * TILE_SIZE) as f32, (lvl.spawn_ty * TILE_SIZE) as f32);
        self.player_vel = Vec2::zero();
        self.moving = false;
        self.idle_time = 0.0;
        self.sweeping = false;
        self.sweep_t = 0.0;
        self.sweep_base = self.torch_dir;
        self.hp = 100;
        self.battery = self.battery.max(50.0);
        self.mode = MODE_EXPLORE;
        self.combat = None;
        self.combat_outcome_last = 0;
        self.invuln_timer = 2.0;
        self.spawn_level_enemies();
        self.update_camera();
        self.set_toast("Bangkit kembali di ruang lift.");
    }

    pub fn step(&mut self, dt_sec: f32) {
        let dt = dt_sec.clamp(0.001, 0.05);
        self.tick = self.tick.wrapping_add(1);
        if self.toast_timer > 0.0 {
            self.toast_timer -= dt;
            if self.toast_timer <= 0.0 {
                self.toast.clear();
            }
        }
        if self.invuln_timer > 0.0 {
            self.invuln_timer -= dt;
        }

        let pressed = self.input_mask & !self.prev_input_mask;

        match self.mode {
            MODE_EXPLORE => {
                self.update_explore(dt, pressed);
            }
            MODE_COMBAT => {
                self.update_combat(dt, pressed);
            }
            _ => {}
        }

        self.prev_input_mask = self.input_mask;
        self.render();
    }

    pub fn take_sfx_json(&mut self) -> String {
        let s = serde_json::to_string(&self.sfx_queue).unwrap_or_else(|_| "[]".to_string());
        self.sfx_queue.clear();
        s
    }

    /// Data dunia yang STATIS per level (peta, palet, terminal, pintu, pickup) untuk renderer HD-2D. Panggil saat level berganti.
    pub fn get_world_static_json(&self) -> String {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let tiles: Vec<u8> = lvl.tiles.iter().flat_map(|r| r.iter().copied()).collect();
        let pal = &lvl.palette;
        serde_json::json!({
            "level": lvl.level,
            "name": lvl.name,
            "w": MAP_W, "h": MAP_H, "tile": TILE_SIZE,
            "tiles": tiles,
            "palette": { "floor_a": pal.floor_a, "floor_b": pal.floor_b, "wall_top": pal.wall_top, "wall_face": pal.wall_face, "accent": pal.accent },
            "terminals": lvl.terminals.iter().map(|t| serde_json::json!({"room": t.room, "tx": t.tx, "ty": t.ty})).collect::<Vec<_>>(),
            "doors": lvl.doors.iter().map(|d| serde_json::json!({"tx": d.tx, "ty": d.ty, "room": d.required_puzzle_room})).collect::<Vec<_>>(),
            "pickups": lvl.pickups.iter().map(|p| serde_json::json!({"id": p.id, "kind": format!("{:?}", p.kind), "tx": p.tx, "ty": p.ty})).collect::<Vec<_>>(),
            "breadcrumbs": lvl.breadcrumbs.iter().map(|b| [b.0, b.1]).collect::<Vec<_>>(),
        })
        .to_string()
    }

    /// Data dunia yang berubah tiap frame (pemain, senter, musuh, pintu terbuka, pickup terambil, drop clue).
    pub fn get_world_dynamic_json(&self) -> String {
        let face = if self.sweeping { self.sweep_base } else { self.torch_dir };
        serde_json::json!({
            "mode": self.mode,
            "level": self.current_level,
            "tick": self.tick,
            "debug_light": self.debug_light,
            "player": {
                "x": self.player_pos.x + 8.0, "y": self.player_pos.y + 8.0,
                "vx": self.player_vel.x, "vy": self.player_vel.y,
                "moving": self.moving, "face": [face.x, face.y], "aim": [self.torch_dir.x, self.torch_dir.y],
                "sweeping": self.sweeping, "torch_on": self.torch_on && self.battery > 0.0, "battery": self.battery,
            },
            "enemies": self.enemies.iter().map(|e| serde_json::json!({
                "id": e.id, "kind": e.kind, "x": e.pos.x + 8.0, "y": e.pos.y + 8.0,
                "dir": [e.dir.x, e.dir.y], "hp": e.hp, "max_hp": e.max_hp,
                "alert": format!("{:?}", e.alert_state), "alert_level": e.alert_level, "defeated": e.defeated,
            })).collect::<Vec<_>>(),
            "collected": self.collected_items,
            "dropped_clues": self.dropped_clues.iter().map(|(id, x, y)| serde_json::json!({
                "id": id, "x": *x + 8.0, "y": *y + 8.0,
            })).collect::<Vec<_>>(),
            "puzzles_done": self.puzzles_done,
        })
        .to_string()
    }

    /// Data ringan per-frame untuk lapisan sprite HD (posisi layar logis 320x180, arah, status gerak).
    pub fn get_player_view_json(&self) -> String {
        let face = if self.sweeping { self.sweep_base } else { self.torch_dir };
        serde_json::json!({
            "mode": self.mode,
            "x": self.player_pos.x + 8.0,
            "y": self.player_pos.y + 8.0,
            "sx": self.player_pos.x + 8.0 - self.cam_x,
            "sy": self.player_pos.y + 8.0 - self.cam_y,
            "vx": self.player_vel.x,
            "vy": self.player_vel.y,
            "moving": self.moving,
            "face": [face.x, face.y],
            "aim": [self.torch_dir.x, self.torch_dir.y],
            "sweeping": self.sweeping,
            "torch_on": self.torch_on && self.battery > 0.0,
            "tick": self.tick,
        })
        .to_string()
    }

    pub fn get_ui_snapshot_json(&self) -> String {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let (ce_name, ce_hp, ce_max) = match &self.combat {
            Some(c) => (c.enemy_name.to_string(), c.enemy_hp, c.enemy_max_hp),
            None => (String::new(), 0, 1),
        };
        let mag_ammo = self.combat.as_ref().map_or(0, |c| c.mag_ammo);
        let total_enemies = lvl.enemies.len();
        let remaining_enemies = self.enemies.iter().filter(|e| !e.defeated).count();
        let snap = UiSnapshot {
            mode: self.mode,
            current_level: self.current_level,
            level_name: lvl.name.to_string(),
            unlocked_level: self.unlocked_level,
            hp: self.hp,
            battery: self.battery,
            torch_on: self.torch_on,
            debug_light: self.debug_light,
            god_mode: self.god_mode,
            skip_cutscene: self.skip_cutscene,
            has_melee: self.has_melee,
            has_handgun: self.has_handgun,
            ammo: self.ammo,
            mag_ammo,
            active_weapon: self.active_weapon,
            audio_log_sl3: self.audio_log_sl3,
            spotted_count: self.spotted_count,
            puzzles_done: self.puzzles_done,
            quests: self.compute_quests(),
            collected_clues: self.collect_clue_infos(),
            remaining_enemies,
            total_enemies,
            prompt: self.compute_prompt(),
            combat_enemy_name: ce_name,
            combat_enemy_hp: ce_hp,
            combat_enemy_max_hp: ce_max,
            combat_outcome: self.combat_outcome_last,
            toast: self.toast.clone(),
            game_won: self.game_won,
            has_map: self.has_current_map(),
            player_screen_x: self.player_pos.x + 8.0 - self.cam_x,
            player_screen_y: self.player_pos.y + 8.0 - self.cam_y,
        };
        serde_json::to_string(&snap).expect("serializable ui snapshot")
    }

    pub fn get_map_state_json(&self) -> String {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let mut tiles = Vec::with_capacity(MAP_W * MAP_H);
        for row in &lvl.tiles {
            tiles.extend_from_slice(row);
        }
        let doors = lvl
            .doors
            .iter()
            .map(|d| MapDoor {
                tx: d.tx,
                ty: d.ty,
                locked: !self.puzzles_done[(d.required_puzzle_room - 1) as usize],
            })
            .collect();
        let terminals = lvl
            .terminals
            .iter()
            .map(|tm| MapTerminal {
                tx: tm.tx,
                ty: tm.ty,
                code: tm.code.to_string(),
                solved: self.puzzles_done[(tm.room - 1) as usize],
            })
            .collect();
        let pickups = lvl
            .pickups
            .iter()
            .filter(|p| !self.collected_items.iter().any(|id| id == p.id))
            .map(|p| MapPickup {
                tx: p.tx,
                ty: p.ty,
                kind: match p.kind {
                    PickupKind::Battery => "battery",
                    PickupKind::MeleePipe => "melee",
                    PickupKind::Handgun => "handgun",
                    PickupKind::Ammo => "ammo",
                    PickupKind::AudioLogSl3 => "audio_log",
                    PickupKind::Medkit => "medkit",
                    PickupKind::Map => "map",
                },
            })
            .collect();
        let clues = self
            .dropped_clues
            .iter()
            .map(|(_, x, y)| MapClue {
                x: *x + 8.0,
                y: *y + 8.0,
            })
            .collect();
        let enemies = self
            .enemies
            .iter()
            .filter(|e| !e.defeated)
            .map(|e| MapEnemy {
                x: e.pos.x + 8.0,
                y: e.pos.y + 8.0,
                dx: e.dir.x,
                dy: e.dir.y,
                kind: e.kind,
                alert: match e.alert_state {
                    EnemyAlertState::Patrol => 0,
                    EnemyAlertState::Warning => 1,
                    EnemyAlertState::Chase => 2,
                    EnemyAlertState::Search => 3,
                },
                moving: e.pause_timer <= 0.0 && e.alert_state != EnemyAlertState::Warning,
            })
            .collect();
        let pc = self.player_center();
        let snap = MapSnapshot {
            mode: self.mode,
            level: self.current_level,
            level_name: lvl.name.to_string(),
            has_map: self.has_current_map(),
            width: MAP_W,
            height: MAP_H,
            tile_size: TILE_SIZE,
            tiles,
            doors,
            terminals,
            pickups,
            clues,
            enemies,
            player: MapPlayer {
                x: pc.x,
                y: pc.y,
                vx: self.player_vel.x,
                vy: self.player_vel.y,
                move_dx: self.last_move_dir.x,
                move_dy: self.last_move_dir.y,
                torch_dx: self.torch_dir.x,
                torch_dy: self.torch_dir.y,
                torch_on: self.torch_on,
                torch_fov_deg: gfx::TORCH_FOV_DEG,
                torch_range: gfx::TORCH_RANGE,
                battery: self.battery,
                screen_x: pc.x - self.cam_x,
                screen_y: pc.y - self.cam_y,
            },
        };
        serde_json::to_string(&snap).expect("serializable map snapshot")
    }

    pub fn export_state_json(&self) -> String {
        let snap = SaveSnapshot {
            current_level: self.current_level,
            unlocked_level: self.unlocked_level,
            pos_x: self.player_pos.x,
            pos_y: self.player_pos.y,
            hp: self.hp,
            battery: self.battery,
            has_melee: self.has_melee,
            has_handgun: self.has_handgun,
            ammo: self.ammo,
            active_weapon: self.active_weapon,
            audio_log_sl3: self.audio_log_sl3,
            spotted_count: self.spotted_count,
            puzzles_done: self.puzzles_done,
            game_won: self.game_won,
            defeated_enemies: self.defeated_enemies.clone(),
            collected_items: self.collected_items.clone(),
        };
        serde_json::to_string(&snap).expect("serializable save")
    }

    pub fn import_state_json(&mut self, json: &str) -> bool {
        let Ok(s) = serde_json::from_str::<SaveSnapshot>(json) else {
            return false;
        };
        self.current_level = s.current_level.clamp(1, 7);
        self.unlocked_level = s.unlocked_level.clamp(1, 7);
        self.player_pos = Vec2::new(s.pos_x, s.pos_y);
        self.hp = s.hp.clamp(1, 100);
        self.battery = s.battery.clamp(0.0, 100.0);
        self.has_melee = s.has_melee;
        self.has_handgun = s.has_handgun;
        self.ammo = s.ammo.max(0);
        self.active_weapon = if s.active_weapon == WEAPON_HANDGUN && s.has_handgun {
            WEAPON_HANDGUN
        } else {
            WEAPON_MELEE
        };
        self.audio_log_sl3 = s.audio_log_sl3;
        self.spotted_count = s.spotted_count;
        self.puzzles_done = s.puzzles_done;
        self.game_won = s.game_won;
        self.defeated_enemies = s.defeated_enemies;
        self.collected_items = s.collected_items;
        self.player_vel = Vec2::zero();
        self.moving = false;
        self.idle_time = 0.0;
        self.sweeping = false;
        self.sweep_t = 0.0;
        self.sweep_base = self.torch_dir;
        self.mode = MODE_EXPLORE;
        self.combat = None;
        self.spawn_level_enemies();
        self.update_camera();
        self.render();
        true
    }
}

impl Default for GameEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl GameEngine {
    fn set_toast(&mut self, msg: &str) {
        self.toast = msg.to_string();
        self.toast_timer = 3.8;
    }

    fn player_center(&self) -> Vec2 {
        Vec2::new(self.player_pos.x + 8.0, self.player_pos.y + 8.0)
    }

    fn has_current_map(&self) -> bool {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let mut found_map_def = false;
        for p in &lvl.pickups {
            if p.kind == PickupKind::Map {
                found_map_def = true;
                if self.collected_items.iter().any(|id| id == p.id) {
                    return true;
                }
            }
        }
        !found_map_def
    }

    fn spawn_level_enemies(&mut self) {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        self.dropped_clues.clear();
        self.enemies = lvl
            .enemies
            .iter()
            .map(|sp| {
                let defeated = self.defeated_enemies.iter().any(|id| id == sp.id);
                let enemy = Enemy::from_spawn(sp, defeated);
                if defeated {
                    if let Some(clue) = &sp.clue {
                        if !self.collected_items.iter().any(|id| id == clue.id) {
                            self.dropped_clues
                                .push((clue.id.to_string(), enemy.pos.x, enemy.pos.y));
                        }
                    }
                }
                enemy
            })
            .collect();
    }

    fn find_clue_code(&self, clue_id: &str) -> Option<&'static str> {
        self.levels
            .iter()
            .flat_map(|l| l.enemies.iter())
            .filter_map(|e| e.clue.as_ref())
            .find(|c| c.id == clue_id)
            .map(|c| c.target_code)
    }

    fn collect_clue_infos(&self) -> Vec<ClueInfo> {
        let mut out = Vec::new();
        for lvl in &self.levels {
            for e in &lvl.enemies {
                if let Some(clue) = &e.clue {
                    if self.collected_items.iter().any(|id| id == clue.id) {
                        out.push(ClueInfo {
                            id: clue.id.to_string(),
                            level: lvl.level,
                            target_code: clue.target_code.to_string(),
                            rooms: clue.rooms.to_vec(),
                            text: clue.text.to_string(),
                        });
                    }
                }
            }
        }
        out
    }

    fn is_solid_tile_idx(&self, tx: usize, ty: usize) -> bool {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        if tx >= MAP_W || ty >= MAP_H {
            return true;
        }
        match lvl.tiles[ty][tx] {
            TILE_WALL | TILE_TERMINAL => true,
            TILE_DOOR => lvl
                .doors
                .iter()
                .find(|d| d.tx == tx && d.ty == ty)
                .is_some_and(|d| !self.puzzles_done[(d.required_puzzle_room - 1) as usize]),
            _ => false,
        }
    }

    fn is_solid_px(&self, px: f32, py: f32) -> bool {
        let tx = (px.floor() as i32).div_euclid(TILE_SIZE as i32);
        let ty = (py.floor() as i32).div_euclid(TILE_SIZE as i32);
        if tx < 0 || ty < 0 || tx >= MAP_W as i32 || ty >= MAP_H as i32 {
            return true;
        }
        self.is_solid_tile_idx(tx as usize, ty as usize)
    }

    fn hits_wall(&self, x: f32, y: f32) -> bool {
        let (min_x, max_x, min_y, max_y) = (x + 2.5, x + 13.5, y + 2.5, y + 13.5);
        self.is_solid_px(min_x, min_y)
            || self.is_solid_px(max_x, min_y)
            || self.is_solid_px(min_x, max_y)
            || self.is_solid_px(max_x, max_y)
    }

    #[allow(dead_code)]
    fn line_clear(&self, a: Vec2, b: Vec2) -> bool {
        let d = b.sub(a);
        let steps = (d.norm() / 4.0).ceil().max(1.0) as i32;
        for i in 1..steps {
            let t = i as f32 / steps as f32;
            let p = a.add(d.scale(t));
            if self.is_solid_px(p.x, p.y) {
                return false;
            }
        }
        true
    }

    fn update_camera(&mut self) {
        let world_w = (MAP_W * TILE_SIZE) as f32;
        let world_h = (MAP_H * TILE_SIZE) as f32;
        let target_x = self.player_pos.x + 8.0 - gfx::WIDTH as f32 * 0.5;
        let target_y = self.player_pos.y + 8.0 - gfx::HEIGHT as f32 * 0.5;
        self.cam_x = target_x.clamp(0.0, (world_w - gfx::WIDTH as f32).max(0.0));
        self.cam_y = target_y.clamp(0.0, (world_h - gfx::HEIGHT as f32).max(0.0));
    }

    fn find_enemy_in_range(&self, max_dist: f32) -> Option<usize> {
        let pc = self.player_center();
        self.enemies
            .iter()
            .enumerate()
            .find(|(_, e)| !e.defeated && e.center().sub(pc).norm() <= max_dist)
            .map(|(i, _)| i)
    }

    fn start_combat(&mut self, enemy_idx: usize) {
        let e = &self.enemies[enemy_idx];
        let bonus = self.puzzles_done.iter().filter(|&&d| d).count() as f64 * 0.06;
        self.combat = Some(CombatState::start(
            e.id, e.name, e.kind, e.hp, self.hp, self.ammo, bonus,
        ));
        if let Some(c) = &self.combat {
            self.ammo = (self.ammo - c.mag_ammo).max(0);
        }
        self.mode = MODE_COMBAT;
        self.combat_outcome_last = 0;
        self.sfx_queue.push("combat_start");
    }

    fn update_explore(&mut self, dt: f32, pressed: u16) {
        // Kuras baterai saat senter menyala
        if self.torch_on && self.battery > 0.0 {
            self.battery = (self.battery - BATTERY_DRAIN_PER_SEC * dt).max(0.0);
            if self.battery <= 0.0 {
                self.set_toast("Baterai senter habis! Radius darurat aktif.");
            }
        }

        let mut input = Vec2::zero();
        if self.input_mask & INPUT_UP != 0 {
            input.y -= 1.0;
        }
        if self.input_mask & INPUT_DOWN != 0 {
            input.y += 1.0;
        }
        if self.input_mask & INPUT_LEFT != 0 {
            input.x -= 1.0;
        }
        if self.input_mask & INPUT_RIGHT != 0 {
            input.x += 1.0;
        }

        let speed = 78.0 * dt;
        self.player_vel = input.normalize().scale(speed);
        let mut next = self.player_pos.add(self.player_vel);
        if self.hits_wall(next.x, self.player_pos.y) {
            self.player_vel = self.player_vel.slide_along_wall(Vec2::new(1.0, 0.0));
            next.x = self.player_pos.x;
        }
        if self.hits_wall(next.x, next.y) {
            self.player_vel = self.player_vel.slide_along_wall(Vec2::new(0.0, 1.0));
            next.y = self.player_pos.y;
        }
        self.player_pos = next;

        self.moving = input.norm() > 0.1;
        if self.moving {
            let dir = input.normalize();
            self.last_move_dir = dir;
            self.torch_dir = dir;
            self.idle_time = 0.0;
            self.sweeping = false;
        } else {
            // Diam: setelah jeda singkat, senter menyapu naik-turun (sinus +-SWEEP_AMPLITUDE rad) di sekitar arah terakhir
            self.idle_time += dt;
            if self.idle_time > SWEEP_DELAY {
                if !self.sweeping {
                    self.sweeping = true;
                    self.sweep_t = 0.0;
                    self.sweep_base = self.torch_dir;
                }
                self.sweep_t += dt;
                let a = (self.sweep_t * std::f32::consts::TAU / SWEEP_PERIOD).sin() * SWEEP_AMPLITUDE;
                let (c, sn) = (a.cos(), a.sin());
                let b = self.sweep_base;
                self.torch_dir = Vec2::new(b.x * c - b.y * sn, b.x * sn + b.y * c);
            }
        }

        // Update AI musuh
        let pc = self.player_center();
        let torch_bright = self.torch_on && self.battery > 0.0;
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let puzzles_done = self.puzzles_done;

        let is_solid = |px: f32, py: f32| -> bool {
            let tx = (px.floor() as i32).div_euclid(TILE_SIZE as i32);
            let ty = (py.floor() as i32).div_euclid(TILE_SIZE as i32);
            if tx < 0 || ty < 0 || tx >= MAP_W as i32 || ty >= MAP_H as i32 {
                return true;
            }
            let (ux, uy) = (tx as usize, ty as usize);
            match lvl.tiles[uy][ux] {
                TILE_WALL | TILE_TERMINAL => true,
                TILE_DOOR => lvl
                    .doors
                    .iter()
                    .find(|d| d.tx == ux && d.ty == uy)
                    .is_some_and(|d| !puzzles_done[(d.required_puzzle_room - 1) as usize]),
                _ => false,
            }
        };
        let line_clear = |a: Vec2, b: Vec2| -> bool {
            let d = b.sub(a);
            let steps = (d.norm() / 4.0).ceil().max(1.0) as i32;
            for i in 1..steps {
                let p = a.add(d.scale(i as f32 / steps as f32));
                if is_solid(p.x, p.y) {
                    return false;
                }
            }
            true
        };
        let hits_wall = |x: f32, y: f32| -> bool {
            is_solid(x + 2.5, y + 2.5)
                || is_solid(x + 13.5, y + 2.5)
                || is_solid(x + 2.5, y + 13.5)
                || is_solid(x + 13.5, y + 13.5)
        };

        let mut engage_idx = None;
        for (idx, e) in self.enemies.iter_mut().enumerate() {
            let prev = e.alert_state;
            let (beep, combat_trig) = e.update(pc, torch_bright, dt, line_clear, hits_wall);
            if beep {
                if e.alert_state == EnemyAlertState::Chase {
                    self.spotted_count += 1;
                    self.sfx_queue.push("alert_chase");
                } else {
                    self.sfx_queue.push("alert_warn");
                }
            } else if prev == EnemyAlertState::Warning && e.alert_state == EnemyAlertState::Patrol {
                // calm down
            }
            if combat_trig && self.invuln_timer <= 0.0 && engage_idx.is_none() {
                engage_idx = Some(idx);
            }
        }

        if pressed & INPUT_LIGHT != 0 {
            if let Some(idx) = self.find_enemy_in_range(28.0) {
                engage_idx = Some(idx);
            }
        }
        if let Some(idx) = engage_idx {
            self.start_combat(idx);
        }

        self.update_camera();
    }

    fn update_combat(&mut self, dt: f32, pressed: u16) {
        let move_dir = (if self.input_mask & INPUT_RIGHT != 0 { 1.0 } else { 0.0 })
            - (if self.input_mask & INPUT_LEFT != 0 { 1.0 } else { 0.0 });
        let light = pressed & INPUT_LIGHT != 0;
        let heavy = pressed & INPUT_HEAVY != 0;
        let block = self.input_mask & INPUT_BLOCK != 0;
        let dash = pressed & INPUT_DASH != 0;

        let Some(mut combat) = self.combat.take() else {
            self.mode = MODE_EXPLORE;
            return;
        };
        let outcome = combat.update(
            dt,
            move_dir,
            light,
            heavy,
            block,
            dash,
            self.active_weapon,
            self.has_melee,
            self.god_mode,
            &mut self.ammo,
            &mut self.sfx_queue,
        );
        self.hp = combat.player_hp;

        match outcome {
            CombatOutcome::Ongoing => {
                self.combat = Some(combat);
            }
            CombatOutcome::Victory => {
                self.ammo += combat.mag_ammo;
                self.defeated_enemies.push(combat.enemy_id.to_string());
                let mut drop_pos = None;
                if let Some(e) = self.enemies.iter_mut().find(|e| e.id == combat.enemy_id) {
                    e.defeated = true;
                    e.hp = 0;
                    drop_pos = Some(e.pos);
                }
                let lvl = &self.levels[(self.current_level - 1) as usize];
                let mut dropped_clue = false;
                if let Some(sp) = lvl.enemies.iter().find(|s| s.id == combat.enemy_id) {
                    if let Some(clue) = &sp.clue {
                        if !self.collected_items.iter().any(|id| id == clue.id)
                            && !self.dropped_clues.iter().any(|(id, _, _)| id == clue.id)
                        {
                            let p = drop_pos.unwrap_or_else(|| {
                                let wp = sp.waypoints[0];
                                Vec2::new((wp.0 * TILE_SIZE) as f32, (wp.1 * TILE_SIZE) as f32)
                            });
                            self.dropped_clues.push((clue.id.to_string(), p.x, p.y));
                            dropped_clue = true;
                        }
                    }
                }
                self.mode = MODE_EXPLORE;
                self.combat_outcome_last = 1;
                if combat.enemy_kind == 6 {
                    self.set_toast("Ilmuwan Gila tumbang! Dekati Crest dan tekan [E] untuk membebaskannya.");
                } else if dropped_clue {
                    self.set_toast(&format!("{} dikalahkan & menjatuhkan Clue Terminal! Tekan [E] untuk mengambil.", combat.enemy_name));
                } else {
                    self.set_toast(&format!("{} dikalahkan!", combat.enemy_name));
                }
            }
            CombatOutcome::Defeat => {
                self.ammo += combat.mag_ammo;
                self.mode = MODE_GAME_OVER;
                self.combat_outcome_last = 2;
                self.set_toast("Kroyte tumbang...");
            }
            CombatOutcome::Fled => {
                self.ammo += combat.mag_ammo;
                self.mode = MODE_EXPLORE;
                self.combat_outcome_last = 3;
            }
        }
    }

    fn compute_quests(&self) -> Vec<QuestItem> {
        let q = |text: &str, done: bool| QuestItem {
            text: text.to_string(),
            done,
        };
        let has_collected = |id: &str| self.collected_items.iter().any(|x| x == id);
        let enemy_down = |id: &str| self.defeated_enemies.iter().any(|x| x == id);
        match self.current_level {
            1 => vec![
                q("Ambil Baterai cadangan", has_collected("sl1_bat_1") || has_collected("sl1_bat_2")),
                q("Ambil Pipa Besi (Melee)", self.has_melee),
                q("Selesaikan Terminal T01", self.puzzles_done[0]),
                q("Gunakan Lift ke SL-2", self.unlocked_level >= 2 && self.current_level > 1),
            ],
            2 => vec![
                q("Selesaikan Terminal T03 (Buka Cache)", self.puzzles_done[1]),
                q("Ambil Handgun di ruang cache", self.has_handgun),
                q("Selesaikan Terminal T04 (Buka Lift SL-3)", self.puzzles_done[2]),
            ],
            3 => vec![
                q("Selesaikan Terminal T05 (Buka Cache)", self.puzzles_done[3]),
                q("Putar Audio Log Subjek 06", self.audio_log_sl3),
                q("Kalibrasi T07 & Verifikasi T11", self.puzzles_done[4] && self.puzzles_done[5]),
            ],
            4 => vec![
                q("Lewati / kalahkan Subjek 03", enemy_down("sl4_subj_3") || self.puzzles_done[6]),
                q("Selesaikan Terminal T01-B (Buka Lift SL-5)", self.puzzles_done[6]),
            ],
            5 => vec![
                q("Lewati / kalahkan Subjek 04", enemy_down("sl5_subj_4") || self.puzzles_done[7]),
                q("Selesaikan Terminal T03-B (Buka Lift SL-6)", self.puzzles_done[7]),
            ],
            6 => vec![
                q("Lewati / kalahkan Subjek 05", enemy_down("sl6_subj_5") || self.puzzles_done[8]),
                q("Selesaikan Terminal T04-B (Segel Core Chamber)", self.puzzles_done[8]),
            ],
            7 => vec![
                q("Kalahkan Ilmuwan Gila", enemy_down("sl7_scientist")),
                q("Dekati Crest dan tekan [E] untuk membebaskannya", self.game_won),
            ],
            _ => vec![],
        }
    }

    fn compute_prompt(&self) -> UiPrompt {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let pc = self.player_center();

        for (cid, cx, cy) in &self.dropped_clues {
            if pc.sub(Vec2::new(*cx + 8.0, *cy + 8.0)).norm() <= 22.0 {
                let code = self.find_clue_code(cid).unwrap_or("Terminal");
                return UiPrompt {
                    kind: "pickup",
                    label: format!("[E] Ambil Clue ({code})"),
                    room: 0,
                    code: String::new(),
                };
            }
        }

        for p in &lvl.pickups {
            if self.collected_items.iter().any(|id| id == p.id) {
                continue;
            }
            let dist = pc.sub(Vec2::new((p.tx * TILE_SIZE + 8) as f32, (p.ty * TILE_SIZE + 8) as f32)).norm();
            if dist <= 20.0 {
                let lbl = match p.kind {
                    PickupKind::Battery => "[E] Ambil Baterai",
                    PickupKind::MeleePipe => "[E] Ambil Pipa Besi",
                    PickupKind::Handgun => "[E] Ambil Handgun",
                    PickupKind::Ammo => "[E] Ambil Ammo",
                    PickupKind::AudioLogSl3 => "[E] Putar Audio Log",
                    PickupKind::Medkit => "[E] Ambil Medkit (+HP)",
                    PickupKind::Map => "[E] Ambil Peta Lantai",
                };
                return UiPrompt {
                    kind: "pickup",
                    label: lbl.to_string(),
                    room: 0,
                    code: String::new(),
                };
            }
        }

        for tm in &lvl.terminals {
            let dist = pc.sub(Vec2::new((tm.tx * TILE_SIZE + 8) as f32, (tm.ty * TILE_SIZE + 8) as f32)).norm();
            if dist <= 24.0 {
                let done = self.puzzles_done[(tm.room - 1) as usize];
                return UiPrompt {
                    kind: "terminal",
                    label: if done {
                        format!("[E] Terminal {} (Selesai)", tm.code)
                    } else {
                        format!("[E] Akses Terminal {}", tm.code)
                    },
                    room: tm.room,
                    code: tm.code.to_string(),
                };
            }
        }

        let cur_tx = (pc.x.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_W as i32 - 1) as usize;
        let cur_ty = (pc.y.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_H as i32 - 1) as usize;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let nx = (cur_tx as i32 + dx).clamp(0, MAP_W as i32 - 1) as usize;
                let ny = (cur_ty as i32 + dy).clamp(0, MAP_H as i32 - 1) as usize;
                if lvl.tiles[ny][nx] == TILE_ELEVATOR {
                    return UiPrompt {
                        kind: "elevator",
                        label: "[E] Gunakan Lift".to_string(),
                        room: 0,
                        code: String::new(),
                    };
                }
                if lvl.tiles[ny][nx] == TILE_CREST {
                    return UiPrompt {
                        kind: "crest",
                        label: "[E] Bebaskan Crest".to_string(),
                        room: 0,
                        code: String::new(),
                    };
                }
            }
        }

        if let Some(idx) = self.find_enemy_in_range(26.0) {
            return UiPrompt {
                kind: "enemy",
                label: format!("[J] Lawan {}", self.enemies[idx].name),
                room: 0,
                code: String::new(),
            };
        }

        UiPrompt {
            kind: "",
            label: String::new(),
            room: 0,
            code: String::new(),
        }
    }

    fn render(&mut self) {
        let lvl = &self.levels[(self.current_level - 1) as usize];
        let puzzles_done = self.puzzles_done;
        let is_solid_tile = |tx: usize, ty: usize| -> bool {
            if tx >= MAP_W || ty >= MAP_H {
                return true;
            }
            match lvl.tiles[ty][tx] {
                TILE_WALL | TILE_TERMINAL => true,
                TILE_DOOR => lvl
                    .doors
                    .iter()
                    .find(|d| d.tx == tx && d.ty == ty)
                    .is_some_and(|d| !puzzles_done[(d.required_puzzle_room - 1) as usize]),
                _ => false,
            }
        };

        if self.mode == MODE_COMBAT {
            if let Some(c) = &self.combat {
                gfx::render_combat(
                    &mut self.buffer,
                    c,
                    lvl,
                    self.active_weapon,
                    self.has_melee,
                    self.ammo,
                    self.tick,
                );
                return;
            }
        }

        gfx::render_explore(
            &mut self.buffer,
            lvl,
            self.cam_x,
            self.cam_y,
            self.player_pos,
            self.torch_dir,
            self.torch_on,
            self.battery,
            self.debug_light,
            self.tick,
            self.player_vel.norm() > 0.05,
            self.puzzles_done,
            &self.collected_items,
            &self.dropped_clues,
            &self.enemies,
            &is_solid_tile,
            self.sprites.as_ref(),
            !self.hero_overlay,
        );
    }
}

// ======================================================
// 6 TOPIK ALJABAR LINEAR (T01, T03, T04, T05, T07, T11)
// Diverifikasi baik di WASM maupun di sisi Server!
// ======================================================
#[derive(Serialize)]
struct Field {
    label: String,
}

#[derive(Serialize)]
struct Problem {
    topic: &'static str,
    title: &'static str,
    prompt: &'static str,
    fields: Vec<Field>,
}

fn problem(room: u32) -> Problem {
    let (topic, title, prompt, labels, shape) = match room {
        // Room 1 -> T01 (SL-1: Buka lift ke SL-2)
        1 => (
            "T01",
            "Kalibrasi Matriks Kartu Akses (SL-1)",
            "Diberikan A = [[2, 1, 0], [1, 3, -1]] dan v = [2, -1, 3]^T. Hitung hasil kali A·v dan seluruh entri transpos A^T.",
            &["(A·v)[1]", "(A·v)[2]"][..],
            Some(("Aᵀ", 3, 2)),
        ),
        // Room 2 -> T03 (SL-2: Buka cache Handgun)
        2 => (
            "T03",
            "Dekripsi Kunci Cache Handgun (SL-2)",
            "A = [[0,2,0],[1,3,0],[0,1,1]]. Hitung determinan A dan entri invers A⁻¹ dengan eliminasi Gauss-Jordan (gunakan titik desimal).",
            &["det(A)"][..],
            Some(("A⁻¹", 3, 3)),
        ),
        // Room 3 -> T04 (SL-2: Buka lift ke SL-3)
        3 => (
            "T04",
            "Stabilizer SPL Non-Homogen (SL-2)",
            "I: x + 2y = 0, 2x − y = 5. II: x + 2y = 3, 2x + 4y = 6. III: x + 2y = 3, 2x + 4y = 7. Tulis jenis tiap SPL ('unik' / 'tak hingga' / 'tidak konsisten') dan solusi I.",
            &["Jenis I", "x (I)", "y (I)", "Jenis II", "Jenis III"][..],
            None,
        ),
        // Room 4 -> T05 (SL-3: Buka cache Audio Log)
        4 => (
            "T05",
            "Bypass Listrik SPL Homogen (SL-3)",
            "Sistem homogen B·x = 0 dengan B = [[1, 2, -1], [2, 4, -2]]. Masukkan satu vektor solusi bukan nol [x, y, z] sehingga B·x = 0.",
            &["x", "y", "z"][..],
            None,
        ),
        // Room 5 -> T07 (SL-3: Orientasi motor lift)
        5 => (
            "T07",
            "Orientasi Vektor Motor Lift (SL-3)",
            "Torsi motor lift mengikuti a × b, dengan a = (2, -1, 3) dan b = (1, 4, -2). Masukkan ketiga komponen [x, y, z] sesuai kaidah tangan kanan.",
            &["x", "y", "z"][..],
            None,
        ),
        // Room 6 -> T11 (SL-3: Validasi arsip & buka SL-4)
        6 => (
            "T11",
            "Verifikasi Rank & Nulitas Arsip (SL-3)",
            "A = [[1, 2, -1], [2, 4, -2]]. Hitung rank, nulitas, dan semua entri transpos Aᵀ.",
            &["Rank", "Nulitas"][..],
            Some(("Aᵀ", 3, 2)),
        ),
        // Room 7 -> T01-B (SL-4: Buka lift ke SL-5)
        7 => (
            "T01",
            "Kalibrasi Kunci Lift SL-4",
            "Diberikan A = [[1, 2], [3, -1]] dan v = [4, -2]^T. Hitung hasil kali A·v dan transpos A^T.",
            &["(A·v)[1]", "(A·v)[2]"][..],
            Some(("Aᵀ", 2, 2)),
        ),
        // Room 8 -> T03-B (SL-5: Buka lift ke SL-6)
        8 => (
            "T03",
            "Dekripsi Karantina SL-5",
            "A = [[1, 0, 2], [0, 1, 0], [0, 0, 2]]. Hitung det(A) dan seluruh entri invers A⁻¹ (gunakan titik desimal).",
            &["det(A)"][..],
            Some(("A⁻¹", 3, 3)),
        ),
        // Room 9 -> T04-B (SL-6: Buka segel Core Chamber SL-7)
        9 => (
            "T04",
            "Override Segel Core Chamber (SL-6)",
            "I: x + y = 5, x − y = 1. II: 2x − y = 4, 4x − 2y = 8. III: x + y = 2, x + y = 5. Tulis jenis tiap SPL dan solusi I.",
            &["Jenis I", "x (I)", "y (I)", "Jenis II", "Jenis III"][..],
            None,
        ),
        _ => ("", "Tidak dikenal", "Terminal tidak dikenal.", &[][..], None),
    };
    let mut fields: Vec<_> = labels
        .iter()
        .map(|s| Field {
            label: s.to_string(),
        })
        .collect();
    if let Some((name, rows, cols)) = shape {
        for i in 1..=rows {
            for j in 1..=cols {
                fields.push(Field {
                    label: format!("{name} [{i},{j}]"),
                });
            }
        }
    }
    Problem {
        topic,
        title,
        prompt,
        fields,
    }
}

#[wasm_bindgen]
pub fn lab_problem(room: u32) -> String {
    serde_json::to_string(&problem(room)).expect("serializable problem")
}

fn numbers(fields: &[String]) -> Option<Vec<f64>> {
    fields
        .iter()
        .map(|s| s.trim().parse::<f64>().ok().filter(|x| x.is_finite()))
        .collect()
}

fn near(x: f64, y: f64) -> bool {
    (x - y).abs() <= EPS
}

fn matches_values(fields: &[String], expected: &[f64]) -> bool {
    fields.len() == expected.len()
        && numbers(fields).is_some_and(|v| v.iter().zip(expected).all(|(&x, &y)| near(x, y)))
}

fn kind(solution: &NonHomogenSolution) -> &'static str {
    match solution {
        NonHomogenSolution::Unique(_) => "unik",
        NonHomogenSolution::Infinite => "tak hingga",
        NonHomogenSolution::Inconsistent => "tidak konsisten",
    }
}

fn kernel_vector(a: &Matrix, v: &[f64]) -> bool {
    if v.len() != a.cols || !v.iter().all(|x| x.is_finite()) {
        return false;
    }
    let scale = v.iter().map(|x| x.abs()).fold(0.0, f64::max);
    scale > 0.0
        && (0..a.rows).all(|i| near((0..a.cols).map(|j| a.get(i, j) * (v[j] / scale)).sum(), 0.0))
}

#[wasm_bindgen]
pub fn lab_check(room: u32, answers_json: &str) -> bool {
    let Ok(fields) = serde_json::from_str::<Vec<String>>(answers_json) else {
        return false;
    };
    if fields.len() != problem(room).fields.len() {
        return false;
    }
    match room {
        1 => {
            // T01: A * v and A^T
            let a = Matrix::new(2, 3, vec![2., 1., 0., 1., 3., -1.]);
            let v = Matrix::new(3, 1, vec![2., -1., 3.]);
            let Some(prod) = a.multiply(&v) else { return false; };
            let t = a.transpose();
            matches_values(&fields[..2], &prod.data) && matches_values(&fields[2..], &t.data)
        }
        2 => {
            // T03: det + inverse Gauss-Jordan
            let a = Matrix::new(3, 3, vec![0., 2., 0., 1., 3., 0., 0., 1., 1.]);
            let (Some(det), Some(inv)) = (a.det_obe(), a.inverse_gauss_jordan()) else {
                return false;
            };
            matches_values(&fields[..1], &[det]) && matches_values(&fields[1..], &inv.data)
        }
        3 => {
            // T04: SPL non-homogen 3 tipe
            let a = Matrix::new(2, 2, vec![1., 2., 2., -1.]);
            let b = Matrix::new(2, 2, vec![1., 2., 2., 4.]);
            let first = solve_spl_non_homogen(&a, &[0., 5.]);
            let second = solve_spl_non_homogen(&b, &[3., 6.]);
            let third = solve_spl_non_homogen(&b, &[3., 7.]);
            for (i, s) in [(0, &first), (3, &second), (4, &third)] {
                if !fields[i].trim().eq_ignore_ascii_case(kind(s)) {
                    return false;
                }
            }
            let NonHomogenSolution::Unique(x) = first else {
                return false;
            };
            matches_values(&fields[1..3], &x)
        }
        4 => {
            // T05: SPL homogen
            let b = Matrix::new(2, 3, vec![1., 2., -1., 2., 4., -2.]);
            let HomogenSolution::NonTrivial(w) = solve_spl_homogen(&b) else {
                return false;
            };
            kernel_vector(&b, &w)
                && numbers(&fields).is_some_and(|v| kernel_vector(&b, &v))
        }
        5 => {
            // T07: Cross product 3D
            let cross = cross_product_3d([2., -1., 3.], [1., 4., -2.]);
            cross.iter().any(|x| x.abs() > EPS) && matches_values(&fields, &cross)
        }
        6 => {
            // T11: Rank, nulitas, transpos
            let a = Matrix::new(2, 3, vec![1., 2., -1., 2., 4., -2.]);
            let (rank, nullity) = a.rank_and_nullity();
            let t = a.transpose();
            matches_values(&fields[..2], &[rank as f64, nullity as f64])
                && matches_values(&fields[2..], &t.data)
        }
        7 => {
            // T01-B (SL-4)
            let a = Matrix::new(2, 2, vec![1., 2., 3., -1.]);
            let v = Matrix::new(2, 1, vec![4., -2.]);
            let Some(prod) = a.multiply(&v) else { return false; };
            let t = a.transpose();
            matches_values(&fields[..2], &prod.data) && matches_values(&fields[2..], &t.data)
        }
        8 => {
            // T03-B (SL-5)
            let a = Matrix::new(3, 3, vec![1., 0., 2., 0., 1., 0., 0., 0., 2.]);
            let (Some(det), Some(inv)) = (a.det_obe(), a.inverse_gauss_jordan()) else {
                return false;
            };
            matches_values(&fields[..1], &[det]) && matches_values(&fields[1..], &inv.data)
        }
        9 => {
            // T04-B (SL-6)
            let a = Matrix::new(2, 2, vec![1., 1., 1., -1.]);
            let b = Matrix::new(2, 2, vec![2., -1., 4., -2.]);
            let c = Matrix::new(2, 2, vec![1., 1., 1., 1.]);
            let first = solve_spl_non_homogen(&a, &[5., 1.]);
            let second = solve_spl_non_homogen(&b, &[4., 8.]);
            let third = solve_spl_non_homogen(&c, &[2., 5.]);
            for (i, s) in [(0, &first), (3, &second), (4, &third)] {
                if !fields[i].trim().eq_ignore_ascii_case(kind(s)) {
                    return false;
                }
            }
            let NonHomogenSolution::Unique(x) = first else {
                return false;
            };
            matches_values(&fields[1..3], &x)
        }
        _ => false,
    }
}

#[cfg(test)]
mod panel_tests {
    use super::*;

    #[test]
    fn all_six_topics_verify_correctly() {
        // T01: A·v = [3, -4], A^T = [2,1, 1,3, 0,-1]
        assert!(lab_check(
            1,
            &serde_json::to_string(&["3", "-4", "2", "1", "1", "3", "0", "-1"]).unwrap()
        ));
        // T03: det = -2, inv = [[-1.5,1,0],[0.5,0,0],[-0.5,0,1]]
        assert!(lab_check(
            2,
            &serde_json::to_string(&["-2", "-1.5", "1", "0", "0.5", "0", "0", "-0.5", "0", "1"]).unwrap()
        ));
        // T04: unik, x=2, y=-1, tak hingga, tidak konsisten
        assert!(lab_check(
            3,
            &serde_json::to_string(&["unik", "2", "-1", "tak hingga", "tidak konsisten"]).unwrap()
        ));
        // T05: [-2, 1, 0] satisfies x + 2y - z = 0
        assert!(lab_check(4, &serde_json::to_string(&["-2", "1", "0"]).unwrap()));
        assert!(!lab_check(4, &serde_json::to_string(&["0", "0", "0"]).unwrap()));
        // T07: (2,-1,3) x (1,4,-2) = (-10, 7, 9)
        assert!(lab_check(5, &serde_json::to_string(&["-10", "7", "9"]).unwrap()));
        // T11: rank=1, nullity=2, A^T = [1,2, 2,4, -1,-2]
        assert!(lab_check(
            6,
            &serde_json::to_string(&["1", "2", "1", "2", "2", "4", "-1", "-2"]).unwrap()
        ));
    }

    #[test]
    fn combat_t01_matrix_multiplier_works() {
        let c = CombatState::start("test", "Subjek 01", 1, 80, 100, 6, 0.12);
        let light = c.compute_attack_vector(WEAPON_MELEE, true, false);
        let heavy = c.compute_attack_vector(WEAPON_MELEE, true, true);
        assert!(heavy[0] > light[0]);
        assert!(heavy[2] > light[2]);
    }

    #[test]
    fn sl4_to_sl6_terminals_and_boss_regen_work() {
        // Room 7 (SL-4 T01-B): A=[[1,2],[3,-1]], v=[4,-2]^T -> A*v=[0, 14], A^T=[1,3, 2,-1]
        assert!(lab_check(
            7,
            &serde_json::to_string(&["0", "14", "1", "3", "2", "-1"]).unwrap()
        ));
        // Room 8 (SL-5 T03-B): A=[[1,0,2],[0,1,0],[0,0,2]] -> det=2, inv=[[1,0,-1],[0,1,0],[0,0,0.5]]
        assert!(lab_check(
            8,
            &serde_json::to_string(&["2", "1", "0", "-1", "0", "1", "0", "0", "0", "0.5"]).unwrap()
        ));
        // Room 9 (SL-6 T04-B): unik (3, 2), tak hingga, tidak konsisten
        assert!(lab_check(
            9,
            &serde_json::to_string(&["unik", "3", "2", "tak hingga", "tidak konsisten"]).unwrap()
        ));

        // Adaptive regeneration for Ilmuwan Gila (kind = 6)
        let mut c = CombatState::start("sl7_scientist", "Ilmuwan Gila", 6, 220, 100, 6, 0.0);
        c.enemy_hp = 180;
        let mut ammo = 0;
        let mut sfx = Vec::new();
        for _ in 0..30 {
            c.update(0.05, 0.0, false, false, false, false, WEAPON_MELEE, true, false, &mut ammo, &mut sfx);
        }
        assert!(c.enemy_hp > 180);

        // God Mode: 0 damage taken & 1-hit kill
        let mut g = CombatState::start("sl7_scientist", "Ilmuwan Gila", 6, 220, 100, 6, 0.0);
        g.enemy_x = g.player_x + 30.0;
        g.update(0.05, 0.0, true, false, false, false, WEAPON_MELEE, true, true, &mut ammo, &mut sfx);
        for _ in 0..5 {
            g.update(0.05, 0.0, false, false, false, false, WEAPON_MELEE, true, true, &mut ammo, &mut sfx);
        }
        assert_eq!(g.enemy_hp, 0);
        assert_eq!(g.outcome, CombatOutcome::Victory);
        assert_eq!(g.player_hp, 100);
    }

    #[test]
    fn enemy_roaming_moves_xy_and_drops_clue_on_defeat() {
        let mut eng = GameEngine::new();
        let start_pos = eng.enemies[0].pos;
        // Simulasikan beberapa detik patroli roaming SL-1
        for _ in 0..400 {
            eng.enemies[0].update(
                Vec2::new(0.0, 0.0),
                false,
                0.016,
                |_, _| false,
                |_, _| false,
            );
        }
        let moved = eng.enemies[0].pos.sub(start_pos);
        assert!(moved.x.abs() > 1.0 || moved.y.abs() > 1.0);

        // Kalahkan musuh SL-1 via god mode combat -> drop clue -> ambil clue
        eng.set_god_mode(true);
        eng.start_combat(0);
        eng.combat.as_mut().unwrap().enemy_x = 105.0;
        eng.set_input(INPUT_LIGHT);
        for _ in 0..10 {
            eng.step(0.05);
        }
        assert_eq!(eng.mode, MODE_EXPLORE);
        assert_eq!(eng.dropped_clues.len(), 1);
        let (_, cx, cy) = eng.dropped_clues[0];
        eng.player_pos = Vec2::new(cx, cy);
        let res = eng.interact();
        assert!(res.contains("pickup"));
        assert!(eng.dropped_clues.is_empty());
        assert!(!eng.collect_clue_infos().is_empty());
    }

    #[test]
    fn map_item_required_per_sublevel_and_updates_dynamically() {
        let mut eng = GameEngine::new();
        // Awal SL-1: belum punya map
        let snap1: serde_json::Value = serde_json::from_str(&eng.get_map_state_json()).unwrap();
        assert_eq!(snap1["has_map"], false);
        assert_eq!(snap1["level"], 1);
        assert_eq!(snap1["tiles"].as_array().unwrap().len(), MAP_W * MAP_H);

        // Ambil item Map SL-1 di (9, 3)
        eng.player_pos = Vec2::new((9 * TILE_SIZE) as f32, (3 * TILE_SIZE) as f32);
        let res = eng.interact();
        assert!(res.contains("pickup"));
        let snap2: serde_json::Value = serde_json::from_str(&eng.get_map_state_json()).unwrap();
        assert_eq!(snap2["has_map"], true);
        // Item map sudah tidak ada di daftar pickups
        assert!(!snap2["pickups"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["kind"] == "map"));

        // Pindah ke SL-2: harus mencari map SL-2 lagi
        eng.dev_jump_level(2);
        let snap3: serde_json::Value = serde_json::from_str(&eng.get_map_state_json()).unwrap();
        assert_eq!(snap3["level"], 2);
        assert_eq!(snap3["has_map"], false);
        assert_eq!(snap3["doors"][0]["locked"], true);

        // Saat puzzle T03 selesai, pintu SL-2 di map state langsung berubah dinamis jadi terbuka
        eng.mark_puzzle_solved(2);
        let snap4: serde_json::Value = serde_json::from_str(&eng.get_map_state_json()).unwrap();
        assert_eq!(snap4["doors"][0]["locked"], false);
    }

    #[test]
    fn hd_overlay_world_getters_and_idle_sweep_work() {
        let mut eng = GameEngine::new();
        eng.set_hero_overlay(true);
        let static_val: serde_json::Value = serde_json::from_str(&eng.get_world_static_json()).unwrap();
        assert_eq!(static_val["level"], 1);
        assert_eq!(static_val["tiles"].as_array().unwrap().len(), MAP_W * MAP_H);

        let dyn_val: serde_json::Value = serde_json::from_str(&eng.get_world_dynamic_json()).unwrap();
        assert_eq!(dyn_val["mode"], MODE_EXPLORE);
        assert_eq!(dyn_val["debug_light"], false);
        assert!(dyn_val["dropped_clues"].is_array());

        let view0: serde_json::Value = serde_json::from_str(&eng.get_player_view_json()).unwrap();
        assert_eq!(view0["sweeping"], false);

        // Diam lebih dari SWEEP_DELAY -> senter mulai menyapu otomatis
        for _ in 0..30 {
            eng.step(0.05);
        }
        let view1: serde_json::Value = serde_json::from_str(&eng.get_player_view_json()).unwrap();
        assert_eq!(view1["sweeping"], true);
        let aim_y = view1["aim"][1].as_f64().unwrap();
        assert!(aim_y.abs() > 0.05, "senter harus menyapu saat diam");

        // Membidik manual menghentikan sapuan otomatis
        eng.set_aim_dir(0.0, 1.0);
        let view2: serde_json::Value = serde_json::from_str(&eng.get_player_view_json()).unwrap();
        assert_eq!(view2["sweeping"], false);
    }
}
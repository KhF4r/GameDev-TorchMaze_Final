use crate::ai::{Enemy, EnemyAlertState};
use crate::combat::{CombatState, GROUND_Y, WEAPON_HANDGUN, WEAPON_MELEE};
use crate::levels::{
    LevelDef, PickupKind, MAP_H, MAP_W, TILE_CREST, TILE_DOOR, TILE_ELEVATOR, TILE_GRATE,
    TILE_SIZE, TILE_TERMINAL, TILE_WALL,
};
use crate::linalg::Vec2;
use crate::sprites::{self, SpriteAtlas};
use std::f32::consts::TAU;

pub const WIDTH: usize = 320;
pub const HEIGHT: usize = 180;
pub const TORCH_FOV_DEG: f32 = 66.0;
pub const TORCH_RANGE: f32 = 94.0;
pub const EMERGENCY_RADIUS: f32 = 24.0;
const RAY_COUNT: usize = 72;

#[inline]
pub fn put_px(buf: &mut [u8], x: i32, y: i32, rgb: [u8; 3]) {
    if x >= 0 && x < WIDTH as i32 && y >= 0 && y < HEIGHT as i32 {
        let i = (y as usize * WIDTH + x as usize) * 4;
        buf[i] = rgb[0];
        buf[i + 1] = rgb[1];
        buf[i + 2] = rgb[2];
        buf[i + 3] = 255;
    }
}

#[inline]
pub fn blend_px(buf: &mut [u8], x: i32, y: i32, rgb: [u8; 3], alpha: f32) {
    if x >= 0 && x < WIDTH as i32 && y >= 0 && y < HEIGHT as i32 {
        let a = alpha.clamp(0.0, 1.0);
        let i = (y as usize * WIDTH + x as usize) * 4;
        buf[i] = (buf[i] as f32 * (1.0 - a) + rgb[0] as f32 * a) as u8;
        buf[i + 1] = (buf[i + 1] as f32 * (1.0 - a) + rgb[1] as f32 * a) as u8;
        buf[i + 2] = (buf[i + 2] as f32 * (1.0 - a) + rgb[2] as f32 * a) as u8;
        buf[i + 3] = 255;
    }
}

pub fn fill_rect(buf: &mut [u8], x: i32, y: i32, w: i32, h: i32, rgb: [u8; 3]) {
    let x0 = x.max(0);
    let y0 = y.max(0);
    let x1 = (x + w).min(WIDTH as i32);
    let y1 = (y + h).min(HEIGHT as i32);
    for py in y0..y1 {
        let row = py as usize * WIDTH * 4;
        for px in x0..x1 {
            let i = row + px as usize * 4;
            buf[i] = rgb[0];
            buf[i + 1] = rgb[1];
            buf[i + 2] = rgb[2];
            buf[i + 3] = 255;
        }
    }
}

pub fn clear(buf: &mut [u8], rgb: [u8; 3]) {
    for chunk in buf.chunks_exact_mut(4) {
        chunk[0] = rgb[0];
        chunk[1] = rgb[1];
        chunk[2] = rgb[2];
        chunk[3] = 255;
    }
}

fn draw_line(buf: &mut [u8], mut x0: i32, mut y0: i32, x1: i32, y1: i32, rgb: [u8; 3]) {
    let dx = (x1 - x0).abs();
    let sx = if x0 < x1 { 1 } else { -1 };
    let dy = -(y1 - y0).abs();
    let sy = if y0 < y1 { 1 } else { -1 };
    let mut err = dx + dy;
    loop {
        put_px(buf, x0, y0, rgb);
        if x0 == x1 && y0 == y1 {
            break;
        }
        let e2 = 2 * err;
        if e2 >= dy {
            err += dy;
            x0 += sx;
        }
        if e2 <= dx {
            err += dx;
            y0 += sy;
        }
    }
}

fn draw_circle(buf: &mut [u8], cx: i32, cy: i32, r: i32, rgb: [u8; 3]) {
    for dy in -r..=r {
        for dx in -r..=r {
            if dx * dx + dy * dy <= r * r {
                put_px(buf, cx + dx, cy + dy, rgb);
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn render_explore(
    buf: &mut [u8],
    level: &LevelDef,
    cam_x: f32,
    cam_y: f32,
    player_pos: Vec2,
    torch_dir: Vec2,
    torch_on: bool,
    battery: f32,
    debug_light: bool,
    tick: u32,
    moving: bool,
    puzzles_done: [bool; 9],
    collected_ids: &[String],
    dropped_clues: &[(String, f32, f32)],
    enemies: &[Enemy],
    is_solid_tile: &dyn Fn(usize, usize) -> bool,
    sprite_atlas: Option<&SpriteAtlas>,
    draw_player_body: bool,
) {
    clear(buf, [8, 10, 14]);
    let pal = level.palette;

    // 1. Tilemap dengan scrolling kamera
    let start_tx = (cam_x.floor() as i32 / TILE_SIZE as i32).max(0) as usize;
    let end_tx = (((cam_x + WIDTH as f32).ceil() as i32 / TILE_SIZE as i32) + 1)
        .clamp(0, MAP_W as i32) as usize;
    let start_ty = (cam_y.floor() as i32 / TILE_SIZE as i32).max(0) as usize;
    let end_ty = (((cam_y + HEIGHT as f32).ceil() as i32 / TILE_SIZE as i32) + 1)
        .clamp(0, MAP_H as i32) as usize;

    for ty in start_ty..end_ty {
        for tx in start_tx..end_tx {
            let sx = (tx * TILE_SIZE) as i32 - cam_x.round() as i32;
            let sy = (ty * TILE_SIZE) as i32 - cam_y.round() as i32;
            let t = level.tiles[ty][tx];
            match t {
                TILE_WALL => {
                    fill_rect(buf, sx, sy, 16, 16, pal.wall_face);
                    fill_rect(buf, sx, sy, 16, 10, pal.wall_top);
                    fill_rect(buf, sx, sy, 16, 1, [pal.wall_top[0].saturating_add(22), pal.wall_top[1].saturating_add(22), pal.wall_top[2].saturating_add(22)]);
                    fill_rect(buf, sx, sy + 10, 16, 1, [14, 16, 22]);
                    // Panel seam / rivets
                    if (tx + ty) % 3 == 0 {
                        fill_rect(buf, sx + 3, sy + 3, 10, 4, [pal.wall_top[0].saturating_sub(14), pal.wall_top[1].saturating_sub(14), pal.wall_top[2].saturating_sub(14)]);
                        put_px(buf, sx + 4, sy + 4, pal.accent);
                    }
                }
                TILE_GRATE => {
                    fill_rect(buf, sx, sy, 16, 16, [18, 22, 28]);
                    for gx in (2..15).step_by(3) {
                        fill_rect(buf, sx + gx, sy + 1, 1, 14, pal.wall_top);
                    }
                    fill_rect(buf, sx, sy, 16, 1, pal.wall_face);
                    fill_rect(buf, sx, sy + 15, 16, 1, pal.wall_face);
                }
                TILE_ELEVATOR => {
                    fill_rect(buf, sx, sy, 16, 16, [52, 60, 72]);
                    fill_rect(buf, sx + 1, sy + 1, 14, 14, [32, 38, 48]);
                    fill_rect(buf, sx + 2, sy + 2, 5, 12, [68, 78, 92]);
                    fill_rect(buf, sx + 9, sy + 2, 5, 12, [68, 78, 92]);
                    fill_rect(buf, sx + 7, sy + 2, 2, 12, [18, 22, 28]);
                    let blink = if (tick / 18) % 2 == 0 { [255, 210, 90] } else { [150, 120, 48] };
                    fill_rect(buf, sx + 6, sy, 4, 2, blink);
                }
                TILE_DOOR => {
                    let locked = is_solid_tile(tx, ty);
                    fill_rect(buf, sx, sy, 16, 16, pal.floor_b);
                    if locked {
                        fill_rect(buf, sx, sy + 3, 16, 10, [48, 34, 38]);
                        fill_rect(buf, sx + 1, sy + 4, 14, 8, [96, 52, 58]);
                        fill_rect(buf, sx + 1, sy + 7, 14, 2, [28, 20, 24]);
                        fill_rect(buf, sx + 6, sy + 5, 4, 2, [255, 70, 70]);
                    } else {
                        // Pintu terbuka: dua frame tipis di sisi
                        fill_rect(buf, sx, sy + 3, 2, 10, [74, 96, 86]);
                        fill_rect(buf, sx + 14, sy + 3, 2, 10, [74, 96, 86]);
                        fill_rect(buf, sx + 1, sy + 4, 1, 2, [90, 240, 140]);
                    }
                }
                TILE_TERMINAL => {
                    let term_done = level
                        .terminals
                        .iter()
                        .find(|tm| tm.tx == tx && tm.ty == ty)
                        .is_some_and(|tm| puzzles_done[(tm.room - 1) as usize]);
                    fill_rect(buf, sx, sy, 16, 16, pal.floor_a);
                    fill_rect(buf, sx + 2, sy + 2, 12, 12, [24, 30, 38]);
                    fill_rect(buf, sx + 3, sy + 3, 10, 7, if term_done { [38, 120, 78] } else { [34, 82, 118] });
                    let glow = if term_done {
                        [110, 255, 160]
                    } else if (tick / 14) % 2 == 0 {
                        [95, 225, 255]
                    } else {
                        [58, 165, 210]
                    };
                    fill_rect(buf, sx + 4, sy + 4, 8, 2, glow);
                    fill_rect(buf, sx + 4, sy + 7, 5, 1, glow);
                    fill_rect(buf, sx + 3, sy + 11, 10, 2, [74, 84, 98]);
                }
                TILE_CREST => {
                    // Meja ekstraksi Crest + boneka teddy bear putih kotor di dekatnya
                    fill_rect(buf, sx, sy, 16, 16, pal.floor_a);
                    fill_rect(buf, sx + 1, sy + 2, 14, 11, [54, 62, 74]);
                    fill_rect(buf, sx + 2, sy + 3, 12, 9, [205, 212, 224]);
                    // Sosok Crest
                    fill_rect(buf, sx + 4, sy + 4, 4, 4, [238, 204, 174]);
                    fill_rect(buf, sx + 8, sy + 4, 5, 6, [92, 124, 162]);
                    // Kabel ekstraksi & lampu monitor
                    put_px(buf, sx + 1, sy + 1, [90, 240, 170]);
                    draw_line(buf, sx, sy + 7, sx + 3, sy + 7, [160, 48, 60]);
                    // Boneka teddy bear putih kotor di lantai samping meja
                    fill_rect(buf, sx - 5, sy + 11, 5, 4, [214, 210, 204]);
                    put_px(buf, sx - 5, sy + 10, [190, 184, 176]);
                    put_px(buf, sx - 1, sy + 10, [190, 184, 176]);
                }
                _ => {
                    let c = if (tx + ty) % 2 == 0 { pal.floor_a } else { pal.floor_b };
                    fill_rect(buf, sx, sy, 16, 16, c);
                    // Garis nat ubin
                    let line = [c[0].saturating_sub(7), c[1].saturating_sub(7), c[2].saturating_sub(7)];
                    fill_rect(buf, sx, sy + 15, 16, 1, line);
                    fill_rect(buf, sx + 15, sy, 1, 16, line);
                }
            }
        }
    }

    // 2. Jejak kapas putih boneka teddy bear (Breadcrumb trail)
    for (idx, &(bx, by)) in level.breadcrumbs.iter().enumerate() {
        let sx = (bx - cam_x).round() as i32;
        let sy = (by - cam_y).round() as i32;
        put_px(buf, sx, sy, [238, 240, 246]);
        put_px(buf, sx + 1, sy, [252, 252, 255]);
        if idx % 2 == 0 {
            put_px(buf, sx, sy + 1, [205, 210, 224]);
        } else {
            put_px(buf, sx - 1, sy + 1, [215, 218, 232]);
        }
    }

    // 3. Pickups
    for p in &level.pickups {
        if collected_ids.iter().any(|id| id == p.id) {
            continue;
        }
        let bob = if (tick / 16) % 2 == 0 { 0 } else { -1 };
        let sx = (p.tx * TILE_SIZE + 8) as i32 - cam_x.round() as i32;
        let sy = (p.ty * TILE_SIZE + 8) as i32 - cam_y.round() as i32 + bob;
        match p.kind {
            PickupKind::Battery => {
                fill_rect(buf, sx - 3, sy - 4, 6, 8, [40, 46, 56]);
                fill_rect(buf, sx - 1, sy - 5, 2, 1, [190, 200, 215]);
                fill_rect(buf, sx - 2, sy - 2, 4, 5, [250, 214, 72]);
                fill_rect(buf, sx - 2, sy - 3, 4, 1, [110, 230, 140]);
            }
            PickupKind::MeleePipe => {
                draw_line(buf, sx - 5, sy + 4, sx + 4, sy - 5, [196, 206, 222]);
                draw_line(buf, sx - 4, sy + 4, sx + 5, sy - 5, [136, 148, 168]);
                fill_rect(buf, sx - 5, sy + 2, 3, 3, [186, 68, 56]);
            }
            PickupKind::Handgun => {
                fill_rect(buf, sx - 5, sy - 2, 10, 3, [160, 170, 188]);
                fill_rect(buf, sx - 5, sy + 1, 3, 4, [72, 56, 46]);
                put_px(buf, sx + 4, sy - 1, [255, 220, 110]);
            }
            PickupKind::Ammo => {
                fill_rect(buf, sx - 4, sy - 3, 8, 6, [120, 88, 48]);
                fill_rect(buf, sx - 3, sy - 2, 2, 4, [238, 198, 78]);
                fill_rect(buf, sx + 1, sy - 2, 2, 4, [238, 198, 78]);
            }
            PickupKind::AudioLogSl3 => {
                fill_rect(buf, sx - 5, sy - 4, 10, 8, [54, 44, 62]);
                fill_rect(buf, sx - 4, sy - 3, 8, 4, [224, 190, 130]);
                put_px(buf, sx - 2, sy - 1, [30, 24, 34]);
                put_px(buf, sx + 2, sy - 1, [30, 24, 34]);
                let rec = if (tick / 10) % 2 == 0 { [255, 72, 72] } else { [150, 40, 40] };
                put_px(buf, sx + 3, sy + 2, rec);
            }
            PickupKind::Medkit => {
                fill_rect(buf, sx - 5, sy - 4, 10, 8, [224, 230, 238]);
                fill_rect(buf, sx - 1, sy - 3, 2, 6, [220, 56, 68]);
                fill_rect(buf, sx - 3, sy - 1, 6, 2, [220, 56, 68]);
            }
            PickupKind::Map => {
                // Peta lipat cetak biru laboratorium dengan pin emas
                fill_rect(buf, sx - 5, sy - 4, 10, 8, [26, 56, 82]);
                fill_rect(buf, sx - 4, sy - 3, 3, 6, [72, 178, 224]);
                fill_rect(buf, sx - 1, sy - 2, 2, 6, [44, 128, 176]);
                fill_rect(buf, sx + 1, sy - 3, 3, 6, [92, 208, 246]);
                // Garis rute & penanda target di peta
                put_px(buf, sx - 3, sy - 1, [255, 224, 102]);
                put_px(buf, sx - 2, sy, [255, 224, 102]);
                put_px(buf, sx, sy, [255, 224, 102]);
                put_px(buf, sx + 2, sy - 1, [255, 110, 96]);
            }
        }
    }

    // 3b. Drop Clue Terminal dari musuh yang dikalahkan
    for (_cid, cx, cy) in dropped_clues {
        let bob = if (tick / 14) % 2 == 0 { 0 } else { -1 };
        let sx = (*cx + 8.0 - cam_x).round() as i32;
        let sy = (*cy + 8.0 - cam_y).round() as i32 + bob;
        fill_rect(buf, sx - 4, sy - 5, 8, 10, [246, 228, 152]);
        fill_rect(buf, sx - 3, sy - 3, 6, 1, [90, 74, 42]);
        fill_rect(buf, sx - 3, sy - 1, 5, 1, [90, 74, 42]);
        fill_rect(buf, sx - 3, sy + 1, 4, 1, [90, 74, 42]);
        let glint = if (tick / 10) % 2 == 0 { [104, 232, 255] } else { [255, 240, 120] };
        put_px(buf, sx + 2, sy - 4, glint);
    }

    // 4. Musuh (Patrol Guard / Subjek 01 / Subjek 02)
    for e in enemies {
        if e.defeated {
            continue;
        }
        let ex = (e.pos.x + 8.0 - cam_x).round() as i32;
        let ey = (e.pos.y + 8.0 - cam_y).round() as i32;
        draw_enemy_topdown(buf, ex, ey, e.kind, e.dir, tick);
    }

    // 5. Kroyte (top-down)
    let px = (player_pos.x + 8.0 - cam_x).round() as i32;
    let py = (player_pos.y + 8.0 - cam_y).round() as i32;
    if draw_player_body {
        draw_player(buf, px, py, torch_dir, moving, tick, sprite_atlas);
    }

    // 6. Pencahayaan Senter Kerucut 72-ray + Radius Darurat Baterai
    if !debug_light {
        apply_cone_lighting(
            buf,
            px as f32,
            py as f32,
            cam_x,
            cam_y,
            torch_dir,
            torch_on,
            battery,
            tick,
            is_solid_tile,
        );
    }

    // 7. Indikator di atas kegelapan: Warning `?` / `!` & label terminal dekat
    for e in enemies {
        if e.defeated {
            continue;
        }
        let ex = (e.pos.x + 8.0 - cam_x).round() as i32;
        let ey = (e.pos.y - 4.0 - cam_y).round() as i32;
        match e.alert_state {
            EnemyAlertState::Warning => {
                // Bar kuning kecil + ikon '?'
                fill_rect(buf, ex - 6, ey - 3, 12, 2, [34, 34, 34]);
                fill_rect(buf, ex - 6, ey - 3, (12.0 * e.alert_level) as i32, 2, [255, 214, 70]);
                draw_question_mark(buf, ex - 1, ey - 11, [255, 224, 90]);
            }
            EnemyAlertState::Chase => {
                draw_exclamation_mark(buf, ex - 1, ey - 10, [255, 70, 70]);
            }
            EnemyAlertState::Search => {
                draw_question_mark(buf, ex - 1, ey - 10, [255, 160, 70]);
            }
            EnemyAlertState::Patrol => {}
        }
    }

    // 8. Sinyal glow halus di terminal yang belum selesai, item peta, & drop clue
    for p in &level.pickups {
        if p.kind == PickupKind::Map && !collected_ids.iter().any(|id| id == p.id) && (tick / 16) % 2 == 0 {
            let mx = (p.tx * TILE_SIZE + 8) as i32 - cam_x.round() as i32;
            let my = (p.ty * TILE_SIZE + 8) as i32 - cam_y.round() as i32;
            blend_px(buf, mx, my, [104, 228, 255], 0.65);
            blend_px(buf, mx - 1, my, [255, 224, 102], 0.4);
            blend_px(buf, mx + 1, my, [255, 224, 102], 0.4);
        }
    }
    for (_cid, cx, cy) in dropped_clues {
        if (tick / 14) % 2 == 0 {
            let sx = (*cx + 8.0 - cam_x).round() as i32;
            let sy = (*cy + 8.0 - cam_y).round() as i32;
            blend_px(buf, sx, sy, [255, 224, 110], 0.7);
            blend_px(buf, sx + 1, sy, [104, 232, 255], 0.55);
        }
    }
    for tm in &level.terminals {
        if !puzzles_done[(tm.room - 1) as usize] && (tick / 18) % 2 == 0 {
            let tx = (tm.tx * TILE_SIZE + 8) as i32 - cam_x.round() as i32;
            let ty = (tm.ty * TILE_SIZE + 8) as i32 - cam_y.round() as i32;
            blend_px(buf, tx, ty - 2, [100, 225, 255], 0.55);
            blend_px(buf, tx - 1, ty - 2, [100, 225, 255], 0.35);
            blend_px(buf, tx + 1, ty - 2, [100, 225, 255], 0.35);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_cone_lighting(
    buf: &mut [u8],
    cx: f32,
    cy: f32,
    cam_x: f32,
    cam_y: f32,
    torch_dir: Vec2,
    torch_on: bool,
    battery: f32,
    tick: u32,
    is_solid_tile: &dyn Fn(usize, usize) -> bool,
) {
    let dir_n = if torch_dir.norm() > 1e-4 {
        torch_dir.normalize()
    } else {
        Vec2::new(1.0, 0.0)
    };
    let cos_half = (TORCH_FOV_DEG * 0.5).to_radians().cos();
    let cos_inner = (TORCH_FOV_DEG * 0.24).to_radians().cos();

    let flicker = if battery > 0.0 && battery < 15.0 {
        if (tick % 17) < 3 || (tick % 41) == 0 {
            0.35
        } else {
            0.88
        }
    } else {
        1.0
    };
    let cone_active = torch_on && battery > 0.0;

    // Precompute jarak raycast 72 sudut (jauh lebih cepat daripada raycast per piksel)
    let mut ray_dist = [TORCH_RANGE; RAY_COUNT];
    if cone_active {
        let ox = cx + cam_x;
        let oy = cy + cam_y;
        for (i, slot) in ray_dist.iter_mut().enumerate() {
            let ang = (i as f32 / RAY_COUNT as f32) * TAU;
            let rdx = ang.cos();
            let rdy = ang.sin();
            let mut d = 4.0;
            while d <= TORCH_RANGE {
                let wx = ox + rdx * d;
                let wy = oy + rdy * d;
                let tx = (wx.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_W as i32 - 1) as usize;
                let ty = (wy.floor() as i32 / TILE_SIZE as i32).clamp(0, MAP_H as i32 - 1) as usize;
                if is_solid_tile(tx, ty) {
                    *slot = d + 6.0; // biar permukaan dinding depan ikut tersorot!
                    break;
                }
                d += 3.0;
            }
        }
    }

    let inv_tau = RAY_COUNT as f32 / TAU;
    for y in 0..HEIGHT {
        let dy = y as f32 - cy;
        let row_idx = y * WIDTH * 4;
        for x in 0..WIDTH {
            let dx = x as f32 - cx;
            let dist_sq = dx * dx + dy * dy;
            let mut light: f32 = 0.06; // ambient gelap minimal

            if dist_sq < EMERGENCY_RADIUS * EMERGENCY_RADIUS {
                let dist = dist_sq.sqrt();
                let em = (1.0 - dist / EMERGENCY_RADIUS).clamp(0.0, 1.0);
                light = light.max(0.06 + em * 0.44);
            }

            if cone_active && dist_sq < TORCH_RANGE * TORCH_RANGE {
                let dist = dist_sq.sqrt().max(0.001);
                let nx = dx / dist;
                let ny = dy / dist;
                let cos_t = nx * dir_n.x + ny * dir_n.y;
                if cos_t >= cos_half {
                    let mut ang = dy.atan2(dx);
                    if ang < 0.0 {
                        ang += TAU;
                    }
                    let ray_idx = ((ang * inv_tau) as usize) % RAY_COUNT;
                    if dist <= ray_dist[ray_idx] {
                        let radial = (1.0 - dist / TORCH_RANGE).clamp(0.0, 1.0);
                        let angular = ((cos_t - cos_half) / (cos_inner - cos_half)).clamp(0.0, 1.0);
                        let cone_val = radial * (0.35 + 0.65 * angular) * flicker;
                        light = light.max(cone_val * 1.12);
                    }
                }
            }

            let i = row_idx + x * 4;
            let warm_r = (light * 1.06).min(1.12);
            let warm_g = (light * 1.02).min(1.06);
            let warm_b = (light * 0.94).min(1.0);
            buf[i] = ((buf[i] as f32) * warm_r).min(255.0) as u8;
            buf[i + 1] = ((buf[i + 1] as f32) * warm_g).min(255.0) as u8;
            buf[i + 2] = ((buf[i + 2] as f32) * warm_b).min(255.0) as u8;
        }
    }
}

/// Pakai sprite atlas kalau sudah dimuat; kalau belum/gagal, kembali ke gambar kotak lama.
fn draw_player(buf: &mut [u8], cx: i32, cy: i32, dir: Vec2, moving: bool, tick: u32, atlas: Option<&SpriteAtlas>) {
    match atlas {
        Some(a) => {
            fill_rect(buf, cx - 4, cy + 5, 8, 2, [14, 16, 22]); // bayangan di kaki
            let (row, col, flip) = sprites::pick_frame(dir.x, dir.y, moving, tick);
            a.blit(buf, row, col, cx, cy + 6, flip);
        }
        None => draw_player_topdown(buf, cx, cy, dir, moving, tick),
    }
}

fn draw_player_topdown(buf: &mut [u8], cx: i32, cy: i32, dir: Vec2, moving: bool, tick: u32) {
    let bob = if moving && (tick / 6) % 2 == 0 { -1 } else { 0 };
    // Shadow
    fill_rect(buf, cx - 4, cy + 4, 8, 3, [14, 16, 22]);
    // Jaket/jubah kuning gelap khas Kroyte
    fill_rect(buf, cx - 4, cy - 2 + bob, 8, 7, [218, 174, 54]);
    fill_rect(buf, cx - 3, cy - 1 + bob, 6, 4, [242, 204, 88]);
    // Kepala
    fill_rect(buf, cx - 3, cy - 7 + bob, 6, 5, [238, 204, 172]);
    fill_rect(buf, cx - 4, cy - 8 + bob, 8, 3, [58, 44, 38]);
    // Senter kecil di tangan mengikuti arah pandang
    let d = if dir.norm() > 0.1 { dir.normalize() } else { Vec2::new(1.0, 0.0) };
    let fx = cx + (d.x * 6.0).round() as i32;
    let fy = cy + (d.y * 5.0).round() as i32 + bob;
    fill_rect(buf, fx - 1, fy - 1, 3, 3, [210, 220, 232]);
    put_px(buf, fx + d.x.round() as i32, fy + d.y.round() as i32, [255, 245, 190]);
}

fn draw_enemy_topdown(buf: &mut [u8], cx: i32, cy: i32, kind: u8, dir: Vec2, tick: u32) {
    let step = if (tick / 10) % 2 == 0 { 0 } else { -1 };
    let (body, head, eye) = match kind {
        0 => ([84, 96, 128], [218, 188, 166], [255, 210, 90]), // Penjaga
        1 => ([86, 126, 98], [164, 198, 168], [255, 92, 92]),  // Subjek 01
        2 => ([132, 62, 86], [198, 146, 158], [255, 60, 120]), // Subjek 02
        3 => ([68, 112, 158], [168, 196, 224], [110, 225, 255]), // Subjek 03
        4 => ([116, 126, 68], [196, 204, 146], [220, 255, 90]),  // Subjek 04
        5 => ([158, 76, 54], [214, 160, 140], [255, 130, 60]),   // Subjek 05
        _ => ([224, 228, 236], [234, 198, 174], [90, 255, 160]), // Ilmuwan Gila (jas lab + serum)
    };
    fill_rect(buf, cx - 5, cy + 4, 10, 3, [14, 14, 18]);
    fill_rect(buf, cx - 5, cy - 3 + step, 10, 8, body);
    fill_rect(buf, cx - 4, cy - 8 + step, 8, 6, head);
    // Mata mengikuti arah pandang
    let d = if dir.norm() > 0.1 { dir.normalize() } else { Vec2::new(1.0, 0.0) };
    let ex = cx + (d.x * 2.0).round() as i32;
    let ey = cy - 5 + step + (d.y * 1.0).round() as i32;
    put_px(buf, ex - 1, ey, eye);
    put_px(buf, ex + 1, ey, eye);
}

fn draw_question_mark(buf: &mut [u8], x: i32, y: i32, rgb: [u8; 3]) {
    fill_rect(buf, x, y, 3, 1, rgb);
    put_px(buf, x + 2, y + 1, rgb);
    put_px(buf, x + 1, y + 2, rgb);
    put_px(buf, x + 1, y + 3, rgb);
    put_px(buf, x + 1, y + 5, rgb);
}

fn draw_exclamation_mark(buf: &mut [u8], x: i32, y: i32, rgb: [u8; 3]) {
    fill_rect(buf, x, y, 2, 4, rgb);
    fill_rect(buf, x, y + 5, 2, 2, rgb);
}

// ======================================================
// ARENA COMBAT 1v1 SIDE-VIEW
// ======================================================
pub fn render_combat(
    buf: &mut [u8],
    combat: &CombatState,
    level: &LevelDef,
    active_weapon: u8,
    has_melee: bool,
    ammo_reserve: i32,
    tick: u32,
) {
    let shake_x = if combat.screen_shake > 0.2 {
        ((tick * 13) % 5) as i32 - 2
    } else {
        0
    };
    let shake_y = if combat.screen_shake > 0.2 {
        ((tick * 7) % 3) as i32 - 1
    } else {
        0
    };

    // Background lorong lab gelap
    clear(buf, [14, 16, 22]);
    let pal = level.palette;
    for col in (0..WIDTH as i32).step_by(32) {
        fill_rect(buf, col + shake_x, 18 + shake_y, 26, 126, [pal.wall_face[0], pal.wall_face[1], pal.wall_face[2]]);
        fill_rect(buf, col + 2 + shake_x, 24 + shake_y, 22, 114, [pal.floor_b[0].saturating_sub(8), pal.floor_b[1].saturating_sub(8), pal.floor_b[2].saturating_sub(8)]);
        // Pipa horizontal
        fill_rect(buf, col + shake_x, 42 + shake_y, 32, 3, pal.wall_top);
    }

    // Lampu darurat berkedip di atas
    let lamp_on = (tick / 20) % 4 != 0;
    for lx in [70, 160, 250] {
        fill_rect(buf, lx - 12 + shake_x, 18 + shake_y, 24, 3, [40, 44, 52]);
        let col = if lamp_on { pal.accent } else { [48, 52, 60] };
        fill_rect(buf, lx - 8 + shake_x, 21 + shake_y, 16, 2, col);
        if lamp_on {
            for ly in 23..144 {
                let spread = ((ly - 23) as f32 * 0.35) as i32;
                let a = (1.0 - (ly - 23) as f32 / 140.0) * 0.14;
                for ox in (-spread..=spread).step_by(2) {
                    blend_px(buf, lx + ox + shake_x, ly + shake_y, pal.accent, a);
                }
            }
        }
    }

    // Lantai metal arena
    fill_rect(buf, 0, GROUND_Y as i32 + shake_y, WIDTH as i32, 40, [26, 30, 38]);
    fill_rect(buf, 0, GROUND_Y as i32 + shake_y, WIDTH as i32, 3, pal.wall_top);
    for gx in (0..WIDTH as i32).step_by(20) {
        draw_line(
            buf,
            gx + shake_x,
            GROUND_Y as i32 + 3 + shake_y,
            gx - 10 + shake_x,
            HEIGHT as i32,
            [42, 48, 58],
        );
    }

    // Kroyte (kiri)
    let px = combat.player_x.round() as i32 + shake_x;
    let py = GROUND_Y as i32 + shake_y;
    draw_kroyte_side(buf, px, py, combat, active_weapon, has_melee, tick);

    // Musuh (kanan)
    let ex = combat.enemy_x.round() as i32 + shake_x;
    draw_enemy_side(buf, ex, py, combat, tick);

    // Proyektil peluru & tracer
    for p in &combat.projectiles {
        let bx = p.pos.x.round() as i32 + shake_x;
        let by = p.pos.y.round() as i32 + shake_y;
        fill_rect(buf, bx - 8, by, 8, 1, [255, 220, 120]);
        fill_rect(buf, bx, by - 1, 4, 2, [255, 250, 210]);
    }

    // Percikan spark
    for s in &combat.sparks {
        let sx = s.pos.x.round() as i32 + shake_x;
        let sy = s.pos.y.round() as i32 + shake_y;
        fill_rect(buf, sx, sy, 2, 2, s.color);
    }

    // Top HUD Bars ala Fighting Game (HP Kroyte kiri vs HP Musuh kanan)
    // Player HP
    fill_rect(buf, 12, 8, 120, 9, [18, 20, 26]);
    fill_rect(buf, 13, 9, 118, 7, [58, 24, 28]);
    let pw = ((combat.player_hp.max(0) as f32 / combat.player_max_hp as f32) * 118.0) as i32;
    fill_rect(buf, 13, 9, pw, 7, [235, 198, 72]);
    // Stamina bar
    fill_rect(buf, 12, 19, 86, 4, [18, 20, 26]);
    let sw = ((combat.player_stamina / 100.0) * 84.0) as i32;
    fill_rect(buf, 13, 20, sw, 2, [106, 228, 168]);

    // Enemy HP (terisi dari kanan ke kiri atau kiri ke kanan)
    fill_rect(buf, 188, 8, 120, 9, [18, 20, 26]);
    fill_rect(buf, 189, 9, 118, 7, [58, 24, 28]);
    let ew = ((combat.enemy_hp.max(0) as f32 / combat.enemy_max_hp.max(1) as f32) * 118.0) as i32;
    fill_rect(buf, 189 + (118 - ew), 9, ew, 7, [232, 74, 86]);

    // Indikator VS di tengah
    fill_rect(buf, 149, 6, 22, 12, [24, 26, 34]);
    fill_rect(buf, 150, 7, 20, 10, [146, 54, 62]);
    put_px(buf, 155, 10, [255, 245, 220]);
    put_px(buf, 156, 12, [255, 245, 220]);
    put_px(buf, 157, 10, [255, 245, 220]);
    fill_rect(buf, 161, 9, 3, 1, [255, 245, 220]);
    put_px(buf, 161, 10, [255, 245, 220]);
    fill_rect(buf, 161, 11, 3, 1, [255, 245, 220]);
    put_px(buf, 163, 12, [255, 245, 220]);
    fill_rect(buf, 161, 13, 3, 1, [255, 245, 220]);

    // Indikator peluru magasin saat Handgun aktif
    if active_weapon == WEAPON_HANDGUN {
        for i in 0..combat.mag_capacity {
            let col = if i < combat.mag_ammo { [248, 212, 86] } else { [54, 54, 64] };
            fill_rect(buf, 12 + i * 7, 162, 5, 9, col);
        }
        // Indikator cadangan kecil
        for i in 0..ammo_reserve.min(12) {
            fill_rect(buf, 62 + i * 4, 165, 2, 6, [186, 160, 88]);
        }
    }
    if active_weapon == WEAPON_MELEE && combat.player_heavy {
        fill_rect(buf, 12, 164, 24, 5, [255, 146, 70]);
    }
}

fn draw_kroyte_side(
    buf: &mut [u8],
    x: i32,
    gy: i32,
    combat: &CombatState,
    active_weapon: u8,
    has_melee: bool,
    tick: u32,
) {
    let hurt_flash = combat.player_hurt_timer > 0.05 && (tick / 2) % 2 == 0;
    let bob = if (tick / 10) % 2 == 0 { 0 } else { -1 };
    let jacket = if hurt_flash { [255, 255, 255] } else { [224, 180, 56] };
    let skin = if hurt_flash { [255, 255, 255] } else { [238, 204, 174] };

    // Shadow
    fill_rect(buf, x - 2, gy - 2, 18, 3, [10, 12, 16]);
    // Kaki
    fill_rect(buf, x + 2, gy - 12, 4, 12, [44, 52, 68]);
    fill_rect(buf, x + 8, gy - 12, 4, 12, [38, 46, 62]);
    // Badan / jaket
    fill_rect(buf, x + 1, gy - 28 + bob, 12, 17, jacket);
    fill_rect(buf, x + 2, gy - 26 + bob, 8, 12, if hurt_flash { [255, 255, 255] } else { [248, 212, 92] });
    // Kepala + rambut
    fill_rect(buf, x + 2, gy - 38 + bob, 10, 10, skin);
    fill_rect(buf, x + 1, gy - 40 + bob, 12, 4, [58, 42, 34]);
    put_px(buf, x + 9, gy - 33 + bob, [26, 26, 30]);

    // Shield block
    if combat.player_blocking {
        fill_rect(buf, x + 15, gy - 32, 3, 24, [110, 220, 255]);
    }

    // Senjata
    if active_weapon == WEAPON_HANDGUN {
        fill_rect(buf, x + 12, gy - 24 + bob, 10, 3, [175, 186, 202]);
        fill_rect(buf, x + 12, gy - 21 + bob, 3, 4, [82, 60, 48]);
        if combat.muzzle_flash > 0.0 {
            draw_circle(buf, x + 25, gy - 23 + bob, 4, [255, 238, 140]);
            draw_circle(buf, x + 24, gy - 23 + bob, 2, [255, 255, 255]);
        }
    } else if combat.player_attack_timer > 0.0 {
        let len = if has_melee { 28 } else { 14 };
        let col = if combat.player_heavy { [255, 176, 86] } else { [220, 230, 242] };
        draw_line(buf, x + 12, gy - 24 + bob, x + 12 + len, gy - 28 + bob, col);
        draw_line(buf, x + 12, gy - 23 + bob, x + 12 + len, gy - 27 + bob, col);
        draw_line(buf, x + 12, gy - 20 + bob, x + 12 + len - 2, gy - 22 + bob, [255, 245, 200]);
    } else if has_melee {
        draw_line(buf, x + 12, gy - 16 + bob, x + 20, gy - 30 + bob, [188, 198, 214]);
    }
}

fn draw_enemy_side(buf: &mut [u8], x: i32, gy: i32, combat: &CombatState, tick: u32) {
    let hurt_flash = combat.enemy_hurt_timer > 0.04 && (tick / 2) % 2 == 0;
    let windup = combat.enemy_windup > 0.0;
    let lunge = if combat.enemy_attack_timer > 0.0 { -10 } else { 0 };
    let bob = if (tick / 12) % 2 == 0 { 0 } else { -1 };

    let (body, head, eye) = match combat.enemy_kind {
        0 => ([82, 94, 132], [218, 186, 162], [255, 216, 86]),
        1 => ([78, 136, 98], [154, 198, 158], [255, 86, 86]),
        2 => ([142, 54, 82], [198, 138, 152], [255, 58, 132]),
        3 => ([68, 112, 158], [168, 196, 224], [110, 225, 255]),
        4 => ([116, 126, 68], [196, 204, 146], [220, 255, 90]),
        5 => ([158, 76, 54], [214, 160, 140], [255, 130, 60]),
        _ => ([222, 228, 238], [234, 198, 174], [90, 255, 160]),
    };
    let overdrive = combat.enemy_kind == 6 && combat.enemy_hp * 2 <= combat.enemy_max_hp;
    let body = if hurt_flash { [255, 255, 255] } else { body };
    let head = if hurt_flash { [255, 255, 255] } else { head };

    let ex = x + lunge;
    // Shadow
    fill_rect(buf, ex - 10, gy - 2, 22, 3, [10, 12, 16]);
    // Aura Neural Overdrive untuk Ilmuwan Gila
    if overdrive && (tick / 3) % 2 == 0 {
        fill_rect(buf, ex - 11, gy - 47, 22, 46, [60, 140, 96]);
    }
    // Kaki
    fill_rect(buf, ex - 6, gy - 14, 5, 14, [34, 34, 42]);
    fill_rect(buf, ex + 2, gy - 14, 5, 14, [30, 30, 38]);
    // Badan besar mutasi
    let height_extra = (combat.enemy_kind.min(5) as i32) * 2;
    fill_rect(buf, ex - 9, gy - 34 - height_extra + bob, 18, 22 + height_extra, body);
    // Kepala
    fill_rect(buf, ex - 7, gy - 45 - height_extra + bob, 14, 11, head);
    fill_rect(buf, ex - 5, gy - 40 - height_extra + bob, 3, 2, eye);
    // Telegraph serangan (cahaya merah saat windup!)
    if windup {
        draw_circle(buf, ex - 14, gy - 28 + bob, 4, [255, 86, 70]);
        draw_exclamation_mark(buf, ex - 1, gy - 58 - height_extra, [255, 86, 70]);
    }
    // Lengan menyerang
    if combat.enemy_attack_timer > 0.0 {
        fill_rect(buf, ex - 24, gy - 28 + bob, 18, 6, body);
        fill_rect(buf, ex - 26, gy - 29 + bob, 4, 8, [255, 120, 96]);
    }
}
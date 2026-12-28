//! Sprite Kroyte (mode labirin / top-down).
//! Atlas PNG dimuat di JS (canvas -> RGBA) lalu dikirim lewat `GameEngine::load_sprite_atlas`.
//! Tata letak atlas = public/assets/sprites/kroyte/kroyte_maze_atlas.json (sel 32x32, titik pijak 16,30).

use crate::gfx::put_px;

pub const CELL: i32 = 32;
pub const FOOT_X: i32 = 16;
pub const FOOT_Y: i32 = 30;

// (baris di atlas, jumlah frame) - HARUS sama dengan kroyte_maze_atlas.json
pub const RUN_RIGHT: (i32, u32) = (0, 6);
pub const RUN_LEFT: (i32, u32) = (1, 5);
pub const RUN_DOWN: (i32, u32) = (2, 5);
pub const RUN_UP: (i32, u32) = (3, 5);
pub const IDLE: (i32, u32) = (7, 4); // idle hanya menghadap kanan -> kiri = cermin

pub struct SpriteAtlas {
    pub rgba: Vec<u8>,
    pub w: usize,
    pub h: usize,
}

impl SpriteAtlas {
    /// Gambar satu sel (row, col) dengan titik pijak di (foot_sx, foot_sy) layar.
    pub fn blit(&self, buf: &mut [u8], row: i32, col: i32, foot_sx: i32, foot_sy: i32, flip: bool) {
        // saat dicermin, kolom kaki jadi (CELL-1-FOOT_X) -> geser agar kaki tetap di foot_sx
        let foot_col = if flip { CELL - 1 - FOOT_X } else { FOOT_X };
        for yy in 0..CELL {
            let sy = (row * CELL + yy) as usize;
            for xx in 0..CELL {
                let src_x = if flip { CELL - 1 - xx } else { xx };
                let sx = (col * CELL + src_x) as usize;
                if sx >= self.w || sy >= self.h {
                    continue;
                }
                let i = (sy * self.w + sx) * 4;
                if self.rgba[i + 3] < 128 {
                    continue; // transparan
                }
                put_px(
                    buf,
                    foot_sx - foot_col + xx,
                    foot_sy - FOOT_Y + yy,
                    [self.rgba[i], self.rgba[i + 1], self.rgba[i + 2]],
                );
            }
        }
    }
}

/// Pilih (baris, kolom, cermin?) dari arah bidik senter + status bergerak.
/// Sumbu dominan menentukan arah; 60 tick/detik -> tick/6 = 10 fps (lari), tick/15 = 4 fps (idle).
pub fn pick_frame(dir_x: f32, dir_y: f32, moving: bool, tick: u32) -> (i32, i32, bool) {
    if dir_x.abs() >= dir_y.abs() {
        if moving {
            let (row, n) = if dir_x >= 0.0 { RUN_RIGHT } else { RUN_LEFT };
            (row, ((tick / 6) % n) as i32, false)
        } else {
            (IDLE.0, ((tick / 15) % IDLE.1) as i32, dir_x < 0.0)
        }
    } else {
        let (row, n) = if dir_y > 0.0 { RUN_DOWN } else { RUN_UP };
        let col = if moving { ((tick / 6) % n) as i32 } else { 0 };
        (row, col, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gfx::{HEIGHT, WIDTH};

    #[test]
    fn pick_frame_follows_dominant_axis() {
        assert_eq!(pick_frame(1.0, 0.2, true, 0), (RUN_RIGHT.0, 0, false));
        assert_eq!(pick_frame(-1.0, 0.2, true, 0).0, RUN_LEFT.0);
        assert_eq!(pick_frame(0.1, 1.0, true, 0).0, RUN_DOWN.0);
        assert_eq!(pick_frame(0.1, -1.0, true, 0).0, RUN_UP.0);
        // idle kiri = cermin dari idle kanan
        assert_eq!(pick_frame(-1.0, 0.0, false, 0), (IDLE.0, 0, true));
        // frame tidak pernah keluar dari jumlah frame
        for t in 0..500 {
            assert!(pick_frame(1.0, 0.0, true, t).1 < RUN_RIGHT.1 as i32);
            assert!(pick_frame(0.0, -1.0, true, t).1 < RUN_UP.1 as i32);
        }
    }

    #[test]
    fn blit_places_feet_and_mirrors() {
        // atlas kecil: 1 sel 32x32, satu piksel merah opak tepat di titik pijak (16,30)
        let mut rgba = vec![0u8; 32 * 32 * 4];
        let i = (30 * 32 + 16) * 4;
        rgba[i..i + 4].copy_from_slice(&[255, 0, 0, 255]);
        let a = SpriteAtlas { rgba, w: 32, h: 32 };
        let mut buf = vec![0u8; WIDTH * HEIGHT * 4];
        a.blit(&mut buf, 0, 0, 100, 80, false);
        let at = |x: usize, y: usize| buf[(y * WIDTH + x) * 4];
        assert_eq!(at(100, 80), 255, "piksel kaki harus jatuh tepat di titik pijak");
        let mut buf2 = vec![0u8; WIDTH * HEIGHT * 4];
        a.blit(&mut buf2, 0, 0, 100, 80, true);
        assert_eq!(buf2[(80 * WIDTH + 100) * 4], 255, "titik pijak tetap sama saat dicermin");
        // tepi layar tidak boleh panik
        let mut buf3 = vec![0u8; WIDTH * HEIGHT * 4];
        a.blit(&mut buf3, 0, 0, -50, -50, false);
        a.blit(&mut buf3, 0, 0, 400, 300, true);
    }
}

use serde::{Deserialize, Serialize};
use std::f32::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}

impl Vec2 {
    pub fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    pub fn zero() -> Self {
        Self { x: 0.0, y: 0.0 }
    }

    pub fn add(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x + o.x, self.y + o.y)
    }

    pub fn sub(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x - o.x, self.y - o.y)
    }

    pub fn scale(self, s: f32) -> Vec2 {
        Vec2::new(self.x * s, self.y * s)
    }

    /// T07: Hasil kali titik `u . v`.
    pub fn dot(self, other: Vec2) -> f32 {
        self.x * other.x + self.y * other.y
    }

    /// T07: Norma Euclidean `||v||`.
    pub fn norm(self) -> f32 {
        self.dot(self).sqrt()
    }

    /// T07: Normalisasi vektor (kembalikan `(0, 0)` jika norma < `1e-6`).
    pub fn normalize(self) -> Vec2 {
        let n = self.norm();
        if n < 1e-6 {
            return Vec2::zero();
        }
        self.scale(1.0 / n)
    }

    /// T07: Proyeksi ortogonal vektor `self` pada vektor `a`.
    pub fn project_onto(self, a: Vec2) -> Vec2 {
        let aa = a.dot(a);
        if aa < 1e-12 {
            return Vec2::zero();
        }
        a.scale(self.dot(a) / aa)
    }

    /// T07: Kecepatan luncur dengan mengurangi komponen sejajar normal dinding.
    pub fn slide_along_wall(self, wall_normal: Vec2) -> Vec2 {
        self.sub(self.project_onto(wall_normal))
    }
}

/// T07: Deteksi apakah `target` berada dalam kerucut pandang (jarak <= range & sudut <= fov/2).
pub fn in_fov_cone(
    origin: Vec2,
    dir: Vec2,
    target: Vec2,
    range: f32,
    fov_degrees: f32,
) -> bool {
    let d = target.sub(origin);
    let dist = d.norm();
    if dist > range {
        return false;
    }
    if dist < 1e-6 {
        return true;
    }
    let dir_n = dir.normalize();
    if dir_n.norm() < 1e-6 {
        return false;
    }
    let cos_theta = d.normalize().dot(dir_n);
    cos_theta >= (fov_degrees * 0.5 * PI / 180.0).cos()
}

/// Alias kompatibel dengan starter1/Torch-Maze untuk deteksi musuh.
pub fn trainer_can_see(
    trainer_pos: Vec2,
    trainer_dir: Vec2,
    player_pos: Vec2,
    range: f32,
    fov_degrees: f32,
) -> bool {
    in_fov_cone(trainer_pos, trainer_dir, player_pos, range, fov_degrees)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dot_norm_normalize() {
        let u = Vec2::new(3.0, 4.0);
        let v = Vec2::new(-4.0, 3.0);
        assert!((u.norm() - 5.0).abs() < 1e-4);
        assert!(u.dot(v).abs() < 1e-4);
        assert_eq!(Vec2::zero().normalize(), Vec2::zero());
    }

    #[test]
    fn test_projection_and_slide() {
        let vel = Vec2::new(2.0, 3.0);
        let wall_normal = Vec2::new(1.0, 0.0);
        let proj = vel.project_onto(wall_normal);
        assert!((proj.x - 2.0).abs() < 1e-4 && proj.y.abs() < 1e-4);
        let slide = vel.slide_along_wall(wall_normal);
        assert!(slide.x.abs() < 1e-4 && (slide.y - 3.0).abs() < 1e-4);
    }

    #[test]
    fn test_cone_los() {
        let o = Vec2::new(100.0, 100.0);
        let d = Vec2::new(1.0, 0.0);
        assert!(in_fov_cone(o, d, Vec2::new(140.0, 100.0), 75.0, 65.0));
        assert!(!in_fov_cone(o, d, Vec2::new(60.0, 100.0), 75.0, 65.0));
        assert!(!in_fov_cone(o, d, Vec2::new(200.0, 100.0), 75.0, 65.0));
        assert!(!in_fov_cone(o, d, Vec2::new(100.0, 140.0), 75.0, 65.0));
    }
}

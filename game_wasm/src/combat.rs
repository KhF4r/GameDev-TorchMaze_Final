use crate::linalg::Vec2;
use crate::matrix_lab::Matrix;

pub const ARENA_LEFT: f32 = 24.0;
pub const ARENA_RIGHT: f32 = 296.0;
pub const GROUND_Y: f32 = 144.0;

pub const WEAPON_MELEE: u8 = 0;
pub const WEAPON_HANDGUN: u8 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CombatOutcome {
    Ongoing,
    Victory,
    Defeat,
    #[allow(dead_code)]
    Fled,
}

#[derive(Clone, Debug)]
pub struct Projectile {
    pub pos: Vec2,
    pub vel: Vec2,
    pub dmg: i32,
    pub knockback: f32,
}

#[derive(Clone, Debug)]
pub struct Spark {
    pub pos: Vec2,
    pub vel: Vec2,
    pub life: f32,
    pub color: [u8; 3],
}

#[derive(Clone, Debug)]
pub struct CombatState {
    pub enemy_id: &'static str,
    pub enemy_name: &'static str,
    pub enemy_kind: u8,
    pub player_x: f32,
    pub player_vx: f32,
    pub player_hp: i32,
    pub player_max_hp: i32,
    pub player_stamina: f32,
    pub player_attack_timer: f32,
    pub player_heavy: bool,
    pub player_hit_done: bool,
    pub player_hurt_timer: f32,
    pub player_blocking: bool,
    pub player_dash_timer: f32,
    pub reload_timer: f32,
    pub muzzle_flash: f32,
    pub mag_ammo: i32,
    pub mag_capacity: i32,

    pub enemy_x: f32,
    pub enemy_vx: f32,
    pub enemy_hp: i32,
    pub enemy_max_hp: i32,
    pub enemy_attack_timer: f32,
    pub enemy_windup: f32,
    pub enemy_hit_done: bool,
    pub enemy_hurt_timer: f32,
    pub enemy_cooldown: f32,
    pub regen_timer: f32,

    pub screen_shake: f32,
    pub projectiles: Vec<Projectile>,
    pub sparks: Vec<Spark>,
    pub outcome: CombatOutcome,
    pub lab_bonus: f64, // bonus dari kalibrasi matrix T01/T03/T04
}

impl CombatState {
    pub fn start(
        enemy_id: &'static str,
        enemy_name: &'static str,
        enemy_kind: u8,
        enemy_hp: i32,
        player_hp: i32,
        ammo: i32,
        lab_bonus: f64,
    ) -> Self {
        let mag_cap = 6;
        Self {
            enemy_id,
            enemy_name,
            enemy_kind,
            player_x: 78.0,
            player_vx: 0.0,
            player_hp,
            player_max_hp: 100,
            player_stamina: 100.0,
            player_attack_timer: 0.0,
            player_heavy: false,
            player_hit_done: false,
            player_hurt_timer: 0.0,
            player_blocking: false,
            player_dash_timer: 0.0,
            reload_timer: 0.0,
            muzzle_flash: 0.0,
            mag_ammo: ammo.min(mag_cap),
            mag_capacity: mag_cap,
            enemy_x: 236.0,
            enemy_vx: 0.0,
            enemy_hp,
            enemy_max_hp: enemy_hp,
            enemy_attack_timer: 0.0,
            enemy_windup: 0.0,
            enemy_hit_done: false,
            enemy_hurt_timer: 0.0,
            enemy_cooldown: 0.65,
            regen_timer: 0.0,
            screen_shake: 0.0,
            projectiles: Vec::new(),
            sparks: Vec::new(),
            outcome: CombatOutcome::Ongoing,
            lab_bonus,
        }
    }

    /// T01: Hitung `[damage, stagger, knockback]` menggunakan perkalian matriks `M_weapon * v_base`.
    pub fn compute_attack_vector(&self, weapon: u8, has_melee: bool, heavy: bool) -> [f64; 3] {
        let base_vec = if weapon == WEAPON_HANDGUN {
            Matrix::new(3, 1, vec![22.0, 0.25, 110.0])
        } else if has_melee {
            Matrix::new(3, 1, vec![if heavy { 26.0 } else { 15.0 }, 0.22, if heavy { 155.0 } else { 85.0 }])
        } else {
            // Tangan kosong jika belum ambil pipa besi
            Matrix::new(3, 1, vec![if heavy { 12.0 } else { 7.0 }, 0.12, if heavy { 90.0 } else { 45.0 }])
        };

        let boost = 1.0 + self.lab_bonus;
        let mod_mat = if weapon == WEAPON_HANDGUN {
            Matrix::new(
                3,
                3,
                vec![
                    boost, 0.0, 0.0,
                    0.0, 1.0 + self.lab_bonus * 0.5, 0.0,
                    0.0, 0.0, 1.0 + self.lab_bonus * 0.3,
                ],
            )
        } else {
            Matrix::new(
                3,
                3,
                vec![
                    boost, 2.0 * if heavy { 1.0 } else { 0.0 }, 0.0,
                    0.0, 1.0 + self.lab_bonus * 0.5, 0.0,
                    0.0, 0.0, 1.0 + self.lab_bonus * 0.4,
                ],
            )
        };
        let res = mod_mat.multiply(&base_vec).expect("3x3 * 3x1 valid");
        [res.get(0, 0), res.get(1, 0), res.get(2, 0)]
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        dt: f32,
        move_dir: f32,
        light_pressed: bool,
        heavy_pressed: bool,
        block_held: bool,
        dash_pressed: bool,
        active_weapon: u8,
        has_melee: bool,
        god_mode: bool,
        ammo: &mut i32,
        sfx: &mut Vec<&'static str>,
    ) -> CombatOutcome {
        if self.outcome != CombatOutcome::Ongoing {
            return self.outcome;
        }

        // Kurangi timer
        self.player_stamina = (self.player_stamina + 26.0 * dt).min(100.0);
        self.player_attack_timer = (self.player_attack_timer - dt).max(0.0);
        self.player_hurt_timer = (self.player_hurt_timer - dt).max(0.0);
        self.player_dash_timer = (self.player_dash_timer - dt).max(0.0);
        self.muzzle_flash = (self.muzzle_flash - dt).max(0.0);
        self.screen_shake = (self.screen_shake - dt * 12.0).max(0.0);
        self.enemy_hurt_timer = (self.enemy_hurt_timer - dt).max(0.0);
        self.enemy_cooldown = (self.enemy_cooldown - dt).max(0.0);

        if self.reload_timer > 0.0 {
            self.reload_timer -= dt;
            if self.reload_timer <= 0.0 {
                let take = (*ammo).min(self.mag_capacity - self.mag_ammo);
                self.mag_ammo += take;
                *ammo -= take;
                sfx.push("reload_done");
            }
        }

        self.player_blocking = block_held && self.player_attack_timer <= 0.0 && self.reload_timer <= 0.0;

        // Input dash
        if dash_pressed && self.player_dash_timer <= 0.0 && self.player_stamina >= 28.0 {
            let dir = if move_dir.abs() > 0.1 { move_dir.signum() } else { -1.0 };
            self.player_vx = dir * 190.0;
            self.player_dash_timer = 0.22;
            self.player_stamina -= 28.0;
            sfx.push("dash");
        }

        // Gerak pemain
        if self.player_dash_timer <= 0.0 {
            let speed = if self.player_blocking {
                32.0
            } else if self.player_attack_timer > 0.0 {
                20.0
            } else {
                86.0
            };
            self.player_vx = self.player_vx * 0.72 + (move_dir * speed) * 0.28;
        }
        self.player_x = (self.player_x + self.player_vx * dt).clamp(ARENA_LEFT, ARENA_RIGHT - 32.0);

        // Input serangan pemain
        if self.player_attack_timer <= 0.0 && self.reload_timer <= 0.0 && self.player_hurt_timer <= 0.05 {
            if active_weapon == WEAPON_HANDGUN {
                if light_pressed {
                    if self.mag_ammo > 0 {
                        self.mag_ammo -= 1;
                        self.player_attack_timer = 0.26;
                        self.muzzle_flash = 0.08;
                        self.screen_shake = 2.0;
                        let vec_stat = self.compute_attack_vector(WEAPON_HANDGUN, has_melee, false);
                        let dir = Vec2::new(1.0, 0.0).normalize();
                        self.projectiles.push(Projectile {
                            pos: Vec2::new(self.player_x + 18.0, GROUND_Y - 22.0),
                            vel: dir.scale(330.0),
                            dmg: vec_stat[0].round() as i32,
                            knockback: vec_stat[2] as f32,
                        });
                        sfx.push("gunshot");
                    } else {
                        sfx.push("empty_click");
                    }
                } else if heavy_pressed && self.mag_ammo < self.mag_capacity && *ammo > 0 {
                    self.reload_timer = 0.75;
                    sfx.push("reload_start");
                }
            } else {
                // Melee
                if light_pressed && self.player_stamina >= 12.0 {
                    self.player_attack_timer = 0.24;
                    self.player_heavy = false;
                    self.player_hit_done = false;
                    self.player_stamina -= 12.0;
                    sfx.push("melee_swing");
                } else if heavy_pressed && self.player_stamina >= 26.0 {
                    self.player_attack_timer = 0.42;
                    self.player_heavy = true;
                    self.player_hit_done = false;
                    self.player_stamina -= 26.0;
                    sfx.push("melee_heavy");
                }
            }
        }

        // Cek hit melee di tengah animasi ayunan
        if active_weapon == WEAPON_MELEE && self.player_attack_timer > 0.0 && !self.player_hit_done {
            let hit_window = if self.player_heavy {
                self.player_attack_timer <= 0.24
            } else {
                self.player_attack_timer <= 0.14
            };
            if hit_window {
                self.player_hit_done = true;
                let reach = if self.player_heavy { 52.0 } else { 44.0 };
                let dist = Vec2::new(self.enemy_x - self.player_x, 0.0).norm();
                if dist <= reach {
                    let stat = self.compute_attack_vector(WEAPON_MELEE, has_melee, self.player_heavy);
                    let dmg = if god_mode { self.enemy_max_hp.max(999) } else { stat[0].round() as i32 };
                    self.damage_enemy(dmg, stat[1] as f32, stat[2] as f32, sfx);
                }
            }
        }

        // Update proyektil (T07: integrasi vektor posisi & jarak Euclidean)
        let ex = self.enemy_x;
        let mut hit_events = Vec::new();
        self.projectiles.retain_mut(|p| {
            p.pos = p.pos.add(p.vel.scale(dt));
            let hit_dist = Vec2::new(p.pos.x - ex, 0.0).norm();
            if hit_dist < 16.0 && p.pos.x >= ex - 10.0 {
                hit_events.push((p.dmg, 0.25, p.knockback));
                return false;
            }
            p.pos.x < 330.0
        });
        for (dmg, stagger, kb) in hit_events {
            let final_dmg = if god_mode { self.enemy_max_hp.max(999) } else { dmg };
            self.damage_enemy(final_dmg, stagger, kb, sfx);
        }

        // Boss SL-7 (Ilmuwan Gila): Adaptive Regeneration saat tidak sedang stagger
        if self.enemy_kind == 6 && self.enemy_hp > 0 && self.enemy_hurt_timer <= 0.0 {
            self.regen_timer += dt;
            if self.regen_timer >= 1.25 {
                self.regen_timer = 0.0;
                if self.enemy_hp < self.enemy_max_hp {
                    self.enemy_hp = (self.enemy_hp + 3).min(self.enemy_max_hp);
                    self.spawn_sparks(self.enemy_x, GROUND_Y - 30.0, [110, 255, 160], 3);
                }
            }
        }

        // AI Musuh di arena side-view
        if self.enemy_hurt_timer <= 0.0 {
            let dist = self.enemy_x - self.player_x;
            if self.enemy_windup > 0.0 {
                self.enemy_windup -= dt;
                if self.enemy_windup <= 0.0 {
                    self.enemy_attack_timer = 0.28;
                    self.enemy_hit_done = false;
                }
            } else if self.enemy_attack_timer > 0.0 {
                self.enemy_attack_timer -= dt;
                if !self.enemy_hit_done && self.enemy_attack_timer <= 0.16 {
                    self.enemy_hit_done = true;
                    if dist.abs() <= 46.0 {
                        let base_dmg = 10 + (self.enemy_kind as i32) * 4;
                        let actual_dmg = if god_mode || self.player_dash_timer > 0.08 {
                            0
                        } else if self.player_blocking {
                            (base_dmg as f32 * 0.3).round() as i32
                        } else {
                            base_dmg
                        };
                        if actual_dmg > 0 {
                            self.player_hp = (self.player_hp - actual_dmg).max(0);
                            self.player_hurt_timer = if self.player_blocking { 0.12 } else { 0.24 };
                            self.player_vx = if self.player_blocking { -55.0 } else { -115.0 };
                            self.screen_shake = if self.player_blocking { 1.5 } else { 3.5 };
                            self.spawn_sparks(self.player_x + 8.0, GROUND_Y - 22.0, [255, 90, 90], 6);
                            sfx.push(if self.player_blocking { "block" } else { "player_hurt" });
                        } else {
                            sfx.push("dodge");
                        }
                    }
                }
            } else {
                // Neural Overdrive: Ilmuwan Gila bergerak lebih cepat saat HP <= 50%
                let overdrive = self.enemy_kind == 6 && self.enemy_hp * 2 <= self.enemy_max_hp;
                let chase_speed = if overdrive {
                    128.0
                } else {
                    44.0 + (self.enemy_kind.min(5) as f32) * 11.0
                };
                if dist.abs() > 38.0 {
                    let dir = -dist.signum();
                    self.enemy_vx = self.enemy_vx * 0.7 + (dir * chase_speed) * 0.3;
                } else {
                    self.enemy_vx *= 0.6;
                    if self.enemy_cooldown <= 0.0 {
                        let base_windup = (0.42 - (self.enemy_kind.min(5) as f32) * 0.04).max(0.22);
                        let base_cd = (1.15 - (self.enemy_kind.min(5) as f32) * 0.11).max(0.62);
                        self.enemy_windup = if overdrive { base_windup * 0.72 } else { base_windup };
                        self.enemy_cooldown = if overdrive { base_cd * 0.68 } else { base_cd };
                    }
                }
            }
        } else {
            self.enemy_vx *= 0.85;
        }
        self.enemy_x = (self.enemy_x + self.enemy_vx * dt).clamp(self.player_x + 22.0, ARENA_RIGHT);

        // Update percikan hit
        self.sparks.retain_mut(|s| {
            s.pos = s.pos.add(s.vel.scale(dt));
            s.vel.y += 180.0 * dt;
            s.life -= dt;
            s.life > 0.0
        });

        if self.enemy_hp <= 0 {
            self.outcome = CombatOutcome::Victory;
            sfx.push("victory");
        } else if self.player_hp <= 0 {
            self.outcome = CombatOutcome::Defeat;
            sfx.push("defeat");
        }
        self.outcome
    }

    fn damage_enemy(&mut self, dmg: i32, stagger: f32, knockback: f32, sfx: &mut Vec<&'static str>) {
        self.enemy_hp = (self.enemy_hp - dmg).max(0);
        self.enemy_hurt_timer = stagger;
        self.enemy_windup = 0.0;
        self.enemy_vx = knockback;
        self.screen_shake = (self.screen_shake + 2.5).min(5.0);
        self.spawn_sparks(self.enemy_x - 2.0, GROUND_Y - 22.0, [255, 224, 120], 8);
        sfx.push("enemy_hit");
    }

    fn spawn_sparks(&mut self, x: f32, y: f32, color: [u8; 3], count: usize) {
        for i in 0..count {
            let angle = (i as f32 / count as f32) * std::f32::consts::TAU;
            self.sparks.push(Spark {
                pos: Vec2::new(x, y),
                vel: Vec2::new(angle.cos() * 68.0, angle.sin() * 52.0 - 28.0),
                life: 0.25 + (i % 3) as f32 * 0.06,
                color,
            });
        }
    }
}

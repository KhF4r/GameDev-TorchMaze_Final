use crate::levels::{EnemySpawn, TILE_SIZE};
use crate::linalg::{trainer_can_see, Vec2};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnemyAlertState {
    Patrol,
    Warning,
    Chase,
    Search,
}

#[derive(Clone, Debug)]
pub struct Enemy {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: u8,
    pub max_hp: i32,
    pub hp: i32,
    pub pos: Vec2,
    pub dir: Vec2,
    pub patrol_a: Vec2,
    pub patrol_b: Vec2,
    pub to_b: bool,
    pub speed: f32,
    pub fov_range: f32,
    pub fov_deg: f32,
    pub alert_state: EnemyAlertState,
    pub alert_level: f32, // 0.0..1.0
    pub last_seen_pos: Vec2,
    pub search_timer: f32,
    pub defeated: bool,
}

impl Enemy {
    pub fn from_spawn(s: &EnemySpawn, defeated: bool) -> Self {
        let pa = Vec2::new((s.patrol_a.0 * TILE_SIZE) as f32, (s.patrol_a.1 * TILE_SIZE) as f32);
        let pb = Vec2::new((s.patrol_b.0 * TILE_SIZE) as f32, (s.patrol_b.1 * TILE_SIZE) as f32);
        let dir = pb.sub(pa).normalize();
        Self {
            id: s.id,
            name: s.name,
            kind: s.kind,
            max_hp: s.max_hp,
            hp: s.max_hp,
            pos: pa,
            dir: if dir.norm() > 0.0 { dir } else { Vec2::new(1.0, 0.0) },
            patrol_a: pa,
            patrol_b: pb,
            to_b: true,
            speed: s.speed,
            fov_range: s.fov_range,
            fov_deg: s.fov_deg,
            alert_state: EnemyAlertState::Patrol,
            alert_level: 0.0,
            last_seen_pos: pa,
            search_timer: 0.0,
            defeated,
        }
    }

    pub fn center(&self) -> Vec2 {
        Vec2::new(self.pos.x + 8.0, self.pos.y + 8.0)
    }

    /// Update AI musuh. Mengembalikan `(triggered_warning_beep, triggered_combat)`.
    pub fn update<F, G>(
        &mut self,
        player_center: Vec2,
        player_torch_on: bool,
        dt: f32,
        line_clear: F,
        hits_wall: G,
    ) -> (bool, bool)
    where
        F: Fn(Vec2, Vec2) -> bool,
        G: Fn(f32, f32) -> bool,
    {
        if self.defeated {
            return (false, false);
        }

        let effective_range = if player_torch_on {
            self.fov_range * 1.2
        } else {
            self.fov_range * 0.85
        };

        let my_c = self.center();
        let sees_player = trainer_can_see(my_c, self.dir, player_center, effective_range, self.fov_deg)
            && line_clear(my_c, player_center);
        let dist_to_player = player_center.sub(my_c).norm();

        let prev_state = self.alert_state;
        let mut beep = false;

        if sees_player || dist_to_player < 20.0 {
            self.last_seen_pos = player_center;
            self.search_timer = 0.0;
            let fill_rate = if dist_to_player < 32.0 { 1.8 } else { 1.05 };
            self.alert_level = (self.alert_level + fill_rate * dt).min(1.0);
            if self.alert_level >= 1.0 {
                self.alert_state = EnemyAlertState::Chase;
                if prev_state != EnemyAlertState::Chase {
                    beep = true;
                }
            } else {
                self.alert_state = EnemyAlertState::Warning;
                if prev_state == EnemyAlertState::Patrol {
                    beep = true;
                }
            }
        } else {
            match self.alert_state {
                EnemyAlertState::Warning => {
                    self.alert_level = (self.alert_level - 0.55 * dt).max(0.0);
                    if self.alert_level <= 0.01 {
                        self.alert_state = EnemyAlertState::Patrol;
                    }
                }
                EnemyAlertState::Chase => {
                    self.search_timer += dt;
                    if self.search_timer > 1.8 {
                        self.alert_state = EnemyAlertState::Search;
                        self.search_timer = 0.0;
                    }
                }
                EnemyAlertState::Search => {
                    self.search_timer += dt;
                    self.alert_level = (self.alert_level - 0.35 * dt).max(0.0);
                    if self.search_timer > 2.6 {
                        self.alert_state = EnemyAlertState::Patrol;
                        self.alert_level = 0.0;
                    }
                }
                EnemyAlertState::Patrol => {
                    self.alert_level = 0.0;
                }
            }
        }

        // Gerak sesuai state
        match self.alert_state {
            EnemyAlertState::Patrol => {
                let target = if self.to_b { self.patrol_b } else { self.patrol_a };
                let d = target.sub(self.pos);
                if d.norm() <= self.speed.max(0.5) {
                    self.pos = target;
                    self.to_b = !self.to_b;
                } else {
                    let dir = d.normalize();
                    self.dir = dir;
                    self.try_move(dir.scale(self.speed), &hits_wall);
                }
            }
            EnemyAlertState::Warning => {
                let d = player_center.sub(my_c);
                if d.norm() > 1.0 {
                    self.dir = d.normalize();
                }
            }
            EnemyAlertState::Chase => {
                let d = self.last_seen_pos.sub(my_c);
                if d.norm() > 2.0 {
                    let dir = d.normalize();
                    self.dir = dir;
                    self.try_move(dir.scale(self.speed * 1.65), &hits_wall);
                }
            }
            EnemyAlertState::Search => {
                let d = self.last_seen_pos.sub(my_c);
                if d.norm() > 4.0 {
                    let dir = d.normalize();
                    self.dir = dir;
                    self.try_move(dir.scale(self.speed * 0.9), &hits_wall);
                } else {
                    // Tengok kiri-kanan pelan
                    let angle = (self.search_timer * 2.5).sin();
                    self.dir = Vec2::new(angle, (1.0 - angle * angle).max(0.0).sqrt()).normalize();
                }
            }
        }

        let trigger_combat = self.alert_state == EnemyAlertState::Chase && dist_to_player <= 17.5;
        (beep, trigger_combat)
    }

    fn try_move<G>(&mut self, delta: Vec2, hits_wall: &G)
    where
        G: Fn(f32, f32) -> bool,
    {
        let mut next = self.pos.add(delta);
        if hits_wall(next.x, self.pos.y) {
            next.x = self.pos.x;
        }
        if hits_wall(next.x, next.y) {
            next.y = self.pos.y;
        }
        self.pos = next;
    }
}

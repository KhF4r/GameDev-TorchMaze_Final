use serde::{Deserialize, Serialize};

pub const TILE_SIZE: usize = 16;
pub const MAP_W: usize = 28;
pub const MAP_H: usize = 18;

// Kode tile pada MAP:
// 0 = Lantai lab, 1 = Dinding, 2 = Pintu blast (terkunci sampai flag puzzle aktif)
// 3 = Grate / kisi lantai, 4 = Pad Lift, 5 = Terminal puzzle, 6 = Meja isolasi Crest (SL-7)
pub const TILE_FLOOR: u8 = 0;
pub const TILE_WALL: u8 = 1;
pub const TILE_DOOR: u8 = 2;
pub const TILE_GRATE: u8 = 3;
pub const TILE_ELEVATOR: u8 = 4;
pub const TILE_TERMINAL: u8 = 5;
pub const TILE_CREST: u8 = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PickupKind {
    Battery,
    MeleePipe,
    Handgun,
    Ammo,
    AudioLogSl3,
    Medkit,
}

#[derive(Clone, Debug)]
pub struct PickupDef {
    pub id: &'static str,
    pub kind: PickupKind,
    pub tx: usize,
    pub ty: usize,
    pub amount: i32,
}

#[derive(Clone, Debug)]
pub struct TerminalDef {
    pub room: u32, // 1=T01, 2=T03, 3=T04, 4=T05, 5=T07, 6=T11
    pub code: &'static str,
    pub tx: usize,
    pub ty: usize,
}

#[derive(Clone, Debug)]
pub struct DoorDef {
    pub tx: usize,
    pub ty: usize,
    pub required_puzzle_room: u32,
}

#[derive(Clone, Debug)]
pub struct EnemySpawn {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: u8, // 0=Guard, 1..5=Subjek 01..05, 6=Ilmuwan Gila
    pub max_hp: i32,
    pub patrol_a: (usize, usize),
    pub patrol_b: (usize, usize),
    pub speed: f32,
    pub fov_range: f32,
    pub fov_deg: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct LevelPalette {
    pub floor_a: [u8; 3],
    pub floor_b: [u8; 3],
    pub wall_top: [u8; 3],
    pub wall_face: [u8; 3],
    pub accent: [u8; 3],
}

#[derive(Clone, Debug)]
pub struct LevelDef {
    pub level: u8,
    pub name: &'static str,
    pub palette: LevelPalette,
    pub spawn_tx: usize,
    pub spawn_ty: usize,
    pub tiles: [[u8; MAP_W]; MAP_H],
    pub terminals: Vec<TerminalDef>,
    pub doors: Vec<DoorDef>,
    pub pickups: Vec<PickupDef>,
    pub enemies: Vec<EnemySpawn>,
    pub breadcrumbs: Vec<(f32, f32)>,
}

fn parse_map(rows: [&str; MAP_H]) -> [[u8; MAP_W]; MAP_H] {
    let mut out = [[TILE_FLOOR; MAP_W]; MAP_H];
    for (y, row) in rows.iter().enumerate() {
        let bytes = row.as_bytes();
        assert_eq!(
            bytes.len(),
            MAP_W,
            "Map row {y} length {} != {MAP_W}",
            bytes.len()
        );
        for (x, &b) in bytes.iter().enumerate() {
            out[y][x] = match b {
                b'#' => TILE_WALL,
                b'.' => TILE_FLOOR,
                b'D' => TILE_DOOR,
                b':' => TILE_GRATE,
                b'E' => TILE_ELEVATOR,
                b'T' => TILE_TERMINAL,
                b'C' => TILE_CREST,
                other => panic!("Unknown map char: {}", other as char),
            };
        }
    }
    out
}

pub fn build_levels() -> [LevelDef; 7] {
    let sl1 = LevelDef {
        level: 1,
        name: "SL-1: Transisi & Penyimpanan",
        palette: LevelPalette {
            floor_a: [40, 48, 60],
            floor_b: [34, 41, 52],
            wall_top: [70, 82, 98],
            wall_face: [26, 32, 42],
            accent: [110, 195, 235],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#.........#.....T....#",
            "#.....#.........#..........#",
            "#.....#.........#..........#",
            "#...###...###...###..####..#",
            "#...#.....#.#..............#",
            "#...:.....:.#....:::::::...#",
            "#...#.....#.#....#.....#...#",
            "#...#..####.#....#.....#...#",
            "#......#..#.#....#..####...#",
            "#.###..#..#.#..............#",
            "#...#..#..#.#..###..####...#",
            "#...#..#..#.#..#...........#",
            "#...#.....#.#..#...........#",
            "#.........#.#..#....####...#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![TerminalDef {
            room: 1,
            code: "T01",
            tx: 22,
            ty: 2,
        }],
        doors: vec![],
        pickups: vec![
            PickupDef {
                id: "sl1_bat_1",
                kind: PickupKind::Battery,
                tx: 3,
                ty: 13,
                amount: 45,
            },
            PickupDef {
                id: "sl1_pipe",
                kind: PickupKind::MeleePipe,
                tx: 5,
                ty: 15,
                amount: 1,
            },
            PickupDef {
                id: "sl1_bat_2",
                kind: PickupKind::Battery,
                tx: 24,
                ty: 16,
                amount: 40,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl1_guard_1",
            name: "Penjaga Keamanan",
            kind: 0,
            max_hp: 55,
            patrol_a: (18, 11),
            patrol_b: (25, 11),
            speed: 0.42,
            fov_range: 68.0,
            fov_deg: 58.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (60.0, 88.0),
            (84.0, 118.0),
            (132.0, 118.0),
            (204.0, 118.0),
            (270.0, 118.0),
            (340.0, 74.0),
        ],
    };

    let sl2 = LevelDef {
        level: 2,
        name: "SL-2: Labirin Eksperimen",
        palette: LevelPalette {
            floor_a: [34, 52, 50],
            floor_b: [29, 44, 43],
            wall_top: [64, 92, 88],
            wall_face: [20, 34, 33],
            accent: [108, 224, 185],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#.....T...#..........#",
            "#.....#.........#..........#",
            "#.....#..####...#...####...#",
            "#...###.........#..........#",
            "#...#.....###...####..##...#",
            "#...:.....#.#..............#",
            "#...#.....#.#...::::::::...#",
            "#######D###.#...#......#...#",
            "#...........#...#..##..#...#",
            "#..###..#...#...#..##..#...#",
            "#..#....#...#..............#",
            "#..#....#...#####..##..##..#",
            "#.......#...#..........T...#",
            "#..###..#...#::::......#...#",
            "#...........#..............#",
            "############################",
        ]),
        terminals: vec![
            TerminalDef {
                room: 2,
                code: "T03",
                tx: 12,
                ty: 2,
            },
            TerminalDef {
                room: 3,
                code: "T04",
                tx: 23,
                ty: 14,
            },
        ],
        doors: vec![DoorDef {
            tx: 7,
            ty: 9,
            required_puzzle_room: 2, // Cache Handgun dibuka oleh T03
        }],
        pickups: vec![
            PickupDef {
                id: "sl2_handgun",
                kind: PickupKind::Handgun,
                tx: 4,
                ty: 13,
                amount: 1,
            },
            PickupDef {
                id: "sl2_ammo_1",
                kind: PickupKind::Ammo,
                tx: 2,
                ty: 14,
                amount: 6,
            },
            PickupDef {
                id: "sl2_bat_1",
                kind: PickupKind::Battery,
                tx: 14,
                ty: 5,
                amount: 50,
            },
            PickupDef {
                id: "sl2_ammo_2",
                kind: PickupKind::Ammo,
                tx: 23,
                ty: 5,
                amount: 5,
            },
            PickupDef {
                id: "sl2_bat_2",
                kind: PickupKind::Battery,
                tx: 19,
                ty: 16,
                amount: 45,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl2_subj_1",
            name: "Subjek 01",
            kind: 1,
            max_hp: 80,
            patrol_a: (16, 12),
            patrol_b: (25, 12),
            speed: 0.52,
            fov_range: 76.0,
            fov_deg: 62.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (108.0, 102.0),
            (180.0, 74.0),
            (226.0, 102.0),
            (318.0, 120.0),
            (372.0, 196.0),
        ],
    };

    let sl3 = LevelDef {
        level: 3,
        name: "SL-3: Arsip & Ruang Cache",
        palette: LevelPalette {
            floor_a: [48, 36, 52],
            floor_b: [40, 30, 44],
            wall_top: [88, 66, 92],
            wall_face: [28, 20, 32],
            accent: [232, 118, 124],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#......T..#.......T..#",
            "#.....#.........#..........#",
            "#.....#..####...#...####...#",
            "#...###.........#..........#",
            "#...#.....:::...####..##...#",
            "#...:.....#.#..............#",
            "#...#.....#.#...::::::::...#",
            "#...#..####.#...#......#...#",
            "#######D#...#...#..##..#...#",
            "#.......#...#...#..##..#...#",
            "#..##...#...#..............#",
            "#..##...#...#####..##..##..#",
            "#...........#..........T...#",
            "#..##...#...:::::......#...#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![
            TerminalDef {
                room: 5,
                code: "T07",
                tx: 13,
                ty: 2,
            },
            TerminalDef {
                room: 6,
                code: "T11",
                tx: 24,
                ty: 2,
            },
            TerminalDef {
                room: 4,
                code: "T05",
                tx: 23,
                ty: 14,
            },
        ],
        doors: vec![DoorDef {
            tx: 7,
            ty: 10,
            required_puzzle_room: 4, // Cache Audio Log dibuka oleh T05
        }],
        pickups: vec![
            PickupDef {
                id: "sl3_audio_log",
                kind: PickupKind::AudioLogSl3,
                tx: 5,
                ty: 14,
                amount: 1,
            },
            PickupDef {
                id: "sl3_bat_1",
                kind: PickupKind::Battery,
                tx: 2,
                ty: 15,
                amount: 55,
            },
            PickupDef {
                id: "sl3_bat_2",
                kind: PickupKind::Battery,
                tx: 18,
                ty: 4,
                amount: 50,
            },
            PickupDef {
                id: "sl3_ammo_1",
                kind: PickupKind::Ammo,
                tx: 14,
                ty: 16,
                amount: 6,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl3_subj_2",
            name: "Subjek 02",
            kind: 2,
            max_hp: 105,
            patrol_a: (15, 7),
            patrol_b: (25, 7),
            speed: 0.60,
            fov_range: 84.0,
            fov_deg: 66.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (132.0, 96.0),
            (208.0, 74.0),
            (268.0, 120.0),
            (370.0, 198.0),
            (120.0, 178.0),
        ],
    };

    let sl4 = LevelDef {
        level: 4,
        name: "SL-4: Labirin Mutasi (Subjek 03)",
        palette: LevelPalette {
            floor_a: [34, 44, 58],
            floor_b: [28, 36, 48],
            wall_top: [62, 80, 104],
            wall_face: [20, 26, 36],
            accent: [120, 210, 255],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#..........#.........#",
            "#.....#..........#.........#",
            "#.....#..#####...#...####..#",
            "#...###..........#.........#",
            "#...#.....::::...####..##..#",
            "#...:.....#..#.............#",
            "#...#.....#..#...::::::::..#",
            "#...#..####..#...#......#..#",
            "#............#...#..##..#..#",
            "#.####..#....#...#..##..#..#",
            "#.#.....#..................#",
            "#.#.....#....#####..##..##.#",
            "#............#..........T..#",
            "#.####..#....:::::......#..#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![TerminalDef {
            room: 7,
            code: "T01-B",
            tx: 24,
            ty: 14,
        }],
        doors: vec![],
        pickups: vec![
            PickupDef {
                id: "sl4_bat_1",
                kind: PickupKind::Battery,
                tx: 3,
                ty: 14,
                amount: 50,
            },
            PickupDef {
                id: "sl4_med_1",
                kind: PickupKind::Medkit,
                tx: 11,
                ty: 3,
                amount: 35,
            },
            PickupDef {
                id: "sl4_ammo_1",
                kind: PickupKind::Ammo,
                tx: 22,
                ty: 3,
                amount: 6,
            },
            PickupDef {
                id: "sl4_bat_2",
                kind: PickupKind::Battery,
                tx: 19,
                ty: 16,
                amount: 45,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl4_subj_3",
            name: "Subjek 03",
            kind: 3,
            max_hp: 125,
            patrol_a: (16, 12),
            patrol_b: (25, 12),
            speed: 0.64,
            fov_range: 88.0,
            fov_deg: 68.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (108.0, 102.0),
            (176.0, 74.0),
            (244.0, 118.0),
            (318.0, 188.0),
            (372.0, 214.0),
        ],
    };

    let sl5 = LevelDef {
        level: 5,
        name: "SL-5: Labirin Karantina (Subjek 04)",
        palette: LevelPalette {
            floor_a: [44, 48, 36],
            floor_b: [36, 40, 30],
            wall_top: [82, 90, 66],
            wall_face: [26, 30, 20],
            accent: [188, 224, 96],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#.....#..............#",
            "#.....#.....#..............#",
            "#.....#..#..#..#####..###..#",
            "#...###..#..#..............#",
            "#...#....#..#..:::::...##..#",
            "#...:....#..#..#...#.......#",
            "#...#..........#...#..:::..#",
            "#...#..######..#...#..#.#..#",
            "#..............#......#.#..#",
            "#.###..#####...#####..#.#..#",
            "#...#......#...............#",
            "#...#......#...#####..###..#",
            "#......##..#............T..#",
            "#.###..##..#...:::::....#..#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![TerminalDef {
            room: 8,
            code: "T03-B",
            tx: 24,
            ty: 14,
        }],
        doors: vec![],
        pickups: vec![
            PickupDef {
                id: "sl5_bat_1",
                kind: PickupKind::Battery,
                tx: 2,
                ty: 14,
                amount: 55,
            },
            PickupDef {
                id: "sl5_ammo_1",
                kind: PickupKind::Ammo,
                tx: 10,
                ty: 6,
                amount: 6,
            },
            PickupDef {
                id: "sl5_med_1",
                kind: PickupKind::Medkit,
                tx: 23,
                ty: 3,
                amount: 35,
            },
            PickupDef {
                id: "sl5_bat_2",
                kind: PickupKind::Battery,
                tx: 16,
                ty: 16,
                amount: 50,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl5_subj_4",
            name: "Subjek 04",
            kind: 4,
            max_hp: 145,
            patrol_a: (16, 10),
            patrol_b: (25, 10),
            speed: 0.68,
            fov_range: 92.0,
            fov_deg: 70.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (116.0, 148.0),
            (184.0, 148.0),
            (256.0, 118.0),
            (324.0, 188.0),
            (374.0, 214.0),
        ],
    };

    let sl6 = LevelDef {
        level: 6,
        name: "SL-6: Koridor Terdalam (Subjek 05)",
        palette: LevelPalette {
            floor_a: [54, 38, 36],
            floor_b: [44, 30, 28],
            wall_top: [98, 68, 64],
            wall_face: [34, 22, 20],
            accent: [255, 148, 86],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#.........#..........#",
            "#.....#.........#..........#",
            "#.....#..####...#...#####..#",
            "#...###.........#..........#",
            "#...#.....:::...#####..##..#",
            "#...:.....#.#..............#",
            "#...#.....#.#...::::::::...#",
            "#...#..####.#...#......#...#",
            "#...........#...#..##..#...#",
            "#.####..#...#...#..##..#...#",
            "#.#.....#..................#",
            "#.#.....#...#####..##..##..#",
            "#...........#..........T...#",
            "#.####..#...:::::......#...#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![TerminalDef {
            room: 9,
            code: "T04-B",
            tx: 23,
            ty: 14,
        }],
        doors: vec![],
        pickups: vec![
            PickupDef {
                id: "sl6_bat_1",
                kind: PickupKind::Battery,
                tx: 3,
                ty: 14,
                amount: 60,
            },
            PickupDef {
                id: "sl6_med_1",
                kind: PickupKind::Medkit,
                tx: 13,
                ty: 3,
                amount: 45,
            },
            PickupDef {
                id: "sl6_ammo_1",
                kind: PickupKind::Ammo,
                tx: 23,
                ty: 5,
                amount: 8,
            },
            PickupDef {
                id: "sl6_bat_2",
                kind: PickupKind::Battery,
                tx: 18,
                ty: 16,
                amount: 55,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl6_subj_5",
            name: "Subjek 05",
            kind: 5,
            max_hp: 165,
            patrol_a: (15, 7),
            patrol_b: (25, 7),
            speed: 0.72,
            fov_range: 94.0,
            fov_deg: 72.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (132.0, 96.0),
            (204.0, 76.0),
            (268.0, 120.0),
            (322.0, 196.0),
            (366.0, 214.0),
        ],
    };

    let sl7 = LevelDef {
        level: 7,
        name: "SL-7: Core Chamber",
        palette: LevelPalette {
            floor_a: [38, 28, 38],
            floor_b: [30, 22, 30],
            wall_top: [78, 52, 74],
            wall_face: [22, 16, 22],
            accent: [255, 78, 108],
        },
        spawn_tx: 3,
        spawn_ty: 3,
        tiles: parse_map([
            "############################",
            "#..........................#",
            "#.E...#....................#",
            "#.....#....................#",
            "#.....#...####......####...#",
            "#...###....................#",
            "#.........::::......::::...#",
            "#..........................#",
            "#.....#......##....##......#",
            "#.....#......##....##......#",
            "#.....#....................#",
            "#..........................#",
            "#.....#...::::......::::...#",
            "#.....#....................#",
            "#.........#............C...#",
            "#.........#................#",
            "#..........................#",
            "############################",
        ]),
        terminals: vec![],
        doors: vec![],
        pickups: vec![
            PickupDef {
                id: "sl7_bat_1",
                kind: PickupKind::Battery,
                tx: 3,
                ty: 14,
                amount: 60,
            },
            PickupDef {
                id: "sl7_ammo_1",
                kind: PickupKind::Ammo,
                tx: 7,
                ty: 15,
                amount: 8,
            },
            PickupDef {
                id: "sl7_med_1",
                kind: PickupKind::Medkit,
                tx: 9,
                ty: 2,
                amount: 45,
            },
        ],
        enemies: vec![EnemySpawn {
            id: "sl7_scientist",
            name: "Ilmuwan Gila",
            kind: 6,
            max_hp: 220,
            patrol_a: (16, 7),
            patrol_b: (23, 12),
            speed: 0.76,
            fov_range: 100.0,
            fov_deg: 78.0,
        }],
        breadcrumbs: vec![
            (56.0, 56.0),
            (132.0, 118.0),
            (220.0, 180.0),
            (310.0, 212.0),
            (348.0, 224.0), // Dekat boneka teddy bear di samping ruang isolasi Crest
        ],
    };

    [sl1, sl2, sl3, sl4, sl5, sl6, sl7]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn levels_spawns_and_pickups_are_walkable() {
        for lvl in build_levels() {
            assert_ne!(lvl.tiles[lvl.spawn_ty][lvl.spawn_tx], TILE_WALL);
            for p in &lvl.pickups {
                assert_ne!(
                    lvl.tiles[p.ty][p.tx], TILE_WALL,
                    "pickup {} in wall on level {}",
                    p.id, lvl.level
                );
            }
            for e in &lvl.enemies {
                assert_ne!(lvl.tiles[e.patrol_a.1][e.patrol_a.0], TILE_WALL);
                assert_ne!(lvl.tiles[e.patrol_b.1][e.patrol_b.0], TILE_WALL);
            }
            for d in &lvl.doors {
                assert_eq!(lvl.tiles[d.ty][d.tx], TILE_DOOR);
            }
        }
    }
}

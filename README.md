# Torch Maze (SL-1 s.d. SL-3)

Game labirin gelap 2D berbasis **Rust + WebAssembly** dengan framebuffer piksel **`320×180` (16:9)**, senter kerucut berbasis vektor, AI *warning system*, combat 1v1 *side-view* (Melee & Handgun), serta backend **Axum + SQLite + Argon2** dari base **`starter4`**.

## Anggota
- Muhammad Rasyad An Nazhif (251524078)
- Khalifah Muhammad Farras (251524073)

## Cakupan 6 Topik Aljabar Linear
| Topik | Materi | Implementasi |
|---|---|---|
| **T01** | Operasi matriks & SPL dasar | Terminal SL-1 (`A·v`, `Aᵀ`) + matriks modifier damage/stagger/knockback di `combat.rs` |
| **T03** | Invers Gauss-Jordan | Terminal SL-2 (dekripsi kunci cache Handgun) |
| **T04** | SPL non-homogen (3 tipe solusi) | Terminal SL-2 (stabilizer lift ke SL-3) |
| **T05** | SPL homogen | Terminal SL-3 (bypass listrik cache Audio Log) |
| **T07** | Vektor, proyeksi, dot, cross | Senter kerucut 72-ray, wall sliding, LOS musuh, proyektil combat, & Terminal SL-3 (`a × b`) |
| **T11** | Basis, rank, nulitas | Terminal SL-3 (validasi arsip) |

## Kontrol
- **Eksplorasi:** `WASD` / Panah gerak, **Mouse** arah senter, `F` senter ON/OFF, `E` interaksi (pickup / terminal / lift / Audio Log), `1/2` pilih senjata, `J` serang musuh dekat, `P` debug cahaya.
- **Combat 1v1:** `A/D` (atau `←/→`) gerak, `J/Z` serang ringan / tembak, `K/X` serang berat / reload, `L/Shift` tangkis, `Space` dash, `1/2` ganti senjata, `Esc` kabur.

## Cara Menjalankan (Windows)

```powershell
# 1. Uji modul Rust & bangun WebAssembly
cd game_wasm
cargo test --locked
wasm-pack build --target web --out-dir ../public/pkg

# 2. Jalankan server Axum + SQLite
cd ..\server
cargo run --locked
```

Buka **`http://localhost:43110`**. Akun baru dibuat otomatis saat login pertama; progres dan *audit log* terminal tersimpan di `server/game.db`.

*(Catatan: jika `link.exe` belum ada di PATH, jalankan dari **Developer Command Prompt for VS 2022**.)*

## Struktur Proyek
- `game_wasm/src/linalg.rs` — Operasi vektor (`dot`, `norm`, `normalize`, `project_onto`, `slide_along_wall`, `in_fov_cone`)
- `game_wasm/src/matrix_lab.rs` — Operasi matriks, determinan OBE, invers Gauss-Jordan, rank/nulitas, SPL non-homogen & homogen, cross product 3D
- `game_wasm/src/levels.rs` — Peta multi-ruangan SL-1..SL-3, pickup, terminal, pintu blast, jejak kapas boneka
- `game_wasm/src/ai.rs` — Patroli musuh, *warning system* (`?` → `!`), search & chase
- `game_wasm/src/combat.rs` — Arena combat 1v1 *side-view* (Melee & Handgun) + perkalian matriks buff (`T01`)
- `game_wasm/src/gfx.rs` — Renderer framebuffer piksel `320×180` + pencahayaan senter kerucut 72-ray + radius darurat
- `server/` — Axum REST API + Argon2 + SQLite (`player_saves` & `spl_audit_logs`)
- `public/index.html` & `public/audio.js` — Shell Canvas piksel, HUD, panel terminal, lift, subtitle Audio Log, & Web Audio API prosedural

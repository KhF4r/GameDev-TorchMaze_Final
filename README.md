# Torch Maze (SL-1 s.d. SL-7)

Game labirin gelap 2D (*Survival Horror / Action-Adventure*) berbasis **Rust + WebAssembly** dengan framebuffer piksel **`320×180` (16:9)**, senter kerucut berbasis vektor, AI *warning system*, combat 1v1 *side-view* (Melee & Handgun), serta backend **Axum + SQLite + Argon2** dari base **`starter4`**.

Kroyte menyusup ke 7 sub-level rahasia laboratorium untuk menyelamatkan adiknya, Crest, mengikuti jejak kapas putih boneka teddy bear di tengah kegelapan.

## Anggota
- Muhammad Rasyad An Nazhif (251524078)
- Khalifah Muhammad Farras (251524073)

## Cakupan 6 Topik Aljabar Linear
| Topik | Materi | Implementasi |
|---|---|---|
| **T01** | Operasi matriks & SPL dasar | Terminal SL-1 (`T01`), Terminal SL-4 (`T01-B`) + matriks modifier damage/stagger/knockback di `combat.rs` |
| **T03** | Invers Gauss-Jordan | Terminal SL-2 (`T03`, kunci cache Handgun) & Terminal SL-5 (`T03-B`, karantina) |
| **T04** | SPL non-homogen (3 tipe solusi) | Terminal SL-2 (`T04`, stabilizer lift SL-3) & Terminal SL-6 (`T04-B`, segel Core Chamber) |
| **T05** | SPL homogen | Terminal SL-3 (`T05`, bypass listrik cache Audio Log) |
| **T07** | Vektor, proyeksi, dot, cross | Senter kerucut 72-ray, wall sliding, LOS musuh, proyektil combat, & Terminal SL-3 (`T07`: `a × b`) |
| **T11** | Basis, rank, nulitas | Terminal SL-3 (`T11`, validasi arsip & akses SL-4) |

## Progres Sub-Level (SL-1 s.d. SL-7)
- **SL-1 (*Transisi & Penyimpanan*):** Penjaga Keamanan, Baterai, Pipa Besi (Melee), Terminal `T01`.
- **SL-2 (*Labirin Eksperimen*):** Subjek 01, Terminal `T03` (cache Handgun + Ammo), Terminal `T04`.
- **SL-3 (*Arsip & Ruang Cache*):** Subjek 02, Terminal `T05` (cache Audio Log *Subjek 06 — 19 Mei*), `T07`, `T11`.
- **SL-4 (*Labirin Mutasi*):** Subjek 03, Medkit/Baterai/Ammo, Terminal `T01-B`.
- **SL-5 (*Labirin Karantina*):** Subjek 04, Medkit/Baterai/Ammo, Terminal `T03-B`.
- **SL-6 (*Koridor Terdalam*):** Subjek 05, persiapan akhir, Terminal `T04-B`.
- **SL-7 (*Core Chamber*):** Bos **Ilmuwan Gila** (*Adaptive Regeneration* & *Neural Overdrive*), ruang isolasi Crest & boneka teddy bear putih; memicu **Good Ending** (kalahkan bos lalu tekan `E` di dekat Crest) atau **Bad Ending** (tumbang di Core Chamber).

## Kontrol
- **Eksplorasi:** `WASD` / Panah gerak, **Mouse** arah senter, `F` senter ON/OFF, `E` interaksi (pickup / terminal / lift / Audio Log / bebaskan Crest), `1/2` pilih senjata, `J` serang musuh dekat, `P` debug cahaya.
- **Combat 1v1:** `A/D` (atau `←/→`) gerak, `J/Z` serang ringan / tembak, `K/X` serang berat / reload, `L/Shift` tangkis, `Space` dash, `1/2` ganti senjata, `Esc` kabur *(non-boss)*.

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
- `game_wasm/src/levels.rs` — Peta multi-ruangan SL-1..SL-7, pickup, terminal, pintu blast, jejak kapas boneka, Crest
- `game_wasm/src/ai.rs` — Patroli musuh, *warning system* (`?` → `!`), search & chase
- `game_wasm/src/combat.rs` — Arena combat 1v1 *side-view* (Melee & Handgun), bos *Adaptive Regeneration* + *Neural Overdrive*, & perkalian matriks buff (`T01`)
- `game_wasm/src/gfx.rs` — Renderer framebuffer piksel `320×180`, pencahayaan senter kerucut 72-ray, radius darurat, & Core Chamber
- `migrations/` — `01_init.sql`, `02_torch_maze_state.sql`, `03_spl_audit_logs.sql`, `04_expand_sl7.sql`
- `server/` — Axum REST API + Argon2 + SQLite (`player_saves` & `spl_audit_logs`)
- `public/index.html` & `public/audio.js` — Shell Canvas piksel, HUD, panel terminal, lift SL-1..SL-7, subtitle Audio Log, modal Ending, & Web Audio API prosedural

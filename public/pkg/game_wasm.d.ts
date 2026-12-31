/* tslint:disable */
/* eslint-disable */

export class GameEngine {
    free(): void;
    [Symbol.dispose](): void;
    dev_jump_level(target: number): boolean;
    dev_unlock_all(): void;
    dev_unlock_all_maps(): void;
    export_state_json(): string;
    flee_combat(): void;
    get_buffer_ptr(): number;
    get_height(): number;
    get_level_preview_json(level: number): string;
    get_map_state_json(): string;
    /**
     * Data ringan per-frame untuk lapisan sprite HD (posisi layar logis 320x180, arah, status gerak).
     */
    get_player_view_json(): string;
    get_skip_cutscene(): boolean;
    get_ui_snapshot_json(): string;
    get_width(): number;
    /**
     * Data dunia yang berubah tiap frame (pemain, senter, musuh, pintu terbuka, pickup terambil, drop clue).
     */
    get_world_dynamic_json(): string;
    /**
     * Data dunia yang STATIS per level (peta, palet, terminal, pintu, pickup) untuk renderer HD-2D. Panggil saat level berganti.
     */
    get_world_static_json(): string;
    import_state_json(json: string): boolean;
    /**
     * Aksi tombol `E`: pickup / terminal / lift.
     * Mengembalikan string JSON aksi agar UI membuka overlay jika perlu.
     */
    interact(): string;
    /**
     * Dipanggil dari JS setelah PNG atlas didekode ke RGBA (lebar*tinggi*4 byte).
     */
    load_sprite_atlas(rgba: Uint8Array | number[], w: number, h: number): boolean;
    mark_puzzle_solved(room: number): void;
    constructor();
    reset_after_defeat(): void;
    reset_new_game(): void;
    select_weapon(weapon: number): void;
    set_aim_dir(dx: number, dy: number): void;
    set_debug_light(enabled: boolean): void;
    set_god_mode(enabled: boolean): void;
    /**
     * true = sprite pemain digambar oleh lapisan HD di JS, jadi mesin tidak menggambar pemain.
     */
    set_hero_overlay(on: boolean): void;
    set_input(mask: number): void;
    set_skip_cutscene(enabled: boolean): void;
    step(dt_sec: number): void;
    take_sfx_json(): string;
    toggle_debug_light(): boolean;
    toggle_torch(): void;
    travel_to_level(target: number): boolean;
}

export function lab_check(room: number, answers_json: string): boolean;

export function lab_problem(room: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_gameengine_free: (a: number, b: number) => void;
    readonly gameengine_dev_jump_level: (a: number, b: number) => number;
    readonly gameengine_dev_unlock_all: (a: number) => void;
    readonly gameengine_dev_unlock_all_maps: (a: number) => void;
    readonly gameengine_export_state_json: (a: number) => [number, number];
    readonly gameengine_flee_combat: (a: number) => void;
    readonly gameengine_get_buffer_ptr: (a: number) => number;
    readonly gameengine_get_height: (a: number) => number;
    readonly gameengine_get_level_preview_json: (a: number, b: number) => [number, number];
    readonly gameengine_get_map_state_json: (a: number) => [number, number];
    readonly gameengine_get_player_view_json: (a: number) => [number, number];
    readonly gameengine_get_skip_cutscene: (a: number) => number;
    readonly gameengine_get_ui_snapshot_json: (a: number) => [number, number];
    readonly gameengine_get_width: (a: number) => number;
    readonly gameengine_get_world_dynamic_json: (a: number) => [number, number];
    readonly gameengine_get_world_static_json: (a: number) => [number, number];
    readonly gameengine_import_state_json: (a: number, b: number, c: number) => number;
    readonly gameengine_interact: (a: number) => [number, number];
    readonly gameengine_load_sprite_atlas: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly gameengine_mark_puzzle_solved: (a: number, b: number) => void;
    readonly gameengine_new: () => number;
    readonly gameengine_reset_after_defeat: (a: number) => void;
    readonly gameengine_reset_new_game: (a: number) => void;
    readonly gameengine_select_weapon: (a: number, b: number) => void;
    readonly gameengine_set_aim_dir: (a: number, b: number, c: number) => void;
    readonly gameengine_set_debug_light: (a: number, b: number) => void;
    readonly gameengine_set_god_mode: (a: number, b: number) => void;
    readonly gameengine_set_hero_overlay: (a: number, b: number) => void;
    readonly gameengine_set_input: (a: number, b: number) => void;
    readonly gameengine_set_skip_cutscene: (a: number, b: number) => void;
    readonly gameengine_step: (a: number, b: number) => void;
    readonly gameengine_take_sfx_json: (a: number) => [number, number];
    readonly gameengine_toggle_debug_light: (a: number) => number;
    readonly gameengine_toggle_torch: (a: number) => void;
    readonly gameengine_travel_to_level: (a: number, b: number) => number;
    readonly lab_check: (a: number, b: number, c: number) => number;
    readonly lab_problem: (a: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

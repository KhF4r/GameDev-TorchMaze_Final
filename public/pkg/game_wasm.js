/* @ts-self-types="./game_wasm.d.ts" */

export class GameEngine {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        GameEngineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_gameengine_free(ptr, 0);
    }
    /**
     * @param {number} target
     * @returns {boolean}
     */
    dev_jump_level(target) {
        const ret = wasm.gameengine_dev_jump_level(this.__wbg_ptr, target);
        return ret !== 0;
    }
    dev_unlock_all() {
        wasm.gameengine_dev_unlock_all(this.__wbg_ptr);
    }
    dev_unlock_all_maps() {
        wasm.gameengine_dev_unlock_all_maps(this.__wbg_ptr);
    }
    /**
     * @returns {string}
     */
    export_state_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_export_state_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    flee_combat() {
        wasm.gameengine_flee_combat(this.__wbg_ptr);
    }
    /**
     * @returns {number}
     */
    get_buffer_ptr() {
        const ret = wasm.gameengine_get_buffer_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    get_height() {
        const ret = wasm.gameengine_get_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} level
     * @returns {string}
     */
    get_level_preview_json(level) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_level_preview_json(this.__wbg_ptr, level);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {string}
     */
    get_map_state_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_map_state_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Data ringan per-frame untuk lapisan sprite HD (posisi layar logis 320x180, arah, status gerak).
     * @returns {string}
     */
    get_player_view_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_player_view_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {boolean}
     */
    get_skip_cutscene() {
        const ret = wasm.gameengine_get_skip_cutscene(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {string}
     */
    get_ui_snapshot_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_ui_snapshot_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    get_width() {
        const ret = wasm.gameengine_get_width(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Data dunia yang berubah tiap frame (pemain, senter, musuh, pintu terbuka, pickup terambil, drop clue).
     * @returns {string}
     */
    get_world_dynamic_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_world_dynamic_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Data dunia yang STATIS per level (peta, palet, terminal, pintu, pickup) untuk renderer HD-2D. Panggil saat level berganti.
     * @returns {string}
     */
    get_world_static_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_get_world_static_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string} json
     * @returns {boolean}
     */
    import_state_json(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.gameengine_import_state_json(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * Aksi tombol `E`: pickup / terminal / lift.
     * Mengembalikan string JSON aksi agar UI membuka overlay jika perlu.
     * @returns {string}
     */
    interact() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_interact(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Dipanggil dari JS setelah PNG atlas didekode ke RGBA (lebar*tinggi*4 byte).
     * @param {Uint8Array | number[]} rgba
     * @param {number} w
     * @param {number} h
     * @returns {boolean}
     */
    load_sprite_atlas(rgba, w, h) {
        const val2 = +w;
        const val3 = +h;
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.gameengine_load_sprite_atlas(this.__wbg_ptr, ptr0, len0, val2, val3);
        return ret !== 0;
    }
    /**
     * @param {number} room
     */
    mark_puzzle_solved(room) {
        wasm.gameengine_mark_puzzle_solved(this.__wbg_ptr, room);
    }
    constructor() {
        const ret = wasm.gameengine_new();
        this.__wbg_ptr = ret;
        GameEngineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    reset_after_defeat() {
        wasm.gameengine_reset_after_defeat(this.__wbg_ptr);
    }
    reset_new_game() {
        wasm.gameengine_reset_new_game(this.__wbg_ptr);
    }
    /**
     * @param {number} weapon
     */
    select_weapon(weapon) {
        wasm.gameengine_select_weapon(this.__wbg_ptr, weapon);
    }
    /**
     * @param {number} dx
     * @param {number} dy
     */
    set_aim_dir(dx, dy) {
        wasm.gameengine_set_aim_dir(this.__wbg_ptr, dx, dy);
    }
    /**
     * @param {boolean} enabled
     */
    set_debug_light(enabled) {
        wasm.gameengine_set_debug_light(this.__wbg_ptr, enabled);
    }
    /**
     * @param {boolean} enabled
     */
    set_god_mode(enabled) {
        wasm.gameengine_set_god_mode(this.__wbg_ptr, enabled);
    }
    /**
     * true = sprite pemain digambar oleh lapisan HD di JS, jadi mesin tidak menggambar pemain.
     * @param {boolean} on
     */
    set_hero_overlay(on) {
        wasm.gameengine_set_hero_overlay(this.__wbg_ptr, on);
    }
    /**
     * @param {number} mask
     */
    set_input(mask) {
        wasm.gameengine_set_input(this.__wbg_ptr, mask);
    }
    /**
     * @param {boolean} enabled
     */
    set_skip_cutscene(enabled) {
        wasm.gameengine_set_skip_cutscene(this.__wbg_ptr, enabled);
    }
    /**
     * @param {number} dt_sec
     */
    step(dt_sec) {
        wasm.gameengine_step(this.__wbg_ptr, dt_sec);
    }
    /**
     * @returns {string}
     */
    take_sfx_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.gameengine_take_sfx_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {boolean}
     */
    toggle_debug_light() {
        const ret = wasm.gameengine_toggle_debug_light(this.__wbg_ptr);
        return ret !== 0;
    }
    toggle_torch() {
        wasm.gameengine_toggle_torch(this.__wbg_ptr);
    }
    /**
     * @param {number} target
     * @returns {boolean}
     */
    travel_to_level(target) {
        const ret = wasm.gameengine_travel_to_level(this.__wbg_ptr, target);
        return ret !== 0;
    }
}
if (Symbol.dispose) GameEngine.prototype[Symbol.dispose] = GameEngine.prototype.free;

/**
 * @param {number} room
 * @param {string} answers_json
 * @returns {boolean}
 */
export function lab_check(room, answers_json) {
    const val2 = +room;
    const ptr0 = passStringToWasm0(answers_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.lab_check(val2, ptr0, len0);
    return ret !== 0;
}

/**
 * @param {number} room
 * @returns {string}
 */
export function lab_problem(room) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.lab_problem(room);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./game_wasm_bg.js": import0,
    };
}

const GameEngineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_gameengine_free(ptr, 1));

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('game_wasm_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };

// Renderer HD-2D Prosedural (Octopath Traveler x The Last Night) untuk Torch Maze.
// - 100% dinamis dari data map WASM (edit map di levels.rs otomatis membangun ulang arsitektur, lampu, pipa, genangan, dan prop)
// - Preset kualitas Low / Mid / High (bisa diganti live lewat Settings)
// - Optimasi penuh: InstancedMesh, virtual LightManager pool, cache normal map sprite, zero per-frame GC spikes

import * as THREE from 'three';
import {
  CinematicPipeline,
  LAYER,
  LightManager,
  QUALITY_PRESETS,
  injectSpriteRimLighting,
  injectWallCutaway,
  makeHoloScreenMaterial,
  makeWetFloorMaterial,
  normalizeQuality,
} from './hd2d_pipeline.js';

const TILE = 16;
const WALL_H = 1.48;
const HERO_H = 1.72;
const REF_H = 126;
// Sudut diorama ala Octopath Traveler (~39.5 derajat elevasi -> tampak muka dinding, lampu, refleksi, & depth bokeh)
const CAM_OFFSET = new THREE.Vector3(0, 7.9, 9.6);
const TILT = { FLOOR: 0, WALL: 1, DOOR: 2, GRATE: 3, ELEVATOR: 4, TERMINAL: 5, CREST: 6 };

const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------- Utilitas Tekstur Pixel-Art & Normal Map ----------
function canvasTex(c, srgb = true, nearest = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
  t.minFilter = nearest ? THREE.NearestMipmapLinearFilter : THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function normalFromCanvas(src, strength = 2.0) {
  const w = src.width, h = src.height;
  const sd = src.getContext('2d').getImageData(0, 0, w, h).data;
  const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    hgt[i] = (sd[i * 4] * 0.299 + sd[i * 4 + 1] * 0.587 + sd[i * 4 + 2] * 0.114) / 255;
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), out = x.createImageData(w, h);
  const H = (xx, yy) => hgt[((yy + h) % h) * w + ((xx + w) % w)];
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const dx = (H(xx + 1, yy - 1) + 2 * H(xx + 1, yy) + H(xx + 1, yy + 1)) - (H(xx - 1, yy - 1) + 2 * H(xx - 1, yy) + H(xx - 1, yy + 1));
      const dy = (H(xx - 1, yy + 1) + 2 * H(xx, yy + 1) + H(xx + 1, yy + 1)) - (H(xx - 1, yy - 1) + 2 * H(xx, yy - 1) + H(xx + 1, yy - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (yy * w + xx) * 4;
      out.data[o] = ((nx / l) * 0.5 + 0.5) * 255;
      out.data[o + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      out.data[o + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  x.putImageData(out, 0, 0);
  return c;
}

// Normal map siluet membulat untuk sprite 2D (teknik The Last Night -> sprite bereaksi 3D terhadap cahaya & rim light)
function roundedNormalFromSprite(srcCanvas, strength = 1.7) {
  const w = srcCanvas.width, h = srcCanvas.height;
  const sd = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  let a = new Float32Array(w * h);
  let b = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = sd[i * 4 + 3] > 90 ? 1 : 0;
  // 2-pass box blur radius 2 -> profil ketinggian membulat di tepi siluet
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0, cnt = 0;
        for (let k = -2; k <= 2; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < w) { sum += a[y * w + xx]; cnt++; }
        }
        b[y * w + x] = sum / cnt;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0, cnt = 0;
        for (let k = -2; k <= 2; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < h) { sum += b[yy * w + x]; cnt++; }
        }
        a[y * w + x] = sum / cnt;
      }
    }
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), out = ctx.createImageData(w, h);
  const G = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : a[yy * w + xx]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (G(x + 1, y) - G(x - 1, y)) * strength;
      const dy = (G(x, y + 1) - G(x, y - 1)) * strength;
      let nx = -dx, ny = dy, nz = 0.65;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      out.data[o] = ((nx / l) * 0.5 + 0.5) * 255;
      out.data[o + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      out.data[o + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

// ---------- Tekstur Prosedural Lantai + Baked Contact AO ----------
function makeFloorAtlas(world) {
  const P = 32, W = world.w * P, H = world.h * P;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), pal = world.palette, R = rng(13 + world.level * 97);
  const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= world.w || ty >= world.h ? TILT.WALL : world.tiles[ty * world.w + tx]);

  for (let ty = 0; ty < world.h; ty++) {
    for (let tx = 0; tx < world.w; tx++) {
      const t = tileAt(tx, ty), ox = tx * P, oy = ty * P, chk = (tx + ty) & 1;
      const base = mix(chk ? pal.floor_a : pal.floor_b, [28, 36, 48], 0.16);
      x.fillStyle = rgb(base);
      x.fillRect(ox, oy, P, P);

      // Tekstur beton/panel pixel-art dengan variasi halus
      for (let i = 0; i < 34; i++) {
        const d = R() < 0.52 ? [0, 0, 0] : [255, 255, 255];
        x.fillStyle = rgb(mix(base, d, 0.08 + R() * 0.11));
        x.fillRect(ox + (R() * P | 0), oy + (R() * P | 0), 1 + (R() * 3 | 0), 1 + (R() * 2 | 0));
      }
      // Sub-panel & sambungan ubin (celah gelap menangkap genangan air)
      x.fillStyle = 'rgba(0,0,0,0.46)';
      x.fillRect(ox, oy, P, 1); x.fillRect(ox, oy, 1, P);
      x.fillStyle = 'rgba(0,0,0,0.18)';
      x.fillRect(ox, oy + 16, P, 1); x.fillRect(ox + 16, oy, 1, P);
      x.fillStyle = 'rgba(255,255,255,0.08)';
      x.fillRect(ox + 1, oy + 1, P - 2, 1); x.fillRect(ox + 1, oy + 1, 1, P - 2);

      // Tile khusus
      if (t === TILT.GRATE) {
        x.fillStyle = '#090d12'; x.fillRect(ox + 2, oy + 2, P - 4, P - 4);
        // Sinar lembut dari ventilasi bawah lantai
        x.fillStyle = rgb(mix(pal.accent, [30, 60, 72], 0.65));
        x.fillRect(ox + 4, oy + 4, P - 8, P - 8);
        x.fillStyle = '#3c4654';
        for (let i = 0; i < 6; i++) x.fillRect(ox + 3 + i * 4, oy + 2, 2, P - 4);
        x.fillStyle = '#252c36'; x.fillRect(ox + 2, oy + 15, P - 4, 2);
      } else if (t === TILT.ELEVATOR) {
        x.fillStyle = rgb(mix(pal.accent, [14, 18, 24], 0.62));
        x.fillRect(ox + 1, oy + 1, P - 2, P - 2);
        // Garis hazard kuning-hitam di tepi lift
        for (let i = 0; i < 8; i++) {
          x.fillStyle = i % 2 === 0 ? rgb(pal.accent) : '#14171e';
          x.fillRect(ox + 2 + i * 3.5, oy + 2, 3.5, 3);
          x.fillRect(ox + 2 + i * 3.5, oy + P - 5, 3.5, 3);
        }
        x.strokeStyle = rgb(pal.accent); x.lineWidth = 1.5;
        x.strokeRect(ox + 6, oy + 7, P - 12, P - 14);
        x.fillStyle = rgb(mix(pal.accent, [255, 255, 255], 0.35));
        x.fillRect(ox + 14, oy + 10, 4, 12);
      } else if (t === TILT.CREST) {
        x.fillStyle = '#18242c'; x.fillRect(ox + 1, oy + 1, P - 2, P - 2);
        x.strokeStyle = '#5ef2b6'; x.lineWidth = 2;
        x.beginPath(); x.arc(ox + 16, oy + 16, 11, 0, Math.PI * 2); x.stroke();
      } else if (t === TILT.DOOR) {
        x.fillStyle = '#161b22'; x.fillRect(ox, oy + 10, P, 12);
        x.fillStyle = rgb(mix(pal.accent, [255, 110, 90], 0.5));
        for (let i = 0; i < 4; i++) x.fillRect(ox + 2 + i * 8, oy + 11, 4, 2);
      }

      // Contact Ambient Occlusion di sepanjang tepi dinding -> membuat bangunan menapak berat & nyata di lantai!
      if (t !== TILT.WALL) {
        const aoN = tileAt(tx, ty - 1) === TILT.WALL;
        const aoS = tileAt(tx, ty + 1) === TILT.WALL;
        const aoW = tileAt(tx - 1, ty) === TILT.WALL;
        const aoE = tileAt(tx + 1, ty) === TILT.WALL;
        if (aoN) { const g = x.createLinearGradient(0, oy, 0, oy + 11); g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(ox, oy, P, 11); }
        if (aoS) { const g = x.createLinearGradient(0, oy + P, 0, oy + P - 9); g.addColorStop(0, 'rgba(0,0,0,0.52)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(ox, oy + P - 9, P, 9); }
        if (aoW) { const g = x.createLinearGradient(ox, 0, ox + 10, 0); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(ox, oy, 10, P); }
        if (aoE) { const g = x.createLinearGradient(ox + P, 0, ox + P - 10, 0); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(ox + P - 10, oy, 10, P); }
      }
    }
  }
  return c;
}

// ---------- Tekstur Arsitektur Dinding Industrial Lab ----------
function makeWallTextures(world) {
  const P = 48, pal = world.palette, R = rng(73 + world.level * 31);
  const side = document.createElement('canvas'); side.width = side.height = P;
  const x = side.getContext('2d');
  const face = mix(pal.wall_face, [46, 58, 76], 0.22);
  x.fillStyle = rgb(face); x.fillRect(0, 0, P, P);

  // Gradien kedalaman vertikal (bawah lebih gelap/lembap, atas sedikit lebih terang)
  const vg = x.createLinearGradient(0, 0, 0, P);
  vg.addColorStop(0, 'rgba(255,255,255,0.12)');
  vg.addColorStop(0.65, 'rgba(0,0,0,0.04)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  x.fillStyle = vg; x.fillRect(0, 0, P, P);

  // Noise & patina panel lab
  for (let i = 0; i < 95; i++) {
    x.fillStyle = rgb(mix(face, R() < 0.55 ? [0, 0, 0] : [255, 255, 255], 0.1 + R() * 0.14));
    x.fillRect(R() * P | 0, R() * P | 0, 1 + (R() * 4 | 0), 1 + (R() * 2 | 0));
  }
  // Cornice atas, panel tengah, & baseboard bawah
  x.fillStyle = rgb(mix(pal.wall_top, [220, 232, 248], 0.14)); x.fillRect(0, 0, P, 5);
  x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(0, 5, P, 2);
  // Strip aksen tipis industrial
  x.fillStyle = rgb(mix(pal.accent, face, 0.55)); x.fillRect(0, 20, P, 3);
  x.fillStyle = 'rgba(0,0,0,0.48)'; x.fillRect(0, 19, P, 1); x.fillRect(0, 23, P, 1);
  // Garis panel vertikal + paku keling (rivets)
  x.fillStyle = 'rgba(0,0,0,0.45)';
  x.fillRect(0, 6, 2, P - 14); x.fillRect(23, 6, 2, P - 14);
  x.fillStyle = 'rgba(255,255,255,0.14)';
  x.fillRect(2, 7, 1, P - 16); x.fillRect(25, 7, 1, P - 16);
  // Baseboard bawah (kickplate metal gelap)
  x.fillStyle = rgb(mix(face, [10, 14, 20], 0.55)); x.fillRect(0, P - 9, P, 9);
  x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, P - 9, P, 1);
  // Paku keling
  x.fillStyle = rgb(mix(face, [255, 255, 255], 0.3));
  for (const [rx, ry] of [[5, 10], [19, 10], [29, 10], [43, 10], [5, 31], [19, 31], [29, 31], [43, 31]]) {
    x.fillRect(rx, ry, 2, 2);
  }

  // Atap dinding (top cap dengan bevel jelas agar siluet labirin terbaca tajam)
  const top = document.createElement('canvas'); top.width = top.height = 32;
  const tx = top.getContext('2d');
  const tc = mix(pal.wall_top, [20, 26, 38], 0.35);
  tx.fillStyle = rgb(tc); tx.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 36; i++) {
    tx.fillStyle = rgb(mix(tc, R() < 0.5 ? [0, 0, 0] : [255, 255, 255], 0.1));
    tx.fillRect(R() * 32 | 0, R() * 32 | 0, 2, 1);
  }
  tx.strokeStyle = rgb(mix(pal.wall_top, [255, 255, 255], 0.18)); tx.lineWidth = 2; tx.strokeRect(1, 1, 30, 30);
  tx.strokeStyle = 'rgba(0,0,0,0.55)'; tx.lineWidth = 1; tx.strokeRect(3.5, 3.5, 25, 25);

  return { side, top };
}

// ---------- Sprite Musuh Prosedural + Normal Map Membulat ----------
function outlineCanvas(c) {
  const w = c.width, h = c.height, x = c.getContext('2d');
  const d = x.getImageData(0, 0, w, h), a = d.data, o = new Uint8ClampedArray(a);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      if (a[(yy * w + xx) * 4 + 3] !== 0) continue;
      let hit = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = xx + dx, Y = yy + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && a[(Y * w + X) * 4 + 3] > 0) { hit = true; break; }
      }
      if (hit) { const i = (yy * w + xx) * 4; o[i] = 10; o[i + 1] = 10; o[i + 2] = 16; o[i + 3] = 255; }
    }
  }
  d.data.set(o); x.putImageData(d, 0, 0);
}

const ENEMY_STYLE = [
  { skin: '#4d5975', cloth: '#1f273d', eye: '#ffd24a', h: 1.72 },
  { skin: '#9aa69a', cloth: '#d8d8cf', eye: '#ffb02e', h: 1.88 },
  { skin: '#877260', cloth: '#3f503e', eye: '#ff6a2e', h: 1.98 },
  { skin: '#748ba8', cloth: '#293852', eye: '#7cf0ff', h: 2.02 },
  { skin: '#947090', cloth: '#4a2946', eye: '#ff4fd8', h: 2.08 },
  { skin: '#64927e', cloth: '#224236', eye: '#9dff5a', h: 2.16 },
  { skin: '#dfd9d0', cloth: '#f2f2ee', eye: '#6dff9a', h: 1.96 },
];

function makeEnemyTextures(kind) {
  const st = ENEMY_STYLE[kind] || ENEMY_STYLE[1], W = 64, H = 96;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const ex = e.getContext('2d');
  const r = (cx, a, b, w, h, col) => { cx.fillStyle = col; cx.fillRect(a, b, w, h); };

  if (kind === 0) {
    r(x, 23, 22, 18, 30, st.cloth); r(x, 19, 24, 5, 24, st.cloth); r(x, 40, 24, 5, 24, st.cloth);
    r(x, 24, 50, 6, 30, '#121622'); r(x, 34, 50, 6, 30, '#121622');
    r(x, 25, 8, 14, 14, st.skin); r(x, 22, 6, 20, 6, '#2d3858'); r(x, 27, 29, 10, 4, '#6b7aa3');
    r(ex, 29, 30, 6, 2, '#ffd24a');
  } else if (kind === 6) {
    r(x, 21, 22, 22, 46, st.cloth); r(x, 17, 24, 6, 30, st.cloth); r(x, 41, 24, 6, 30, st.cloth);
    r(x, 25, 66, 6, 18, '#2a2f3c'); r(x, 33, 66, 6, 18, '#2a2f3c');
    r(x, 25, 8, 14, 15, st.skin); r(x, 23, 5, 18, 6, '#b0b0b8');
    r(x, 46, 38, 4, 16, '#5effa8'); r(ex, 46, 38, 4, 16, '#5effa8');
  } else {
    r(x, 21, 26, 22, 28, st.cloth); r(x, 24, 52, 7, 30, st.skin); r(x, 34, 52, 7, 30, st.skin);
    r(x, 21, 80, 10, 4, '#1b1d24'); r(x, 33, 80, 10, 4, '#1b1d24');
    r(x, 11, 28, 7, 38, st.skin); r(x, 46, 28, 7, 38, st.skin);
    r(x, 8, 64, 3, 9, '#ccd4dc'); r(x, 12, 66, 2, 8, '#ccd4dc'); r(x, 53, 64, 3, 9, '#ccd4dc'); r(x, 50, 66, 2, 8, '#ccd4dc');
    r(x, 23, 8, 18, 17, st.skin); r(x, 21, 12, 3, 10, '#18181f'); r(x, 40, 12, 3, 10, '#18181f');
    for (let i = 0; i < Math.min(kind, 5); i++) r(x, 24 + i * 4, 3 - (i % 2) * 2, 3, 9 + (i % 2) * 3, '#ddd7c8');
    if (kind === 1) for (let i = 0; i < 4; i++) r(x, 21, 30 + i * 6, 22, 2, '#ece7dd');
    if (kind === 4) { r(x, 27, 34, 10, 10, '#ff4fd8'); r(ex, 27, 34, 10, 10, '#ff4fd8'); }
    if (kind === 5) { r(x, 19, 6, 4, 8, st.skin); r(x, 41, 6, 4, 8, st.skin); }
  }
  const eyeY = kind === 0 ? 13 : 14;
  r(x, 27, eyeY, 4, 3, st.eye); r(x, 34, eyeY, 4, 3, st.eye);
  r(ex, 27, eyeY, 4, 3, st.eye); r(ex, 34, eyeY, 4, 3, st.eye);

  const dk = x.getImageData(0, 0, W, H);
  for (let i = 0; i < dk.data.length; i += 4) {
    if (!dk.data[i + 3]) continue;
    const g = ((i / 4) % W) / W;
    const v = 0.84 + 0.16 * g;
    dk.data[i] *= v; dk.data[i + 1] *= v; dk.data[i + 2] *= v;
  }
  x.putImageData(dk, 0, 0);
  outlineCanvas(c);

  const normalMap = roundedNormalFromSprite(c, 1.8);
  const map = canvasTex(c, true, true);
  map.generateMipmaps = false; map.minFilter = THREE.NearestFilter;
  const emissive = canvasTex(e, true, true);
  emissive.generateMipmaps = false; emissive.minFilter = THREE.NearestFilter;
  return { map, normalMap, emissive, h: st.h };
}

function makeAlertTexture(symbol, color) {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const x = c.getContext('2d');
  x.font = '900 38px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,0.85)'; x.strokeText(symbol, 24, 26);
  x.fillStyle = color; x.fillText(symbol, 24, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}

function makeBlobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.68)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}

// ======================================================
// KELAS UTAMA RENDERER HD-2D
// ======================================================
export class HD2D {
  constructor(canvas, hero, getStatic, quality = 'mid') {
    this.canvas = canvas;
    this.hero = hero;
    this.getStatic = getStatic;
    this.quality = normalizeQuality(quality);
    this.ok = false;
    this.levelBuilt = -1;
    this.builtQuality = null;

    this.frameTex = new Map();
    this.enemyTexCache = new Map();
    this.enemyMeshes = new Map();
    this.pickupMeshes = new Map();
    this.clueMeshes = new Map();
    this.doorMeshes = [];
    this.termMeshes = [];
    this.dustSprites = [];
    this.t = 0;

    // Scratch math objects (zero allocations per frame)
    this._aim = new THREE.Vector3(1, 0, 0);
    this._hand = new THREE.Vector3();
    this._camGoal = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this._rayNdc = new THREE.Vector2();
    this._aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.55);
    this._hit = new THREE.Vector3();
  }

  init() {
    try {
      const gl = this.canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance', alpha: false });
      if (!gl) return false;
      const preset = QUALITY_PRESETS[this.quality];

      const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context: gl, powerPreference: 'high-performance' });
      r.shadowMap.enabled = true;
      r.shadowMap.type = preset.shadowSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      r.shadowMap.autoUpdate = false;
      r.toneMapping = THREE.NoToneMapping; // ACES Filmic dilakukan di CinematicPipeline
      r.setClearColor(0x04060b, 1);

      const s = this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(27, 16 / 9, 0.5, 65);

      // Ambient & Hemisphere sejuk khas lab bawah tanah (kontras dengan lampu sconce hangat & senter)
      this.ambient = new THREE.AmbientLight(0x2d4066, 0.85);
      this.hemi = new THREE.HemisphereLight(0x4c689c, 0x0b0f18, 0.95);
      s.add(this.ambient, this.hemi);

      // Virtual light pool (fixed hardware slots -> optimal & tanpa shader recompile!)
      this.lights = new LightManager(s, 12, 20);
      this.lights.setBudget(preset.pointSlots, preset.fogSlots, preset.spriteRim ? 1.45 : 0);

      // Senter utama Kroyte (SpotLight berbayangan nyata + volumetrik)
      const sp = this.spot = new THREE.SpotLight(0xffe9be, 115, 15.5, 0.52, 0.62, 1.85);
      sp.castShadow = true;
      sp.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
      sp.shadow.camera.near = 0.35;
      sp.shadow.camera.far = 16;
      sp.shadow.bias = -0.0005;
      sp.shadow.normalBias = 0.025;
      s.add(sp, sp.target);

      // Cahaya darurat hangat di dekat badan Kroyte (agar siluet selalu terbaca walau senter mati)
      this.fill = new THREE.PointLight(0xffd496, 3.8, 4.4, 2);
      s.add(this.fill);

      this.world = new THREE.Group();
      s.add(this.world);

      // Pipeline sinematik (planar reflection, volumetric fog, bokeh DoF, physical bloom, ACES)
      this.pipeline = new CinematicPipeline(r, s, this.camera, this.lights, this.quality);

      // Fallback kerucut cahaya aditif ringan (dipakai khusus preset Low saat volumetric raymarch nonaktif)
      const cone = new THREE.ConeGeometry(1, 1, 28, 1, true);
      cone.translate(0, -0.5, 0); cone.rotateX(-Math.PI / 2);
      this.lowBeamMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uI: { value: 0.22 }, uT: { value: 0 } },
        vertexShader: 'varying float vA; varying vec3 vN; varying vec3 vV; void main(){ vA=position.z; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
        fragmentShader: 'uniform float uI,uT; varying float vA; varying vec3 vN; varying vec3 vV; void main(){ float e=pow(abs(dot(normalize(vN),normalize(vV))),1.35); float f=pow(1.0-clamp(vA,0.0,1.0),1.45); float fl=0.93+0.07*sin(uT*29.0); gl_FragColor=vec4(vec3(1.0,0.92,0.74)*e*f*uI*fl, e*f*uI*fl); }',
      });
      this.lowBeam = new THREE.Mesh(cone, this.lowBeamMat);
      this.lowBeam.layers.set(LAYER.GLOW);
      this.lowBeam.renderOrder = 5;
      this.lowBeam.frustumCulled = false;
      s.add(this.lowBeam);

      // Partikel debu atmosferik (bersinar saat lewat sorotan senter & lampu ruangan)
      this._buildDustParticles(preset.particles);

      // Sprite Kroyte (MeshStandardMaterial dengan normal map membulat + rim lighting + bayangan nyata!)
      this.unit = new THREE.PlaneGeometry(1, 1);
      this.unit.translate(0.5, 0.5, 0);
      this.heroGroup = new THREE.Group();
      s.add(this.heroGroup);

      const heroMat = new THREE.MeshStandardMaterial({
        transparent: false, alphaTest: 0.45, roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide,
      });
      heroMat.normalScale.set(1.25, 1.25);
      injectSpriteRimLighting(heroMat, this.lights.spriteUniforms);
      this.heroBody = new THREE.Mesh(this.unit, heroMat);
      this.heroBody.castShadow = preset.castSpriteShadow;
      this.heroBody.receiveShadow = true;
      this.heroDepthMat = new THREE.MeshDepthMaterial({ alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking });
      this.heroBody.customDepthMaterial = this.heroDepthMat;

      // Kilau lensa senter halus (opacity dikendalikan agar tidak menembus lantai seperti sebelumnya)
      this.heroGlow = new THREE.Mesh(this.unit, new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      this.heroGlow.layers.set(LAYER.GLOW);
      this.heroGlow.renderOrder = 6;
      this.heroGroup.add(this.heroBody, this.heroGlow);

      this.blobTex = makeBlobTexture();
      this.bangTex = makeAlertTexture('!', '#ff454f');
      this.warnTex = makeAlertTexture('?', '#ffd652');
      this.shadowBlob = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 0.88),
        new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false })
      );
      this.shadowBlob.rotation.x = -Math.PI / 2;
      s.add(this.shadowBlob);

      this.ok = true;
      return true;
    } catch (e) {
      console.warn('HD-2D tidak bisa dimulai:', e);
      this.ok = false;
      return false;
    }
  }

  _buildDustParticles(count) {
    if (this.dust) {
      this.scene.remove(this.dust);
      this.dust.geometry.dispose();
      this.dust.material.dispose();
    }
    const pos = new Float32Array(count * 3), R = rng(29);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (R() - 0.5) * 18;
      pos[i * 3 + 1] = 0.15 + R() * 2.5;
      pos[i * 3 + 2] = (R() - 0.5) * 14;
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dustMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uPos: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(1, 0, 0) },
        uCos: { value: Math.cos(0.55) }, uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uOn: { value: 1 },
      },
      vertexShader: /* glsl */ `
        uniform vec3 uPos, uDir, uC; uniform float uCos, uT; varying float vA;
        void main() {
          vec3 p = position;
          p.x = mod(p.x + uT * 0.14 + 9.0, 18.0) - 9.0 + uC.x;
          p.z = mod(p.z + uT * 0.06 + 7.0, 14.0) - 7.0 + uC.z;
          p.y += sin(uT * 0.75 + position.x * 1.4) * 0.14;
          vec3 d = p - uPos; float dist = length(d);
          float c = dot(normalize(d), uDir);
          vA = smoothstep(uCos - 0.04, uCos + 0.14, c) * smoothstep(11.5, 0.9, dist) * 0.95 + 0.07;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(44.0 / max(-mv.z, 1.0), 1.2, 4.5);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOn; varying float vA;
        void main() {
          float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
          vec3 col = mix(vec3(0.62, 0.80, 1.0), vec3(1.0, 0.93, 0.76), clamp(vA, 0.0, 1.0));
          gl_FragColor = vec4(col * a * vA * uOn, a * vA * uOn);
        }`,
    });
    this.dust = new THREE.Points(pg, this.dustMat);
    this.dust.layers.set(LAYER.GLOW);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  setQuality(q) {
    const nq = normalizeQuality(q);
    if (nq === this.quality) return;
    this.quality = nq;
    if (!this.ok) return;
    const preset = QUALITY_PRESETS[nq];
    this.renderer.shadowMap.type = preset.shadowSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.spot.shadow.mapSize.x !== preset.shadowSize) {
      this.spot.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
      if (this.spot.shadow.map) { this.spot.shadow.map.dispose(); this.spot.shadow.map = null; }
    }
    this.lights.setBudget(preset.pointSlots, preset.fogSlots, preset.spriteRim ? 1.45 : 0);
    this.heroBody.castShadow = preset.castSpriteShadow;
    this.enemyMeshes.forEach(m => { m.body.castShadow = preset.castSpriteShadow; });
    this._buildDustParticles(preset.particles);
    this.pipeline.setQuality(nq);
    this._w = 0; this._h = 0; // force resize with new DPR/resScale
    if (this.W && this.builtQuality !== nq) {
      this.buildLevel(this.W);
    }
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const preset = QUALITY_PRESETS[this.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dprMax) * preset.resScale;
    const pw = Math.max(64, Math.round(w * dpr));
    const ph = Math.max(64, Math.round(h * dpr));
    if (this._w !== pw || this._h !== ph) {
      this._w = pw; this._h = ph;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(pw, ph, false);
      this.pipeline.setSize(pw, ph);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  // ---------- Bangun Dunia 3D 100% Dinamis dari Tilemap Level ----------
  buildLevel(world) {
    while (this.world.children.length) {
      const o = this.world.children[this.world.children.length - 1];
      this.world.remove(o);
      o.traverse?.(n => {
        n.geometry?.dispose?.();
        const mats = Array.isArray(n.material) ? n.material : (n.material ? [n.material] : []);
        for (const mt of mats) {
          mt.map?.dispose?.(); mt.normalMap?.dispose?.(); mt.emissiveMap?.dispose?.(); mt.dispose?.();
        }
      });
    }
    this.pickupMeshes.clear();
    this.doorMeshes = [];
    this.termMeshes = [];
    this.clueMeshes.forEach(m => { this.scene.remove(m); m.geometry?.dispose?.(); m.material?.dispose?.(); });
    this.clueMeshes.clear();
    this.enemyMeshes.forEach(m => this.scene.remove(m.group));
    this.enemyMeshes.clear();
    this.lights.clear();
    this.pipeline.clearVolumes();
    this.camTarget = null;
    if (this.hero) this.hero.dust = [];
    for (const s of this.dustSprites) s.visible = false;

    this.W = world;
    this.builtQuality = this.quality;
    const preset = QUALITY_PRESETS[this.quality];
    const pal = world.palette;
    const R = rng(404 + world.level * 131);
    const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= world.w || ty >= world.h ? TILT.WALL : world.tiles[ty * world.w + tx]);

    // 1. Lantai lab basah reflektif (The Last Night wet puddles + contact AO)
    const floorC = makeFloorAtlas(world), fn = normalFromCanvas(floorC, 1.9);
    const floorMat = new THREE.MeshStandardMaterial({
      map: canvasTex(floorC),
      normalMap: canvasTex(fn, false),
      roughness: 0.78,
      metalness: 0.14,
    });
    makeWetFloorMaterial(floorMat, this.pipeline.shared, { wet: 0.88, puddle: 0.57, reflStrength: 0.88 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(world.w, world.h), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(world.w / 2, 0, world.h / 2);
    floor.receiveShadow = true;
    floor.layers.set(LAYER.MIRROR); // terima refleksi planar, tidak ikut tergambar di cermin
    this.world.add(floor);

    // 2. Dinding 3D Arsitektural + Cutaway Dinamis (InstancedMesh)
    const { side, top } = makeWallTextures(world), sn = normalFromCanvas(side, 2.3);
    const sideMat = injectWallCutaway(new THREE.MeshStandardMaterial({
      map: canvasTex(side), normalMap: canvasTex(sn, false), roughness: 0.76, metalness: 0.18,
    }), this.pipeline.shared);
    const topMat = injectWallCutaway(new THREE.MeshStandardMaterial({
      map: canvasTex(top), roughness: 0.9, metalness: 0.12, color: 0x8d9cb5,
    }), this.pipeline.shared);

    const walls = [];
    const wallBaseboards = [];
    const sconces = [];
    const pipes = [];
    const props = [];
    const occupiedProp = new Set();
    for (const tm of world.terminals) occupiedProp.add(`${tm.tx},${tm.ty}`);
    for (const p of world.pickups) occupiedProp.add(`${p.tx},${p.ty}`);
    for (const d of world.doors) occupiedProp.add(`${d.tx},${d.ty}`);

    for (let ty = 0; ty < world.h; ty++) {
      for (let tx = 0; tx < world.w; tx++) {
        const t = tileAt(tx, ty);
        if (t === TILT.WALL) {
          walls.push([tx, ty]);
          // Muka selatan dinding menghadap koridor -> pasang baseboard, pipa, & lampu sconce otomatis!
          const south = tileAt(tx, ty + 1);
          if (south === TILT.FLOOR || south === TILT.GRATE) {
            wallBaseboards.push([tx + 0.5, ty + 1.03]);
            // Pasang pipa horizontal sepanjang koridor
            if ((tx + ty) % 2 === 0 && R() < preset.propsDensity) {
              pipes.push([tx + 0.5, ty + 1.04]);
            }
            // Pasang lampu dinding (cage sconce hangat ala Octopath!) tiap ~5 ubin
            if ((tx + ty * 3) % 5 === 1 && tileAt(tx - 1, ty) === TILT.WALL && tileAt(tx + 1, ty) === TILT.WALL) {
              sconces.push([tx + 0.5, ty + 1.06]);
            }
          }
          // Sudut ruangan/lorong: taruh prop kecil di sisi dinding atas (tidak menghalangi jalan)
          if (south === TILT.FLOOR && !occupiedProp.has(`${tx},${ty + 1}`)) {
            const leftW = tileAt(tx - 1, ty + 1) === TILT.WALL;
            const rightW = tileAt(tx + 1, ty + 1) === TILT.WALL;
            if ((leftW || rightW) && R() < 0.28 * preset.propsDensity) {
              props.push({ x: tx + (leftW ? 0.24 : 0.76), z: ty + 1.24, kind: R() < 0.55 ? 0 : 1 });
              occupiedProp.add(`${tx},${ty + 1}`);
            }
          }
        } else if (t === TILT.GRATE) {
          // Ventilasi bawah lantai memancarkan cahaya redup + uap volumetrik
          this.pipeline.addVolume(tx + 0.5, 0.55, ty + 0.5, 1.3, 1.1, 1.3, 0.14, 0.28);
          this.lights.add({
            position: [tx + 0.5, 0.25, ty + 0.5], color: 0x3888a8, intensity: 1.4, range: 3.4, fog: 0.9, surface: true,
          });
        } else if (t === TILT.ELEVATOR) {
          const accent = new THREE.Color(`rgb(${pal.accent.join(',')})`);
          // Frame tiang lift industrial
          const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b3340, metalness: 0.65, roughness: 0.42 });
          const postG = new THREE.BoxGeometry(0.14, WALL_H * 1.15, 0.14);
          for (const [ox, oz] of [[-0.44, -0.44], [0.44, -0.44]]) {
            const post = new THREE.Mesh(postG, frameMat);
            post.position.set(tx + 0.5 + ox, WALL_H * 0.57, ty + 0.5 + oz);
            post.castShadow = true;
            this.world.add(post);
          }
          const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.12), new THREE.MeshBasicMaterial({ color: accent }));
          beacon.position.set(tx + 0.5, WALL_H * 1.12, ty + 0.08);
          this.world.add(beacon);
          this.lights.add({
            position: [tx + 0.5, 1.45, ty + 0.5], color: accent, intensity: 7.5, range: 6.2, fog: 1.2, priority: 2,
            flicker: tNow => 0.85 + 0.15 * Math.sin(tNow * 3.8),
          });
        } else if (t === TILT.CREST) {
          // Meja isolasi Crest + boneka teddy bear di SL-7 Core Chamber
          const tbl = new THREE.Mesh(
            new THREE.BoxGeometry(0.92, 0.52, 0.72),
            new THREE.MeshStandardMaterial({ color: 0xd0d9e6, emissive: 0x1e5c44, emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.3 })
          );
          tbl.position.set(tx + 0.5, 0.26, ty + 0.5);
          tbl.castShadow = true; tbl.receiveShadow = true;
          this.world.add(tbl);
          const bear = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 8, 8),
            new THREE.MeshStandardMaterial({ color: 0xd8d3cc, roughness: 0.95 })
          );
          bear.position.set(tx + 0.12, 0.14, ty + 0.88);
          this.world.add(bear);
          this.lights.add({
            position: [tx + 0.5, 1.5, ty + 0.5], color: 0x6dffb8, intensity: 9.0, range: 7.5, fog: 1.4, priority: 4,
          });
        }
      }
    }

    const m4 = new THREE.Matrix4();
    const wg = new THREE.BoxGeometry(1, WALL_H, 1);
    const wm = new THREE.InstancedMesh(wg, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], walls.length);
    walls.forEach(([tx, ty], i) => { m4.makeTranslation(tx + 0.5, WALL_H / 2, ty + 0.5); wm.setMatrixAt(i, m4); });
    wm.castShadow = true; wm.receiveShadow = true;
    this.world.add(wm);

    // Baseboard trim bawah dinding
    if (wallBaseboards.length) {
      const bbG = new THREE.BoxGeometry(1.0, 0.14, 0.08);
      const bbM = new THREE.MeshStandardMaterial({ color: 0x1d2430, roughness: 0.55, metalness: 0.55 });
      const bbI = new THREE.InstancedMesh(bbG, bbM, wallBaseboards.length);
      wallBaseboards.forEach(([px, pz], i) => { m4.makeTranslation(px, 0.07, pz); bbI.setMatrixAt(i, m4); });
      bbI.receiveShadow = true;
      this.world.add(bbI);
    }

    // Pipa industrial horizontal di dinding
    if (pipes.length) {
      const pG = new THREE.CylinderGeometry(0.036, 0.036, 0.98, 7);
      pG.rotateZ(Math.PI / 2);
      const pM = new THREE.MeshStandardMaterial({ color: 0x6c7a8e, roughness: 0.35, metalness: 0.78 });
      const pI = new THREE.InstancedMesh(pG, pM, pipes.length);
      pipes.forEach(([px, pz], i) => { m4.makeTranslation(px, WALL_H * 0.72, pz); pI.setMatrixAt(i, m4); });
      this.world.add(pI);
    }

    // Lampu sconce hangat ala Octopath (kontras amber hangat melawan gelap biru lab!)
    if (sconces.length) {
      const cageG = new THREE.BoxGeometry(0.22, 0.28, 0.14);
      const cageM = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.5, metalness: 0.7 });
      const bulbG = new THREE.BoxGeometry(0.14, 0.18, 0.10);
      const warmCol = new THREE.Color(0xffb454);
      const bulbM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.55, 0.65), toneMapped: false });
      const cageI = new THREE.InstancedMesh(cageG, cageM, sconces.length);
      const bulbI = new THREE.InstancedMesh(bulbG, bulbM, sconces.length);
      sconces.forEach(([sx, sz], i) => {
        m4.makeTranslation(sx, WALL_H * 0.74, sz); cageI.setMatrixAt(i, m4);
        m4.makeTranslation(sx, WALL_H * 0.72, sz + 0.03); bulbI.setMatrixAt(i, m4);
        const phase = i * 2.17;
        const broken = i % 4 === 3;
        this.lights.add({
          position: [sx, WALL_H * 0.72, sz + 0.25],
          color: warmCol,
          intensity: broken ? 4.2 : 5.4,
          range: 5.8,
          fog: 1.05,
          flicker: broken
            ? tNow => (Math.sin(tNow * 19 + phase) * Math.sin(tNow * 7.3 + phase) > 0.72 ? 0.32 : 1.0)
            : tNow => 0.94 + 0.06 * Math.sin(tNow * 2.4 + phase),
        });
      });
      this.world.add(cageI, bulbI);
    }

    // Prop sudut ruangan kecil (peti / tabung lab)
    if (props.length) {
      const crateG = new THREE.BoxGeometry(0.32, 0.32, 0.32);
      const crateM = new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.72, metalness: 0.35 });
      const canG = new THREE.CylinderGeometry(0.11, 0.12, 0.42, 8);
      const canM = new THREE.MeshStandardMaterial({ color: 0x5c687a, roughness: 0.42, metalness: 0.65 });
      const crates = props.filter(p => p.kind === 0);
      const cans = props.filter(p => p.kind === 1);
      if (crates.length) {
        const ci = new THREE.InstancedMesh(crateG, crateM, crates.length);
        crates.forEach((p, i) => { m4.makeTranslation(p.x, 0.16, p.z); ci.setMatrixAt(i, m4); });
        ci.castShadow = true; ci.receiveShadow = true; this.world.add(ci);
      }
      if (cans.length) {
        const bi = new THREE.InstancedMesh(canG, canM, cans.length);
        cans.forEach((p, i) => { m4.makeTranslation(p.x, 0.21, p.z); bi.setMatrixAt(i, m4); });
        bi.castShadow = true; bi.receiveShadow = true; this.world.add(bi);
      }
    }

    // 3. Pintu Blast Hidrolik
    for (const d of world.doors) {
      const grp = new THREE.Group();
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, WALL_H * 0.9, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.45, metalness: 0.72 })
      );
      panel.castShadow = true; panel.receiveShadow = true;
      const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.4), toneMapped: false });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.11, 0.46), stripMat);
      strip.position.y = 0.22;
      grp.add(panel, strip);
      grp.position.set(d.tx + 0.5, WALL_H * 0.45, d.ty + 0.5);
      grp.userData.room = d.room;
      grp.userData.baseY = WALL_H * 0.45;
      grp.userData.stripMat = stripMat;
      grp.userData.light = this.lights.add({
        position: [d.tx + 0.5, 0.95, d.ty + 0.75], color: 0xff4655, intensity: 4.5, range: 4.5, fog: 1.0,
      });
      this.world.add(grp);
      this.doorMeshes.push(grp);
    }

    // 4. Terminal Puzzle Kiosk dengan Layar Hologram Scanline (The Last Night style)
    for (const tm of world.terminals) {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 1.18, 0.68),
        new THREE.MeshStandardMaterial({ color: 0x171d27, roughness: 0.48, metalness: 0.68 })
      );
      base.position.set(tm.tx + 0.5, 0.59, tm.ty + 0.5);
      base.castShadow = true; base.receiveShadow = true;
      this.world.add(base);

      const desk = new THREE.Mesh(
        new THREE.BoxGeometry(0.78, 0.08, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x263040, roughness: 0.5, metalness: 0.6 })
      );
      desk.position.set(tm.tx + 0.5, 0.56, tm.ty + 0.84);
      this.world.add(desk);

      const scrMat = makeHoloScreenMaterial(this.pipeline.shared, 0x38ecff);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.44), scrMat);
      scr.position.set(tm.tx + 0.5, 0.94, tm.ty + 0.86);
      scr.rotation.x = -0.32;
      this.world.add(scr);

      const vLight = this.lights.add({
        position: [tm.tx + 0.5, 1.15, tm.ty + 1.05], color: 0x3ce8ff, intensity: 7.2, range: 6.2, fog: 1.35, priority: 3,
      });
      this.termMeshes.push({ room: tm.room, scrMat, light: vLight });
    }

    // 5. Jejak Kapas Putih (Breadcrumbs)
    if (Array.isArray(world.breadcrumbs) && world.breadcrumbs.length) {
      const bg = new THREE.SphereGeometry(0.075, 6, 6);
      const bm = new THREE.MeshStandardMaterial({ color: 0xf4f6fc, emissive: 0xd0d8e8, emissiveIntensity: 0.35, roughness: 1 });
      const bi = new THREE.InstancedMesh(bg, bm, world.breadcrumbs.length);
      world.breadcrumbs.forEach(([bx, by], i) => { m4.makeTranslation(bx / TILE, 0.06, by / TILE); bi.setMatrixAt(i, m4); });
      this.world.add(bi);
    }

    // 6. Pickups (termasuk Map, Medkit, Battery, MeleePipe, Handgun, Ammo, AudioLogSl3)
    const KC = {
      Battery: 0x6eff7a, MeleePipe: 0xc2cde0, Handgun: 0xffa64d,
      Ammo: 0xffda52, AudioLogSl3: 0x4ae4ff, Medkit: 0xff5a6a, Map: 0x5cd6ff,
    };
    for (const p of world.pickups) {
      const col = new THREE.Color(KC[p.kind] || 0xffffff);
      const geom = p.kind === 'MeleePipe'
        ? new THREE.CylinderGeometry(0.055, 0.055, 0.88, 10)
        : p.kind === 'Map'
          ? new THREE.BoxGeometry(0.46, 0.06, 0.34)
          : p.kind === 'Medkit'
            ? new THREE.BoxGeometry(0.38, 0.24, 0.32)
            : new THREE.OctahedronGeometry(0.24);
      const m = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({
        color: col, emissive: col, emissiveIntensity: 1.9, roughness: 0.35, metalness: 0.2,
      }));
      m.position.set(p.tx + 0.5, 0.52, p.ty + 0.5);
      if (p.kind === 'MeleePipe') m.rotation.z = Math.PI / 2;
      this.world.add(m);
      this.pickupMeshes.set(p.id, m);
      m.userData.light = this.lights.add({
        position: [p.tx + 0.5, 0.82, p.ty + 0.5], color: col, intensity: 3.4, range: 3.8, fog: 1.0,
      });
    }

    this.levelBuilt = world.level;
  }

  // ---------- Cache Tekstur + Normal Map Membulat untuk Frame Sprite Kroyte ----------
  frameBundle(name, i) {
    const key = `${name}:${i}`;
    let b = this.frameTex.get(key);
    if (b) return b;
    const fr = this.hero.A[name].frames[i], [rx, ry, rw, rh] = fr.rect;

    const cBody = document.createElement('canvas'); cBody.width = rw; cBody.height = rh;
    cBody.getContext('2d').drawImage(this.hero.body, rx, ry, rw, rh, 0, 0, rw, rh);
    const bodyTex = new THREE.CanvasTexture(cBody);
    bodyTex.colorSpace = THREE.SRGBColorSpace;
    bodyTex.minFilter = THREE.LinearFilter;
    bodyTex.magFilter = THREE.LinearFilter;
    bodyTex.generateMipmaps = false;

    const normalTex = roundedNormalFromSprite(cBody, 1.55);

    const cGlow = document.createElement('canvas'); cGlow.width = rw; cGlow.height = rh;
    cGlow.getContext('2d').drawImage(this.hero.glow, rx, ry, rw, rh, 0, 0, rw, rh);
    const glowTex = new THREE.CanvasTexture(cGlow);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    glowTex.minFilter = THREE.LinearFilter;
    glowTex.magFilter = THREE.LinearFilter;
    glowTex.generateMipmaps = false;

    b = { bodyTex, normalTex, glowTex };
    this.frameTex.set(key, b);
    return b;
  }

  placePlane(mesh, tex, normalTex, w, h, px, py, flip) {
    if (mesh.material.map !== tex) {
      mesh.material.map = tex;
      if (normalTex !== undefined) mesh.material.normalMap = normalTex;
      mesh.material.needsUpdate = true;
    }
    mesh.scale.set(flip ? -w : w, h, 1);
    mesh.position.set(flip ? px : -px, -(h - py), 0);
  }

  ensureEnemy(e) {
    let m = this.enemyMeshes.get(e.id);
    if (m) return m;
    let tx = this.enemyTexCache.get(e.kind);
    if (!tx) { tx = makeEnemyTextures(e.kind); this.enemyTexCache.set(e.kind, tx); }

    const preset = QUALITY_PRESETS[this.quality];
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      map: tx.map, normalMap: tx.normalMap, emissiveMap: tx.emissive,
      emissive: 0xffffff, emissiveIntensity: 2.2, alphaTest: 0.48, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide,
    });
    mat.normalScale.set(1.3, 1.3);
    injectSpriteRimLighting(mat, this.lights.spriteUniforms);

    const body = new THREE.Mesh(this.unit, mat);
    const w = tx.h * (64 / 96);
    body.scale.set(w, tx.h, 1);
    body.position.set(-w / 2, 0, 0);
    body.castShadow = preset.castSpriteShadow;
    body.receiveShadow = true;
    body.customDepthMaterial = new THREE.MeshDepthMaterial({ map: tx.map, alphaTest: 0.48, depthPacking: THREE.RGBADepthPacking });
    group.add(body);

    const alertMesh = new THREE.Mesh(this.unit, new THREE.MeshBasicMaterial({ map: this.bangTex, transparent: true, depthWrite: false }));
    alertMesh.layers.set(LAYER.GLOW);
    alertMesh.scale.set(0.62, 0.62, 1);
    alertMesh.position.set(-0.31, tx.h + 0.14, 0.05);
    alertMesh.visible = false;
    group.add(alertMesh);

    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.92), new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02;
    group.add(blob);

    this.scene.add(group);
    m = { group, body, alertMesh, blob, h: tx.h, w };
    this.enemyMeshes.set(e.id, m);
    return m;
  }

  // ---------- Render Per-Frame ----------
  render(dt, v) {
    if (!this.ok || !this.hero || !this.hero.ready) return;
    this.t += dt;
    this.resize();
    if (this.levelBuilt !== v.level) this.buildLevel(JSON.parse(this.getStatic()));

    const preset = QUALITY_PRESETS[this.quality];
    const p = v.player, px = p.x / TILE, pz = p.y / TILE;
    const W = this.W, dbg = Boolean(v.debug_light);

    this.pipeline.params.debugLight = dbg;
    this.pipeline.shared.uPlayerPos.value.set(px, 0.5, pz);
    this.ambient.intensity = dbg ? 4.8 : 0.85;
    this.hemi.intensity = dbg ? 3.2 : 0.95;

    // 1. Pintu (animasi turun/buka halus saat puzzle selesai), Terminal, Pickups, Drop Clues
    for (const d of this.doorMeshes) {
      const unlocked = Boolean(v.puzzles_done[d.userData.room - 1]);
      d.visible = !unlocked;
      if (d.userData.light) d.userData.light.enabled = !unlocked;
    }
    for (const tm of this.termMeshes) {
      const ok = Boolean(v.puzzles_done[tm.room - 1]);
      tm.scrMat.uniforms.uColor.value.setHex(ok ? 0x5dff98 : 0x38ecff);
      tm.light.color.setHex(ok ? 0x5dff98 : 0x38ecff);
    }
    for (const [id, m] of this.pickupMeshes) {
      const on = !v.collected.includes(id);
      m.visible = on;
      if (m.userData.light) m.userData.light.enabled = on;
      if (on) {
        m.rotation.y = this.t * 1.65;
        m.position.y = 0.52 + Math.sin(this.t * 2.4 + m.position.x) * 0.08;
      }
    }
    const activeClues = new Set();
    for (const cl of (v.dropped_clues || [])) {
      activeClues.add(cl.id);
      let cm = this.clueMeshes.get(cl.id);
      if (!cm) {
        cm = new THREE.Mesh(
          new THREE.BoxGeometry(0.36, 0.05, 0.46),
          new THREE.MeshStandardMaterial({ color: 0xffe994, emissive: 0xffd24a, emissiveIntensity: 2.0, roughness: 0.35 })
        );
        cm.userData.light = this.lights.add({
          position: [cl.x / TILE, 0.85, cl.y / TILE], color: 0xffd866, intensity: 4.2, range: 4.5, fog: 1.1, priority: 2,
        });
        this.scene.add(cm);
        this.clueMeshes.set(cl.id, cm);
      }
      cm.visible = true;
      cm.position.set(cl.x / TILE, 0.46 + Math.sin(this.t * 2.8) * 0.08, cl.y / TILE);
      cm.rotation.y = this.t * 1.8;
      cm.userData.light.enabled = true;
      cm.userData.light.position.set(cm.position.x, 0.85, cm.position.z);
    }
    for (const [id, cm] of this.clueMeshes) {
      if (!activeClues.has(id)) {
        if (cm.userData.light) cm.userData.light.enabled = false;
        this.scene.remove(cm); cm.geometry?.dispose?.(); cm.material?.dispose?.();
        this.clueMeshes.delete(id);
      }
    }

    // 2. Senter & Pencahayaan Dinamis
    this._aim.set(p.aim[0], 0, p.aim[1]);
    if (this._aim.lengthSq() < 1e-6) this._aim.set(1, 0, 0); else this._aim.normalize();
    const on = Boolean(p.torch_on);
    const bat = Math.max(0.22, Math.min(1, p.battery / 100));
    const flicker = p.battery > 0 && p.battery < 15 ? (Math.sin(this.t * 53) > 0.4 ? 0.35 : 0.92) : (0.97 + 0.03 * Math.sin(this.t * 27));

    this._hand.set(px + this._aim.x * 0.32, 0.92, pz + this._aim.z * 0.32);
    this.spot.position.copy(this._hand);
    this.spot.target.position.set(px + this._aim.x * 6.5, 0.12, pz + this._aim.z * 6.5);
    this.spot.intensity = on ? 128 * (0.52 + 0.48 * bat) * flicker : 0;
    this.spot.visible = on;

    this.fill.position.set(px, 1.35, pz + 0.15);
    this.fill.intensity = on ? 4.4 : 2.5;

    // Kerucut cahaya cepat untuk preset Low (Mid/High memakai ray-marched shadowed volumetric fog)
    this.lowBeam.visible = on && !preset.volFog;
    if (this.lowBeam.visible) {
      const len = 8.8, rad = Math.tan(0.48) * len * 0.88;
      this.lowBeam.position.copy(this._hand);
      this.lowBeam.scale.set(rad, rad, len);
      this.lowBeam.lookAt(this._hand.x + this._aim.x, this._hand.y - 0.04, this._hand.z + this._aim.z);
      this.lowBeamMat.uniforms.uI.value = 0.22 * (0.55 + 0.45 * bat);
      this.lowBeamMat.uniforms.uT.value = this.t;
    }

    // Debu atmosferik
    const du = this.dustMat.uniforms;
    du.uPos.value.copy(this._hand);
    du.uDir.value.set(this._aim.x, -0.02, this._aim.z).normalize();
    du.uT.value = this.t;
    du.uC.value.set(px, 0, pz);
    du.uOn.value = on ? 1.0 : 0.35;

    // Update virtual light pool (terdekat ke Kroyte)
    this.lights.update(this.t, px, pz, this.spot, on);

    // 3. Sprite Kroyte (Lit + Normal Map + Rim + Cast Shadow)
    this.hero.update(dt, { ...p, x: p.x, y: p.y });
    const c = this.hero.pick(), fr = this.hero.A[c.name].frames[c.i];
    const u = HERO_H / REF_H, w = fr.rect[2] * u, h = fr.rect[3] * u;
    const bundle = this.frameBundle(c.name, c.i);
    this.placePlane(this.heroBody, bundle.bodyTex, bundle.normalTex, w, h, fr.pivot[0] * u, fr.pivot[1] * u, c.flip);
    if (this.heroDepthMat.map !== bundle.bodyTex) {
      this.heroDepthMat.map = bundle.bodyTex;
      this.heroDepthMat.needsUpdate = true;
    }
    // Hanya tampilkan kilau senter sprite secara lembut saat senter menyala & tidak menumpuk saat menghadap bawah
    const showLensGlow = on && c.name !== 'run_down' && !(c.name === 'turn_down_to_up' && c.i === 0);
    this.heroGlow.visible = showLensGlow;
    if (showLensGlow) {
      this.placePlane(this.heroGlow, bundle.glowTex, undefined, w, h, fr.pivot[0] * u, fr.pivot[1] * u, c.flip);
    }

    const breath = !p.moving ? 1 + 0.012 * Math.sin(this.t * 2.4) : 1;
    const pitch = Math.atan2(CAM_OFFSET.y, CAM_OFFSET.z);
    this.heroGroup.position.set(px, 0.02, pz);
    this.heroGroup.scale.set(1, breath, 1);
    this.heroGroup.rotation.x = -pitch * 0.22;
    this.shadowBlob.position.set(px, 0.015, pz + 0.04);

    // Debu langkah Kroyte
    while (this.dustSprites.length < this.hero.dust.length) {
      const s = new THREE.Mesh(this.unit, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      s.layers.set(LAYER.GLOW); s.renderOrder = 4; this.scene.add(s); this.dustSprites.push(s);
    }
    this.dustSprites.forEach((s, i) => {
      const d = this.hero.dust[i];
      if (!d) { s.visible = false; return; }
      const pr = d.age / d.life, f = Math.min(2, Math.floor(pr * 3)), fr2 = this.hero.A.dust.frames[f];
      const uu = u * (d.big ? 0.58 : 0.44);
      s.visible = true;
      s.material.map = this.frameBundle('dust', f).bodyTex;
      s.material.opacity = (1 - pr) * 0.72;
      s.material.needsUpdate = true;
      s.scale.set(fr2.rect[2] * uu, fr2.rect[3] * uu, 1);
      s.position.set(d.x / TILE - fr2.pivot[0] * uu, 0.05 + pr * 0.14, d.y / TILE + 0.05);
      s.rotation.x = -pitch * 0.22;
    });

    // 4. Musuh (Lit + Normal Map + Rim + Alert ?/!)
    for (const e of v.enemies) {
      const m = this.ensureEnemy(e);
      m.group.visible = !e.defeated;
      if (e.defeated) continue;
      const ex = e.x / TILE, ez = e.y / TILE;
      m.group.position.set(ex, 0.02 + Math.abs(Math.sin(this.t * 6 + ex)) * 0.04, ez);
      m.group.rotation.x = -pitch * 0.22;
      const flip = e.dir[0] < 0;
      m.body.scale.x = flip ? -m.w : m.w;
      m.body.position.x = flip ? m.w / 2 : -m.w / 2;
      if (e.alert === 'Chase') {
        m.alertMesh.visible = true;
        if (m.alertMesh.material.map !== this.bangTex) { m.alertMesh.material.map = this.bangTex; m.alertMesh.material.needsUpdate = true; }
      } else if (e.alert === 'Warning' || e.alert === 'Search') {
        m.alertMesh.visible = true;
        if (m.alertMesh.material.map !== this.warnTex) { m.alertMesh.material.map = this.warnTex; m.alertMesh.material.needsUpdate = true; }
      } else {
        m.alertMesh.visible = false;
      }
    }

    // 5. Kamera Diorama Octopath (halus + sedikit lead ke arah bidik senter + lock fokus DoF pada Kroyte!)
    const leadX = this._aim.x * 0.45, leadZ = this._aim.z * 0.35;
    const tx = Math.min(Math.max(px + leadX, 5.2), W.w - 5.2);
    const tz = Math.min(Math.max(pz + leadZ, 3.6), W.h - 2.4);
    if (!this.camTarget) {
      this.camTarget = new THREE.Vector3(tx, 0, tz);
    } else if (dt > 0) {
      this._camGoal.set(tx, 0, tz);
      this.camTarget.lerp(this._camGoal, 1 - Math.pow(0.0012, dt));
    }
    this.camera.position.copy(this.camTarget).add(CAM_OFFSET);
    this.camera.lookAt(this.camTarget.x, 0.52, this.camTarget.z - 0.15);

    // Fokus DoF mengunci jarak kamera -> Kroyte sehingga hero selalu tajam kristal!
    const heroDist = this.camera.position.distanceTo(this.pipeline.shared.uPlayerPos.value);
    this.pipeline.params.focus = heroDist;

    // 6. Jalankan Cinematic Pipeline
    this.pipeline.render(this.t, this.spot, on);
  }

  aimFromMouse(clientX, clientY, playerX, playerY) {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    this._rayNdc.set(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
    this._ray.setFromCamera(this._rayNdc, this.camera);
    if (!this._ray.ray.intersectPlane(this._aimPlane, this._hit)) return null;
    return [this._hit.x * TILE - playerX, this._hit.z * TILE - playerY];
  }
}

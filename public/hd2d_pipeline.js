// Cinematic WebGL2 HD-2D Render Pipeline (Three.js r160)
// Inspired by "The Last Night" (volumetric shadowed light shafts, planar wet reflections,
// silhouette rim-lit pixel sprites, Karis mip-chain bloom, ACES grading) and
// "Octopath Traveler" (miniature diorama tilt-shift / depth-of-field bokeh, warm/cool lighting).
// Supports dynamic runtime switching across Low / Mid / High quality presets.

import * as THREE from 'three';

export const LAYER = {
  WORLD: 0,
  MIRROR: 1, // wet floor: receives planar reflection, excluded from reflection render pass
  GLOW: 2,   // additive glow / beams / particles
};

export const NR = 12; // max rim lights passed to sprite rim shader

export const QUALITY_PRESETS = {
  low: {
    label: 'Low',
    dprMax: 1.0,
    resScale: 0.78,
    shadowSize: 512,
    shadowSoft: false,
    pointSlots: 4,
    fogSlots: 8,
    planarRefl: false,
    volFog: false,
    fogSteps: 0,
    dofMode: 'tilt',   // zero-extra-pass lightweight tilt-shift
    dofSamples: 0,
    bloomMips: 3,
    bloomStrength: 0.14,
    ca: 0.0,
    grain: 0.018,
    particles: 80,
    castSpriteShadow: false,
    spriteRim: false,
    propsDensity: 0.55,
  },
  mid: {
    label: 'Mid',
    dprMax: 1.25,
    resScale: 1.0,
    shadowSize: 1024,
    shadowSoft: true,
    pointSlots: 8,
    fogSlots: 14,
    planarRefl: false,
    volFog: true,
    fogSteps: 16,
    dofMode: 'bokeh',
    dofSamples: 18,
    bloomMips: 5,
    bloomStrength: 0.18,
    ca: 0.0045,
    grain: 0.024,
    particles: 170,
    castSpriteShadow: true,
    spriteRim: true,
    propsDensity: 0.85,
  },
  high: {
    label: 'High',
    dprMax: 1.5,
    resScale: 1.0,
    shadowSize: 2048,
    shadowSoft: true,
    pointSlots: 12,
    fogSlots: 20,
    planarRefl: true,
    volFog: true,
    fogSteps: 28,
    dofMode: 'bokeh',
    dofSamples: 38,
    bloomMips: 6,
    bloomStrength: 0.21,
    ca: 0.0075,
    grain: 0.028,
    particles: 280,
    castSpriteShadow: true,
    spriteRim: true,
    propsDensity: 1.0,
  },
};

export function normalizeQuality(q) {
  return q === 'low' || q === 'mid' || q === 'high' ? q : 'mid';
}

// ---------- Tileable 3D value-gradient noise (for drifting lab mist & puddles) ----------
export function makeNoise3D(size = 48, seed = 11) {
  const N = size;
  const data = new Uint8Array(N * N * N);
  const perm = new Uint8Array(512);
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h, x, y, z) => {
    const g = h & 15;
    const u = g < 8 ? x : y;
    const v = g < 4 ? y : g === 12 || g === 14 ? x : z;
    return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
  };
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const noise = (x, y, z, period) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = fade(xf), v = fade(yf), w = fade(zf);
    const P = a => ((a % period) + period) % period;
    const h = (a, b, c) => perm[perm[perm[P(a)] + P(b)] + P(c)];
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(
        l(grad(h(xi, yi, zi), xf, yf, zf), grad(h(xi + 1, yi, zi), xf - 1, yf, zf), u),
        l(grad(h(xi, yi + 1, zi), xf, yf - 1, zf), grad(h(xi + 1, yi + 1, zi), xf - 1, yf - 1, zf), u),
        v
      ),
      l(
        l(grad(h(xi, yi, zi + 1), xf, yf, zf - 1), grad(h(xi + 1, yi, zi + 1), xf - 1, yf, zf - 1), u),
        l(grad(h(xi, yi + 1, zi + 1), xf, yf - 1, zf - 1), grad(h(xi + 1, yi + 1, zi + 1), xf - 1, yf - 1, zf - 1), u),
        v
      ),
      w
    );
  };
  let idx = 0;
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let v = 0, amp = 0.5, freq = 4;
        for (let o = 0; o < 3; o++) {
          v += amp * noise((x / N) * freq, (y / N) * freq, (z / N) * freq, freq);
          amp *= 0.5;
          freq *= 2;
        }
        data[idx++] = Math.max(0, Math.min(255, Math.round((v * 0.9 + 0.5) * 255)));
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// ---------- Virtual Light Pool (fixed hardware light slots -> zero shader recompiles) ----------
export class LightManager {
  constructor(scene, maxSlots = 12, maxFogSlots = 20) {
    this.scene = scene;
    this.maxSlots = maxSlots;
    this.activeSlots = maxSlots;
    this.fogSlots = maxFogSlots;
    this.virtual = [];
    this.slots = [];
    for (let i = 0; i < maxSlots; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 8, 2);
      l.castShadow = false;
      scene.add(l);
      this.slots.push(l);
    }
    this.fogList = [];
    this._surfBuf = [];
    this._fogBuf = [];
    this.spriteUniforms = {
      uRimPos: { value: Array.from({ length: NR }, () => new THREE.Vector3()) },
      uRimCol: { value: Array.from({ length: NR }, () => new THREE.Vector4()) },
      uSpotRimPos: { value: new THREE.Vector3() },
      uSpotRimDir: { value: new THREE.Vector3(1, 0, 0) },
      uSpotRimCol: { value: new THREE.Vector4(0, 0, 0, 1) },
      uRimStrength: { value: 1.45 },
      uSpriteFill: { value: new THREE.Color(0.14, 0.17, 0.23) },
    };
  }

  setBudget(pointSlots, fogSlots, rimStrength) {
    this.activeSlots = Math.min(this.maxSlots, pointSlots);
    this.fogSlots = fogSlots;
    this.spriteUniforms.uRimStrength.value = rimStrength;
    for (let i = this.activeSlots; i < this.slots.length; i++) {
      this.slots[i].intensity = 0;
    }
  }

  clear() {
    this.virtual.length = 0;
    this.fogList.length = 0;
    for (const s of this.slots) s.intensity = 0;
  }

  add(opts) {
    const v = {
      position: opts.position.clone ? opts.position.clone() : new THREE.Vector3(...opts.position),
      color: new THREE.Color(opts.color === undefined ? 0xffffff : opts.color),
      intensity: opts.intensity === undefined ? 6 : opts.intensity,
      range: opts.range === undefined ? 6 : opts.range,
      fog: opts.fog === undefined ? 1 : opts.fog,
      surface: opts.surface !== false,
      flicker: opts.flicker || null,
      k: 1,
      enabled: true,
      priority: opts.priority || 0,
      _score: 0,
    };
    this.virtual.push(v);
    return v;
  }

  update(time, focusX, focusZ, spotLight, spotOn) {
    const surf = this._surfBuf;
    const fog = this._fogBuf;
    surf.length = 0;
    fog.length = 0;

    for (let i = 0; i < this.virtual.length; i++) {
      const v = this.virtual[i];
      if (!v.enabled || v.intensity <= 0) continue;
      v.k = v.flicker ? v.flicker(time) : 1;
      const dx = v.position.x - focusX;
      const dz = v.position.z - focusZ;
      v._score = Math.hypot(dx, dz) - v.range * 0.45 - v.priority;
      if (v.surface) surf.push(v);
      if (v.fog > 0) fog.push(v);
    }

    surf.sort((a, b) => a._score - b._score);
    for (let i = 0; i < this.activeSlots; i++) {
      const s = this.slots[i];
      const v = surf[i];
      if (v) {
        s.position.copy(v.position);
        s.color.copy(v.color);
        s.intensity = v.intensity * v.k;
        s.distance = v.range;
      } else {
        s.intensity = 0;
      }
    }

    fog.sort((a, b) => a._score - b._score);
    this.fogList = fog.length > this.fogSlots ? fog.slice(0, this.fogSlots) : fog;

    // Feed nearest lights to sprite rim-lighting shader
    const su = this.spriteUniforms;
    for (let i = 0; i < NR; i++) {
      const v = fog[i];
      if (!v) {
        su.uRimCol.value[i].set(0, 0, 0, 1);
        continue;
      }
      su.uRimPos.value[i].copy(v.position);
      const k = v.intensity * v.k * 0.42;
      su.uRimCol.value[i].set(v.color.r * k, v.color.g * k, v.color.b * k, v.range * 1.25);
    }
    if (spotLight && spotOn && spotLight.intensity > 0) {
      su.uSpotRimPos.value.copy(spotLight.position);
      su.uSpotRimDir.value.copy(spotLight.target.position).sub(spotLight.position).normalize();
      const k = spotLight.intensity * 0.015;
      su.uSpotRimCol.value.set(spotLight.color.r * k, spotLight.color.g * k, spotLight.color.b * k, spotLight.distance || 16);
    } else {
      su.uSpotRimCol.value.set(0, 0, 0, 1);
    }
  }
}

// ---------- Material Shader Injections (Wet Floor, Sprite Rim, Wall Cutaway, Holo Screen) ----------
const WET_FLOOR_COMMON = /* glsl */ `
precision highp sampler3D;
uniform sampler2D tReflSharp;
uniform sampler2D tReflBlur;
uniform mat4 uReflMatrix;
uniform sampler3D tNoise3D;
uniform float uTime;
uniform float uWet;
uniform float uPuddleT;
uniform float uPlanarOn;
uniform float uReflStrength;
varying vec3 vWPos;

float rh2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

vec2 dripRipple(vec2 p, float t) {
  vec2 g = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * 1.55 + float(k) * vec2(0.41, 0.73);
    vec2 cell = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = rh2(cell + float(k) * 19.3);
    if (h < 0.45) continue;
    float ph = fract(t * (0.42 + h * 0.35) + h * 9.0);
    vec2 c = (vec2(rh2(cell + 3.1), rh2(cell + 7.7)) - 0.5) * 0.32;
    vec2 d = f - c;
    float r = length(d);
    float x = r - ph * 0.40;
    float env = exp(-x * x * 420.0) * (1.0 - ph) * (1.0 - ph);
    float dw = cos(x * 58.0) * env;
    g += dw * d / max(r, 1e-3) * 0.45;
  }
  return g;
}
`;

export function makeWetFloorMaterial(material, shared, opts = {}) {
  const u = {
    tReflSharp: shared.tReflSharp,
    tReflBlur: shared.tReflBlur,
    uReflMatrix: shared.uReflMatrix,
    tNoise3D: shared.tNoise3D,
    uTime: shared.uTime,
    uWet: { value: opts.wet ?? 0.85 },
    uPuddleT: { value: opts.puddle ?? 0.58 },
    uPlanarOn: shared.uPlanarOn,
    uReflStrength: { value: opts.reflStrength ?? 0.92 },
  };
  material.userData.wetUniforms = u;
  material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WET_FLOOR_COMMON + '\nfloat gPuddle = 0.0;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        {
          vec2 pq = (floor(vWPos.xz * 16.0) + 0.5) / 16.0;
          float n = texture(tNoise3D, vec3(pq * 0.10, 0.29)).r * 0.68 + texture(tNoise3D, vec3(pq * 0.27, 0.71)).r * 0.32;
          gPuddle = smoothstep(uPuddleT, uPuddleT + 0.045, n) * uWet;
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          gPuddle = max(gPuddle, smoothstep(0.08, 0.02, lum) * 0.45 * uWet);
          diffuseColor.rgb *= mix(1.0, 0.76, uWet);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.48, gPuddle);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.62, uWet);
        roughnessFactor = mix(roughnessFactor, 0.07, gPuddle);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        if (gPuddle > 0.05) {
          vec2 rq = (floor(vWPos.xz * 20.0) + 0.5) / 20.0;
          vec2 g = dripRipple(rq, uTime);
          vec3 nw = normalize(vec3(-g.x * 0.28, 1.0, -g.y * 0.28));
          vec3 nv = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
          normal = normalize(mix(normal, nv, gPuddle * 0.85));
        }`
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        if (uPlanarOn > 0.5) {
          vec4 rc = uReflMatrix * vec4(vWPos, 1.0);
          vec3 nW = inverseTransformDirection(normal, viewMatrix);
          vec2 ruv = clamp(rc.xy / max(rc.w, 1e-4) + nW.xz * vec2(0.035, 0.075), vec2(0.002), vec2(0.998));
          vec3 rs = texture2D(tReflSharp, ruv).rgb;
          vec3 rb = texture2D(tReflBlur, ruv).rgb;
          vec3 refl = mix(rb, rs, gPuddle * 0.82);
          float NoV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float F = 0.06 + 0.94 * pow(1.0 - NoV, 4.0);
          float k = mix(uWet * 0.16, 0.78, gPuddle) * mix(0.28, 1.0, F) * uReflStrength;
          outgoingLight += refl * k;
        }
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => 'tm_wet_floor_v2';
  return material;
}

// Dynamic wall cutaway directly in front of Kroyte (south of hero) so a low Octopath camera
// shows tall dramatic walls everywhere else without ever obscuring the player.
export function injectWallCutaway(material, shared) {
  material.onBeforeCompile = sh => {
    sh.uniforms.uPlayerPos = shared.uPlayerPos;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutWPos;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 cutWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            cutWp = instanceMatrix * cutWp;
          #endif
          vCutWPos = (modelMatrix * cutWp).xyz;
        }`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPlayerPos;\nvarying vec3 vCutWPos;')
      .replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `#include <clipping_planes_fragment>
        {
          float dz = vCutWPos.z - uPlayerPos.z;
          float dx = abs(vCutWPos.x - uPlayerPos.x);
          if (dz > 0.25 && dz < 2.65 && dx < 1.55 && vCutWPos.y > 0.34) {
            float m = smoothstep(0.25, 0.65, dz) * (1.0 - smoothstep(1.85, 2.65, dz)) * (1.0 - smoothstep(0.75, 1.55, dx));
            float bayer = fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25)));
            if (m * 0.85 > bayer) discard;
          }
        }`
      );
  };
  material.customProgramCacheKey = () => 'tm_wall_cutaway_v2';
  return material;
}

const SPRITE_RIM_GLSL = /* glsl */ `
uniform vec3 uRimPos[${NR}];
uniform vec4 uRimCol[${NR}];
uniform vec3 uSpotRimPos;
uniform vec3 uSpotRimDir;
uniform vec4 uSpotRimCol;
uniform float uRimStrength;
uniform vec3 uSpriteFill;
varying vec3 vRimW;

vec3 calcSpriteRim(vec3 Nw, vec3 P) {
  float edge = smoothstep(0.08, 0.55, 1.0 - clamp(abs(Nw.z), 0.0, 1.0));
  if (edge <= 0.0 || uRimStrength <= 0.001) return vec3(0.0);
  vec2 nxy = Nw.xy / max(length(Nw.xy), 1e-4);
  vec3 rim = vec3(0.0);
  for (int i = 0; i < ${NR}; i++) {
    vec4 c = uRimCol[i];
    if (c.r + c.g + c.b <= 0.001) continue;
    vec3 L = uRimPos[i] - P;
    float d2 = dot(L, L);
    if (d2 > c.w * c.w) continue;
    vec3 l = L * inversesqrt(max(d2, 1e-4));
    float w = 1.0 - d2 / (c.w * c.w);
    float att = w * w / (d2 + 0.45);
    vec2 lxy = l.xy / max(length(l.xy), 1e-4);
    float behind = clamp(-l.z, 0.0, 1.0);
    float dirm = mix(clamp(dot(nxy, lxy) * 0.85 + 0.15, 0.0, 1.0), 1.0, behind * behind);
    rim += c.rgb * att * dirm;
  }
  if (uSpotRimCol.r + uSpotRimCol.g + uSpotRimCol.b > 0.001) {
    vec3 L = uSpotRimPos - P;
    float d2 = dot(L, L);
    if (d2 < uSpotRimCol.w * uSpotRimCol.w) {
      vec3 l = L * inversesqrt(max(d2, 1e-4));
      float cone = smoothstep(0.55, 0.92, dot(-l, uSpotRimDir));
      float w = 1.0 - d2 / (uSpotRimCol.w * uSpotRimCol.w);
      rim += uSpotRimCol.rgb * cone * w * w / (d2 + 0.5) * 0.7;
    }
  }
  return rim * edge * uRimStrength;
}
`;

export function injectSpriteRimLighting(material, spriteUniforms) {
  material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, spriteUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRimW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRimW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SPRITE_RIM_GLSL)
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 Nw = inverseTransformDirection(normal, viewMatrix);
          vec3 r = calcSpriteRim(Nw, vRimW);
          outgoingLight += r * (diffuseColor.rgb * 1.15 + 0.28);
          outgoingLight += diffuseColor.rgb * uSpriteFill * (0.72 + 0.28 * max(Nw.y, 0.0));
        }
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => 'tm_sprite_rim_v1';
  return material;
}

export function makeHoloScreenMaterial(shared, colorHex = 0x38ecff) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: { value: new THREE.Color(colorHex) },
      uSeed: { value: Math.random() * 10 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed;
      uniform vec3 uColor;
      varying vec2 vUv;
      float hh(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec2 uv = vUv;
        float scan = 0.65 + 0.35 * sin(uv.y * 46.0 - uTime * 5.0);
        float bar1 = step(0.12, uv.x) * step(uv.x, 0.84) * step(0.64, uv.y) * step(uv.y, 0.78);
        float bar2 = step(0.12, uv.x) * step(uv.x, 0.62) * step(0.42, uv.y) * step(uv.y, 0.52);
        float bar3 = step(0.12, uv.x) * step(uv.x, 0.45 + 0.22 * sin(uTime * 2.2 + uSeed)) * step(0.22, uv.y) * step(uv.y, 0.32);
        float edge = 1.0 - smoothstep(0.44, 0.50, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
        float flick = 0.92 + 0.08 * sin(uTime * 19.0 + uSeed);
        float pat = 0.28 + (bar1 + bar2 + bar3) * 0.95;
        vec3 col = uColor * pat * scan * edge * flick * 1.9;
        gl_FragColor = vec4(col, 1.0);
      }`,
    toneMapped: false,
  });
}

// ---------- Fullscreen Post-Processing Shaders ----------
const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const GLSL_COMMON = /* glsl */ `
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float linearizeDepth(float d, float n, float f) {
  float z = d * 2.0 - 1.0;
  return (2.0 * n * f) / max(f + n - z * (f - n), 1e-4);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 luma3(vec3 c) { return vec3(luma(c)); }
`;

const COPY_FRAG = /* glsl */ `
uniform sampler2D tSrc; varying vec2 vUv;
void main() { gl_FragColor = texture2D(tSrc, vUv); }
`;

const ANISO_BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main() {
  vec4 a = vec4(0.0); float ws = 0.0;
  for (int k = -5; k <= 5; k++) {
    float w = exp(-float(k * k) / 14.0);
    a += texture2D(tSrc, clamp(vUv + uDir * float(k), vec2(0.002), vec2(0.998))) * w;
    ws += w;
  }
  gl_FragColor = a / ws;
}
`;

const DEPTH_DOWN_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D tDepth; uniform vec2 uSrcTexel; uniform float uNear, uFar; varying vec2 vUv;
void main() {
  vec2 o = uSrcTexel * 0.5;
  float d = min(
    min(texture2D(tDepth, vUv + vec2(-o.x, -o.y)).r, texture2D(tDepth, vUv + vec2(o.x, -o.y)).r),
    min(texture2D(tDepth, vUv + vec2(-o.x,  o.y)).r, texture2D(tDepth, vUv + vec2(o.x,  o.y)).r)
  );
  float lin = d >= 0.99999 ? 1.0e4 : linearizeDepth(d, uNear, uFar);
  gl_FragColor = vec4(lin, 0.0, 0.0, 1.0);
}
`;

// Volumetric fog + shadowed flashlight shaft (Three.js r160 RGBA-packed shadow map!)
function makeFogFrag(NP, NV, STEPS) {
  return /* glsl */ `
${GLSL_COMMON}
#define NP ${NP}
#define NV ${NV}
#define STEPS ${STEPS}
precision highp sampler3D;
uniform sampler2D tDepth;
uniform sampler3D tNoise;
uniform sampler2D tSpotShadow;
uniform mat4 uProjInv;
uniform mat4 uViewInv;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec4 uFogA;        // density, heightFalloff, groundFog, groundH
uniform vec4 uFogB;        // noiseAmt, noiseScale, maxDist, ext
uniform vec3 uAmbLow;
uniform vec3 uAmbHigh;
uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform vec3 uSpotCol;
uniform vec4 uSpotP;       // cosOuter, cosInner, range, g
uniform mat4 uSpotMat;
uniform float uSpotShadowOn;
uniform vec3 uPtPos[NP];
uniform vec4 uPtCol[NP];   // rgb*intensity, w=range
uniform vec4 uVolPos[NV];  // xyz, density
uniform vec4 uVolRad[NV];  // radii, riseSpeed
varying vec2 vUv;

const float UnpackDownscale = 255.0 / 256.0;
const vec3 PackFactors = vec3(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0);
const vec4 UnpackFactors = UnpackDownscale / vec4(PackFactors, 1.0);
float unpackDepth(vec4 v) { return dot(v, UnpackFactors); }

float hg(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.566 * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
}

float densityAt(vec3 p) {
  float h = max(p.y, 0.0);
  float d = uFogA.x * exp(-h * uFogA.y) + uFogA.z * exp(-h / max(uFogA.w, 0.1));
  vec3 q = p * uFogB.y;
  float n1 = texture(tNoise, q + vec3(0.015, 0.004, 0.008) * uTime).r;
  float n2 = texture(tNoise, q * 2.2 - vec3(0.012, -0.006, 0.010) * uTime).r;
  float n = n1 * 0.65 + n2 * 0.35;
  d *= max(mix(1.0, n * 1.85 - 0.1, uFogB.x), 0.0);
  for (int i = 0; i < NV; i++) {
    if (uVolPos[i].w <= 0.0) continue;
    vec3 vq = (p - uVolPos[i].xyz) / max(uVolRad[i].xyz, vec3(0.1));
    float f = clamp(1.0 - dot(vq, vq), 0.0, 1.0);
    if (f > 0.0) {
      float vn = texture(tNoise, p * 0.38 - vec3(0.0, uTime * uVolRad[i].w, 0.0)).r;
      d += uVolPos[i].w * f * f * smoothstep(0.22, 0.78, vn);
    }
  }
  return d;
}

void main() {
  float depth = texture2D(tDepth, vUv).r;
  vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 vr = v.xyz / v.w;
  vr /= -vr.z;
  vec3 wp = (uViewInv * vec4(vr * min(depth, 100.0), 1.0)).xyz;
  vec3 rd = normalize(wp - uCamPos);
  float dist = length(wp - uCamPos);
  float tMax = min(dist, uFogB.z);
  float tStart = max(0.0, tMax - 18.0); // march concentrated through the maze volume
  float span = max(tMax - tStart, 0.01);

  float jitter = ign(gl_FragCoord.xy);
  vec3 L = vec3(0.0);
  float T = 1.0;
  float ext = uFogB.w;
  float dt = span / float(STEPS);
  bool hasSpot = (uSpotCol.r + uSpotCol.g + uSpotCol.b) > 0.001;

  for (int i = 0; i < STEPS; i++) {
    float t = tStart + (float(i) + jitter) * dt;
    vec3 p = uCamPos + rd * t;
    if (p.y > 4.2 || p.y < -0.2) continue;
    float dens = densityAt(p);
    if (dens <= 1e-5) continue;
    vec3 inS = mix(uAmbLow, uAmbHigh, clamp(p.y / 3.0, 0.0, 1.0));
    if (hasSpot) {
      vec3 lv = p - uSpotPos;
      float dl = length(lv);
      if (dl < uSpotP.z) {
        vec3 l = lv / max(dl, 1e-4);
        float cone = smoothstep(uSpotP.x, uSpotP.y, dot(l, uSpotDir));
        if (cone > 0.0) {
          float att = 1.0 / (dl * dl * 0.18 + 0.55);
          float edge = clamp(1.0 - pow(dl / uSpotP.z, 3.0), 0.0, 1.0);
          float sh = 1.0;
          if (uSpotShadowOn > 0.5) {
            vec4 sc = uSpotMat * vec4(p, 1.0);
            if (sc.w > 0.0) {
              sc.xyz /= sc.w;
              if (sc.x > 0.002 && sc.x < 0.998 && sc.y > 0.002 && sc.y < 0.998 && sc.z > 0.0 && sc.z < 1.0) {
                float mapD = unpackDepth(texture2D(tSpotShadow, sc.xy));
                sh = smoothstep(sc.z - 0.008, sc.z - 0.0015, mapD);
              }
            }
          }
          inS += uSpotCol * (cone * att * edge * edge * sh * hg(dot(l, -rd), uSpotP.w));
        }
      }
    }
    float sig = dens * ext;
    float Ts = exp(-sig * dt);
    L += T * inS * (1.0 - Ts) / max(ext, 1e-4);
    T *= Ts;
  }

  // Analytic point-light atmospheric glow (zero ray-marching cost per light!)
  float tEnd = min(dist, 36.0);
  for (int i = 0; i < NP; i++) {
    vec4 c = uPtCol[i];
    if (c.r + c.g + c.b <= 0.001) continue;
    vec3 toL = uPtPos[i] - uCamPos;
    float tc = dot(toL, rd);
    float h = max(length(toL - rd * tc), 0.14);
    if (h > c.w) continue;
    float I = (atan((tEnd - tc) / h) - atan(-tc / h)) / h;
    float w = clamp(1.0 - pow(h / c.w, 3.0), 0.0, 1.0);
    float tcc = clamp(tc, 0.0, tEnd);
    vec3 pc = uCamPos + rd * tcc;
    float dc = max(densityAt(pc), 0.012);
    L += c.rgb * (I * w * w * dc * 0.095);
  }

  gl_FragColor = vec4(L, T);
}
`;
}

const BILATERAL_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uDir; varying vec2 vUv;
void main() {
  float dc = texture2D(tDepth, vUv).r;
  vec4 acc = vec4(0.0); float wsum = 0.0;
  for (int k = -3; k <= 3; k++) {
    vec2 uv = clamp(vUv + uDir * float(k), vec2(0.002), vec2(0.998));
    float d = texture2D(tDepth, uv).r;
    float g = exp(-float(k * k) / 6.0);
    float w = g * exp(-abs(d - dc) / (0.07 * min(dc, 50.0) + 0.06));
    acc += texture2D(tSrc, uv) * w;
    wsum += w;
  }
  gl_FragColor = acc / max(wsum, 1e-4);
}
`;

const FOG_COMPOSITE_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tFog; uniform sampler2D tFogDepth;
uniform vec2 uFogRes; uniform float uNear, uFar, uFogOn; varying vec2 vUv;
void main() {
  vec3 col = texture2D(tScene, vUv).rgb;
  if (uFogOn < 0.5) { gl_FragColor = vec4(col, 1.0); return; }
  float d = texture2D(tDepth, vUv).r;
  float lin = d >= 0.99999 ? 1.0e4 : linearizeDepth(d, uNear, uFar);
  vec2 p = vUv * uFogRes - 0.5;
  vec2 f = fract(p);
  vec2 base = (floor(p) + 0.5) / uFogRes;
  vec4 acc = vec4(0.0); float wsum = 0.0;
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 uv = clamp(base + vec2(float(i), float(j)) / uFogRes, vec2(0.002), vec2(0.998));
      float ld = texture2D(tFogDepth, uv).r;
      float bw = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
      float w = bw * exp(-abs(ld - lin) / (0.05 * min(lin, 50.0) + 0.04)) + 1e-5;
      acc += texture2D(tFog, uv) * w;
      wsum += w;
    }
  }
  vec4 fog = acc / wsum;
  gl_FragColor = vec4(col * fog.a + fog.rgb, 1.0);
}
`;

// Depth-of-Field (Octopath Diorama Tilt-Shift + Depth Bokeh)
const DOF_COC = /* glsl */ `
uniform float uFocus;
uniform float uFocusRange;
uniform float uNearK;
uniform float uFarK;
uniform float uMaxCoc;
float cocFromDepth(float lin) {
  float s;
  if (lin < uFocus) s = -max((uFocus - uFocusRange) / max(lin, 0.2) - 1.0, 0.0) * uNearK;
  else s = max(1.0 - (uFocus + uFocusRange) / max(lin, 0.2), 0.0) * uFarK;
  return clamp(s, -1.0, 1.0) * uMaxCoc;
}
`;

const DOF_PRE_FRAG = /* glsl */ `
${GLSL_COMMON}
${DOF_COC}
uniform sampler2D tColor; uniform sampler2D tDepth; uniform float uNear, uFar; uniform vec2 uSrcTexel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  vec2 o = uSrcTexel * 0.5;
  float d = min(
    min(texture2D(tDepth, vUv + vec2(-o.x, -o.y)).r, texture2D(tDepth, vUv + vec2(o.x, -o.y)).r),
    min(texture2D(tDepth, vUv + vec2(-o.x,  o.y)).r, texture2D(tDepth, vUv + vec2(o.x,  o.y)).r)
  );
  float lin = d >= 0.99999 ? 1.0e4 : linearizeDepth(d, uNear, uFar);
  c = c / (1.0 + max(luma(c) - 14.0, 0.0) * 0.06);
  gl_FragColor = vec4(c, cocFromDepth(lin));
}
`;

function makeDofGatherFrag(MAX_ITERS) {
  return /* glsl */ `
uniform sampler2D tPre; uniform vec2 uTexel; uniform float uMaxCoc; uniform float uRadScale; varying vec2 vUv;
void main() {
  vec4 center = texture2D(tPre, vUv);
  float centerSize = abs(center.a);
  vec3 color = center.rgb;
  float tot = 1.0;
  float fg = 0.0;
  float radius = uRadScale;
  float ang = 0.0;
  for (int i = 0; i < ${MAX_ITERS}; i++) {
    if (radius >= uMaxCoc) break;
    vec2 tc = clamp(vUv + vec2(cos(ang), sin(ang)) * uTexel * radius, vec2(0.002), vec2(0.998));
    vec4 s = texture2D(tPre, tc);
    float sampleSize = abs(s.a);
    if (s.a > center.a) sampleSize = clamp(sampleSize, 0.0, centerSize * 2.0);
    float m = smoothstep(radius - 0.6, radius + 0.6, sampleSize);
    color += mix(color / tot, s.rgb, m);
    if (s.a < center.a - 0.8) fg += m;
    tot += 1.0;
    ang += 2.39996323;
    radius += uRadScale / max(radius, 0.5);
  }
  color /= tot;
  float a = max(smoothstep(0.45, 1.8, centerSize), clamp(fg / tot * 2.0, 0.0, 1.0));
  gl_FragColor = vec4(color, a);
}
`;
}

const DOF_COMPOSITE_FRAG = /* glsl */ `
${GLSL_COMMON}
${DOF_COC}
uniform sampler2D tColor; uniform sampler2D tBlur; uniform sampler2D tDepth; uniform float uNear, uFar; varying vec2 vUv;
void main() {
  vec3 sharp = texture2D(tColor, vUv).rgb;
  vec4 blur = texture2D(tBlur, vUv);
  float d = texture2D(tDepth, vUv).r;
  float lin = d >= 0.99999 ? 1.0e4 : linearizeDepth(d, uNear, uFar);
  float coc = abs(cocFromDepth(lin));
  float a = max(smoothstep(0.5, 1.9, coc), blur.a);
  gl_FragColor = vec4(mix(sharp, blur.rgb, a), 1.0);
}
`;

// Karis 13-tap Downsample + 3x3 Tent Additive Upsample Bloom
const BLOOM_DOWN_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uKaris; uniform float uThreshold; varying vec2 vUv;
vec3 s(vec2 o) { return texture2D(tSrc, clamp(vUv + o * uTexel, vec2(0.002), vec2(0.998))).rgb; }
vec3 pref(vec3 c) {
  float b = max(max(c.r, c.g), c.b);
  float soft = clamp((b - uThreshold + 0.35) / 0.7, 0.0, 1.0);
  float contrib = max(b - uThreshold, soft * soft * 0.35) / max(b, 1e-4);
  return c * contrib;
}
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 res;
  if (uKaris > 0.5) {
    a = pref(a); b = pref(b); c = pref(c); d = pref(d); e = pref(e); f = pref(f);
    g = pref(g); h = pref(h); i = pref(i); j = pref(j); k = pref(k); l = pref(l); m = pref(m);
    vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25;
    vec3 g2 = (d + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
    float w0 = 1.0 / (1.0 + luma(g0)), w1 = 1.0 / (1.0 + luma(g1)), w2 = 1.0 / (1.0 + luma(g2));
    float w3 = 1.0 / (1.0 + luma(g3)), w4 = 1.0 / (1.0 + luma(g4));
    res = (g0 * w0 * 0.125 + g1 * w1 * 0.125 + g2 * w2 * 0.125 + g3 * w3 * 0.125 + g4 * w4 * 0.5) /
          (w0 * 0.125 + w1 * 0.125 + w2 * 0.125 + w3 * 0.125 + w4 * 0.5);
  } else {
    res = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(max(res, 0.0), 1.0);
}
`;

const BLOOM_UP_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
void main() {
  vec2 r = uTexel * uRadius;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += (texture2D(tSrc, vUv + vec2(-r.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(r.x, 0.0)).rgb +
        texture2D(tSrc, vUv + vec2(0.0, -r.y)).rgb + texture2D(tSrc, vUv + vec2(0.0, r.y)).rgb) * 2.0;
  c += texture2D(tSrc, vUv + vec2(-r.x, -r.y)).rgb + texture2D(tSrc, vUv + vec2(r.x, -r.y)).rgb +
       texture2D(tSrc, vUv + vec2(-r.x, r.y)).rgb + texture2D(tSrc, vUv + vec2(r.x, r.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform float uExposure, uBloom, uCA, uGrain, uVignette, uTime, uTiltBlur;
uniform vec3 uLift, uGain;
uniform float uSaturation, uContrast;
varying vec2 vUv;

vec3 aces(vec3 x) {
  const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  vec3 v = ACESIn * x;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(ACESOut * (a / b), 0.0, 1.0);
}

vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 sampleColor(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  if (uTiltBlur > 0.01) {
    float k = smoothstep(0.14, 0.52, abs(uv.y - 0.52)) * uTiltBlur;
    if (k > 0.01) {
      vec2 o = uTexel * k * 2.4;
      c = (c * 2.0
        + texture2D(tColor, uv + vec2( o.x,  o.y)).rgb
        + texture2D(tColor, uv + vec2(-o.x,  o.y)).rgb
        + texture2D(tColor, uv + vec2( o.x, -o.y)).rgb
        + texture2D(tColor, uv + vec2(-o.x, -o.y)).rgb) / 6.0;
    }
  }
  return c + texture2D(tBloom, uv).rgb * uBloom;
}

void main() {
  vec2 dir = vUv - 0.5;
  vec3 col;
  if (uCA > 0.0001) {
    vec2 ca = dir * dot(dir, dir) * uCA;
    col.r = sampleColor(vUv - ca).r;
    col.g = sampleColor(vUv).g;
    col.b = sampleColor(vUv + ca).b;
  } else {
    col = sampleColor(vUv);
  }

  col *= uExposure;
  col = aces(col);
  vec3 l = luma3(col);
  col = mix(l, col, uSaturation);
  col = (col - 0.5) * uContrast + 0.5;
  // Split-tone: cool deep slate shadows, warm golden highlights (Octopath x Last Night)
  col = mix(col * vec3(0.90, 0.96, 1.09), col * vec3(1.07, 1.01, 0.92), smoothstep(0.12, 0.78, l.r));
  col = col * uGain + uLift * (1.0 - col);
  col = clamp(col, 0.0, 1.0);

  float vig = smoothstep(0.88, 0.24, length(dir * vec2(1.18, 1.0)));
  col *= mix(1.0 - uVignette, 1.0, vig);

  vec3 outc = toSRGB(col);
  if (uGrain > 0.001) {
    float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0, vec2(12.9898, 78.233))) * 43758.5453);
    outc += (n - 0.5) * uGrain * (0.4 + 0.6 * (1.0 - luma(outc)));
  }
  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;

// ---------- Fullscreen Quad Helper ----------
class FSQuad {
  constructor() {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.mesh.frustumCulled = false;
  }
  render(renderer, material, target) {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.camera);
  }
  dispose() { this.mesh.geometry.dispose(); }
}

function makePass(frag, uniforms) {
  return new THREE.ShaderMaterial({
    vertexShader: FS_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

// ---------- Main Cinematic Pipeline ----------
export class CinematicPipeline {
  constructor(renderer, scene, camera, lights, quality = 'mid') {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.lights = lights;
    this.quad = new FSQuad();
    this.quality = normalizeQuality(quality);
    this.preset = QUALITY_PRESETS[this.quality];

    // Check float/half-float FBO support (universal WebGL2 fallback)
    const hasHalfFloat = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    this.hasHalfFloat = hasHalfFloat;
    this.rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.noise3D = makeNoise3D(48, 17);
    this.reflCam = new THREE.PerspectiveCamera();
    this.reflCam.layers.set(LAYER.WORLD);
    this.reflCam.layers.enable(LAYER.GLOW);
    this.reflMatrix = new THREE.Matrix4();
    this.reflPlaneY = 0.005;

    // Dummy 1x1 white texture for unused shadow/reflection slots
    const dummyData = new Uint8Array([255, 255, 255, 255]);
    this.dummyTex = new THREE.DataTexture(dummyData, 1, 1, THREE.RGBAFormat);
    this.dummyTex.needsUpdate = true;

    this.shared = {
      tReflSharp: { value: this.dummyTex },
      tReflBlur: { value: this.dummyTex },
      uReflMatrix: { value: this.reflMatrix },
      tNoise3D: { value: this.noise3D },
      uTime: { value: 0 },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uPlanarOn: { value: this.preset.planarRefl ? 1 : 0 },
      uPlayerPos: { value: new THREE.Vector3() },
    };

    this.volumes = [];
    this.params = {
      exposure: 1.26,
      focus: 12.2,
      focusRange: 1.85,
      nearK: 1.45,
      farK: 0.72,
      maxCoc: 13.0,
      fogDensity: 0.042,
      fogFalloff: 0.65,
      groundFog: 0.055,
      groundH: 0.75,
      debugLight: false,
    };

    // Scratch math objects (zero per-frame allocations)
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector4();
    this._v5 = new THREE.Vector4();
    this._nUp = new THREE.Vector3(0, 1, 0);
    this._pPt = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._plane = new THREE.Plane();

    this._buildMaterials();
    this.w = 0;
    this.h = 0;
    this.setSize(640, 360);
  }

  _rt(w, h, opts = {}) {
    const t = new THREE.WebGLRenderTarget(w, h, {
      type: this.rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      ...opts,
    });
    t.texture.generateMipmaps = false;
    return t;
  }

  _buildMaterials() {
    const P = this.params;
    const pr = this.preset;

    this.mCopy = makePass(COPY_FRAG, { tSrc: { value: null } });
    this.mAniso = makePass(ANISO_BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mDepthDown = makePass(DEPTH_DOWN_FRAG, {
      tDepth: { value: null }, uSrcTexel: { value: new THREE.Vector2() }, uNear: this.shared.uNear, uFar: this.shared.uFar,
    });

    this._rebuildPresetShaders();

    this.mBilateral = makePass(BILATERAL_FRAG, {
      tSrc: { value: null }, tDepth: { value: null }, uDir: { value: new THREE.Vector2() },
    });
    this.mFogComposite = makePass(FOG_COMPOSITE_FRAG, {
      tScene: { value: null }, tDepth: { value: null }, tFog: { value: null }, tFogDepth: { value: null },
      uFogRes: { value: new THREE.Vector2() }, uNear: this.shared.uNear, uFar: this.shared.uFar, uFogOn: { value: 1 },
    });

    this.cocUniforms = {
      uFocus: { value: P.focus }, uFocusRange: { value: P.focusRange },
      uNearK: { value: P.nearK }, uFarK: { value: P.farK }, uMaxCoc: { value: P.maxCoc },
    };
    this.mDofPre = makePass(DOF_PRE_FRAG, {
      ...this.cocUniforms, tColor: { value: null }, tDepth: { value: null },
      uNear: this.shared.uNear, uFar: this.shared.uFar, uSrcTexel: { value: new THREE.Vector2() },
    });
    this.mDofComposite = makePass(DOF_COMPOSITE_FRAG, {
      ...this.cocUniforms, tColor: { value: null }, tBlur: { value: null }, tDepth: { value: null },
      uNear: this.shared.uNear, uFar: this.shared.uFar,
    });

    this.mBloomDown = makePass(BLOOM_DOWN_FRAG, {
      tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uKaris: { value: 0 }, uThreshold: { value: 0.72 },
    });
    this.mBloomUp = makePass(BLOOM_UP_FRAG, {
      tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.1 },
    });
    this.mBloomUp.blending = THREE.CustomBlending;
    this.mBloomUp.blendEquation = THREE.AddEquation;
    this.mBloomUp.blendSrc = THREE.OneFactor;
    this.mBloomUp.blendDst = THREE.OneFactor;
    this.mBloomUp.transparent = true;

    this.mFinal = makePass(FINAL_FRAG, {
      tColor: { value: null }, tBloom: { value: null }, uTexel: { value: new THREE.Vector2() },
      uExposure: { value: P.exposure }, uBloom: { value: pr.bloomStrength },
      uCA: { value: pr.ca }, uGrain: { value: pr.grain }, uVignette: { value: 0.44 },
      uTime: this.shared.uTime, uTiltBlur: { value: pr.dofMode === 'tilt' ? 1.0 : 0.0 },
      uLift: { value: new THREE.Color(0.014, 0.022, 0.036) },
      uGain: { value: new THREE.Color(1.03, 0.99, 0.94) },
      uSaturation: { value: 1.10 }, uContrast: { value: 1.05 },
    });
  }

  _rebuildPresetShaders() {
    this.mFog?.dispose();
    this.mDofGather?.dispose();
    const pr = this.preset;
    const fogSteps = Math.max(8, pr.fogSteps || 12);
    const fogNP = Math.max(8, pr.fogSlots || 12);
    this.fogNP = fogNP;
    this.fogNV = 6;
    this.mFog = makePass(makeFogFrag(fogNP, this.fogNV, fogSteps), {
      tDepth: { value: null }, tNoise: { value: this.noise3D }, tSpotShadow: { value: this.dummyTex },
      uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() }, uTime: this.shared.uTime,
      uFogA: { value: new THREE.Vector4() }, uFogB: { value: new THREE.Vector4() },
      uAmbLow: { value: new THREE.Color(0.055, 0.085, 0.135) },
      uAmbHigh: { value: new THREE.Color(0.035, 0.055, 0.095) },
      uSpotPos: { value: new THREE.Vector3() }, uSpotDir: { value: new THREE.Vector3(1, 0, 0) },
      uSpotCol: { value: new THREE.Vector3() }, uSpotP: { value: new THREE.Vector4(0.8, 0.92, 16, 0.55) },
      uSpotMat: { value: new THREE.Matrix4() }, uSpotShadowOn: { value: 0 },
      uPtPos: { value: Array.from({ length: fogNP }, () => new THREE.Vector3()) },
      uPtCol: { value: Array.from({ length: fogNP }, () => new THREE.Vector4()) },
      uVolPos: { value: Array.from({ length: this.fogNV }, () => new THREE.Vector4()) },
      uVolRad: { value: Array.from({ length: this.fogNV }, () => new THREE.Vector4(1, 1, 1, 0.2)) },
    });

    const dofIters = Math.max(12, pr.dofSamples || 18);
    this.mDofGather = makePass(makeDofGatherFrag(dofIters), {
      tPre: { value: null }, uTexel: { value: new THREE.Vector2() },
      uMaxCoc: { value: this.params.maxCoc },
      uRadScale: { value: pr.dofSamples >= 32 ? 1.15 : 1.55 },
    });
  }

  setQuality(q) {
    const nq = normalizeQuality(q);
    if (nq === this.quality) return;
    this.quality = nq;
    this.preset = QUALITY_PRESETS[nq];
    this.shared.uPlanarOn.value = this.preset.planarRefl ? 1 : 0;
    this._rebuildPresetShaders();
    if (this.mFinal) {
      this.mFinal.uniforms.uBloom.value = this.preset.bloomStrength;
      this.mFinal.uniforms.uCA.value = this.preset.ca;
      this.mFinal.uniforms.uGrain.value = this.preset.grain;
      this.mFinal.uniforms.uTiltBlur.value = this.preset.dofMode === 'tilt' ? 1.0 : 0.0;
    }
    const oldW = this.w, oldH = this.h;
    this.w = 0; this.h = 0;
    if (oldW > 0 && oldH > 0) this.setSize(oldW, oldH);
  }

  setSize(w, h) {
    w = Math.max(64, Math.floor(w / 2) * 2);
    h = Math.max(64, Math.floor(h / 2) * 2);
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    this._disposeTargets();

    const hw = Math.max(32, w >> 1);
    const hh = Math.max(32, h >> 1);
    const depthTex = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTex.format = THREE.DepthFormat;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    this.mainRT = this._rt(w, h, { depthBuffer: true, depthTexture: depthTex });
    this.depthHalfRT = this._rt(hw, hh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.fogRT = this._rt(hw, hh);
    this.fogTmpRT = this._rt(hw, hh);
    this.hdrRT = this._rt(w, h);
    this.dofPreRT = this._rt(hw, hh);
    this.dofBlurRT = this._rt(hw, hh);
    this.postRT = this._rt(w, h);

    if (this.preset.planarRefl) {
      this.reflRT = this._rt(hw, hh, { depthBuffer: true });
      this.reflBlurA = this._rt(Math.max(16, hw >> 1), Math.max(16, hh >> 1));
      this.reflBlurB = this._rt(Math.max(16, hw >> 1), Math.max(16, hh >> 1));
      this.shared.tReflSharp.value = this.reflRT.texture;
      this.shared.tReflBlur.value = this.reflBlurB.texture;
    } else {
      this.reflRT = this.reflBlurA = this.reflBlurB = null;
      this.shared.tReflSharp.value = this.dummyTex;
      this.shared.tReflBlur.value = this.dummyTex;
    }

    this.bloomMips = [];
    let bw = hw, bh = hh;
    for (let i = 0; i < this.preset.bloomMips; i++) {
      this.bloomMips.push(this._rt(Math.max(bw, 2), Math.max(bh, 2)));
      bw >>= 1; bh >>= 1;
    }
    this.mFinal.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  _disposeTargets() {
    const all = [
      this.mainRT, this.reflRT, this.reflBlurA, this.reflBlurB,
      this.depthHalfRT, this.fogRT, this.fogTmpRT, this.hdrRT,
      this.dofPreRT, this.dofBlurRT, this.postRT, ...(this.bloomMips || []),
    ];
    for (const t of all) {
      if (!t) continue;
      if (t.depthTexture) t.depthTexture.dispose();
      t.dispose();
    }
  }

  clearVolumes() { this.volumes.length = 0; }
  addVolume(x, y, z, rx, ry, rz, density, rise = 0.25) {
    this.volumes.push({ x, y, z, rx, ry, rz, density, rise });
  }

  _updateReflection() {
    const cam = this.camera;
    const n = this._nUp;
    const planePoint = this._pPt.set(0, this.reflPlaneY, 0);
    const camPos = this._v1.setFromMatrixPosition(cam.matrixWorld);
    const rot = this._m4.extractRotation(cam.matrixWorld);
    const view = this._v2.copy(planePoint).sub(camPos).reflect(n).negate().add(planePoint);
    const lookAt = this._v3.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    const target = lookAt.sub(planePoint).negate().reflect(n).negate().add(planePoint);

    const rc = this.reflCam;
    rc.position.copy(view);
    rc.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
    rc.lookAt(target);
    rc.near = cam.near;
    rc.far = cam.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(cam.projectionMatrix);

    this.reflMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.reflMatrix.multiply(rc.projectionMatrix);
    this.reflMatrix.multiply(rc.matrixWorldInverse);

    // Oblique near-plane clipping (Lengyel)
    this._plane.setFromNormalAndCoplanarPoint(n, planePoint);
    this._plane.applyMatrix4(rc.matrixWorldInverse);
    const clip = this._v4.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = rc.projectionMatrix;
    const q = this._v5.set(
      (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0],
      (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5],
      -1.0,
      (1.0 + pm.elements[10]) / pm.elements[14]
    );
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0;
    pm.elements[14] = clip.w;
    rc.projectionMatrixInverse.copy(pm).invert();
  }

  _updateFogUniforms(spotLight, spotOn) {
    const u = this.mFog.uniforms;
    const P = this.params;
    const cam = this.camera;
    u.uProjInv.value.copy(cam.projectionMatrixInverse);
    u.uViewInv.value.copy(cam.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);

    const dbgScale = P.debugLight ? 0.16 : 1.0;
    u.uFogA.value.set(P.fogDensity * dbgScale, P.fogFalloff, P.groundFog * dbgScale, P.groundH);
    u.uFogB.value.set(0.75, 0.16, 26.0, 0.85);

    if (spotLight && spotOn && spotLight.intensity > 0) {
      spotLight.updateMatrixWorld();
      spotLight.target.updateMatrixWorld();
      u.uSpotPos.value.setFromMatrixPosition(spotLight.matrixWorld);
      this._v1.setFromMatrixPosition(spotLight.target.matrixWorld);
      u.uSpotDir.value.copy(this._v1).sub(u.uSpotPos.value).normalize();
      const k = spotLight.intensity * 0.042;
      u.uSpotCol.value.set(spotLight.color.r * k, spotLight.color.g * k, spotLight.color.b * k);
      u.uSpotP.value.set(Math.cos(spotLight.angle), Math.cos(spotLight.angle * (1 - spotLight.penumbra)), spotLight.distance || 14, 0.52);
      const hasSh = Boolean(spotLight.castShadow && spotLight.shadow.map && spotLight.shadow.map.texture);
      u.uSpotShadowOn.value = hasSh ? 1 : 0;
      if (hasSh) {
        u.uSpotMat.value.copy(spotLight.shadow.matrix);
        u.tSpotShadow.value = spotLight.shadow.map.texture;
      } else {
        u.tSpotShadow.value = this.dummyTex;
      }
    } else {
      u.uSpotCol.value.set(0, 0, 0);
      u.uSpotShadowOn.value = 0;
      u.tSpotShadow.value = this.dummyTex;
    }

    const fl = this.lights.fogList;
    for (let i = 0; i < this.fogNP; i++) {
      const v = fl[i];
      if (!v) { u.uPtCol.value[i].set(0, 0, 0, 1); continue; }
      u.uPtPos.value[i].copy(v.position);
      const k = v.intensity * v.k * v.fog * 0.52;
      u.uPtCol.value[i].set(v.color.r * k, v.color.g * k, v.color.b * k, v.range * 1.35);
    }

    // Nearest steam/vent volumes
    const fx = this.shared.uPlayerPos.value.x, fz = this.shared.uPlayerPos.value.z;
    const sortedVol = this.volumes.length > this.fogNV
      ? [...this.volumes].sort((a, b) => Math.hypot(a.x - fx, a.z - fz) - Math.hypot(b.x - fx, b.z - fz))
      : this.volumes;
    for (let i = 0; i < this.fogNV; i++) {
      const v = sortedVol[i];
      if (!v) { u.uVolPos.value[i].set(0, 0, 0, 0); continue; }
      u.uVolPos.value[i].set(v.x, v.y, v.z, v.density);
      u.uVolRad.value[i].set(v.rx, v.ry, v.rz, v.rise);
    }
  }

  render(time, spotLight, spotOn) {
    const r = this.renderer;
    const scene = this.scene;
    const cam = this.camera;
    const pr = this.preset;
    const P = this.params;

    this.shared.uTime.value = time;
    this.shared.uNear.value = cam.near;
    this.shared.uFar.value = cam.far;
    cam.updateMatrixWorld();

    r.autoClear = false;
    r.setClearColor(0x04060b, 1);

    // 1) Planar wet-floor reflection pass (High preset only)
    if (pr.planarRefl && this.reflRT) {
      this._updateReflection();
      r.shadowMap.needsUpdate = true;
      r.setRenderTarget(this.reflRT);
      r.clear(true, true, false);
      r.render(scene, this.reflCam);
      // Anisotropic vertical streak blur for wet-lab reflections
      const bw = this.reflBlurA.width, bh = this.reflBlurA.height;
      this.mAniso.uniforms.tSrc.value = this.reflRT.texture;
      this.mAniso.uniforms.uDir.value.set(1.1 / bw, 0);
      this.quad.render(r, this.mAniso, this.reflBlurA);
      this.mAniso.uniforms.tSrc.value = this.reflBlurA.texture;
      this.mAniso.uniforms.uDir.value.set(0, 2.8 / bh);
      this.quad.render(r, this.mAniso, this.reflBlurB);
    }

    // 2) Main 3D scene pass
    cam.layers.enableAll();
    if (!pr.planarRefl) r.shadowMap.needsUpdate = true;
    r.setRenderTarget(this.mainRT);
    r.clear(true, true, false);
    r.render(scene, cam);

    // 3) Volumetric fog & shadowed flashlight shaft (Mid & High, requires half-float depth FBO)
    let hdrSrc = this.mainRT;
    if (pr.volFog && this.hasHalfFloat) {
      const hw = this.depthHalfRT.width, hh = this.depthHalfRT.height;
      this.mDepthDown.uniforms.tDepth.value = this.mainRT.depthTexture;
      this.mDepthDown.uniforms.uSrcTexel.value.set(1 / this.w, 1 / this.h);
      this.quad.render(r, this.mDepthDown, this.depthHalfRT);

      this._updateFogUniforms(spotLight, spotOn);
      this.mFog.uniforms.tDepth.value = this.depthHalfRT.texture;
      this.quad.render(r, this.mFog, this.fogRT);

      this.mBilateral.uniforms.tDepth.value = this.depthHalfRT.texture;
      this.mBilateral.uniforms.tSrc.value = this.fogRT.texture;
      this.mBilateral.uniforms.uDir.value.set(1 / hw, 0);
      this.quad.render(r, this.mBilateral, this.fogTmpRT);
      this.mBilateral.uniforms.tSrc.value = this.fogTmpRT.texture;
      this.mBilateral.uniforms.uDir.value.set(0, 1 / hh);
      this.quad.render(r, this.mBilateral, this.fogRT);

      const fc = this.mFogComposite.uniforms;
      fc.tScene.value = this.mainRT.texture;
      fc.tDepth.value = this.mainRT.depthTexture;
      fc.tFog.value = this.fogRT.texture;
      fc.tFogDepth.value = this.depthHalfRT.texture;
      fc.uFogRes.value.set(hw, hh);
      fc.uFogOn.value = 1;
      this.quad.render(r, this.mFogComposite, this.hdrRT);
      hdrSrc = this.hdrRT;
    }

    // 4) Depth-of-Field Bokeh (Mid & High; Low/no-half-float uses fast tilt-shift in Final pass)
    let postSrc = hdrSrc;
    if (pr.dofMode === 'bokeh' && this.hasHalfFloat) {
      const hw = this.dofPreRT.width, hh = this.dofPreRT.height;
      this.cocUniforms.uFocus.value = P.focus;
      this.cocUniforms.uFocusRange.value = P.focusRange;
      this.cocUniforms.uNearK.value = P.nearK;
      this.cocUniforms.uFarK.value = P.farK;
      this.cocUniforms.uMaxCoc.value = P.maxCoc;

      this.mDofPre.uniforms.tColor.value = hdrSrc.texture;
      this.mDofPre.uniforms.tDepth.value = this.mainRT.depthTexture;
      this.mDofPre.uniforms.uSrcTexel.value.set(1 / this.w, 1 / this.h);
      this.quad.render(r, this.mDofPre, this.dofPreRT);

      this.mDofGather.uniforms.tPre.value = this.dofPreRT.texture;
      this.mDofGather.uniforms.uTexel.value.set(1 / hw, 1 / hh);
      this.mDofGather.uniforms.uMaxCoc.value = P.maxCoc;
      this.quad.render(r, this.mDofGather, this.dofBlurRT);

      this.mDofComposite.uniforms.tColor.value = hdrSrc.texture;
      this.mDofComposite.uniforms.tBlur.value = this.dofBlurRT.texture;
      this.mDofComposite.uniforms.tDepth.value = this.mainRT.depthTexture;
      this.quad.render(r, this.mDofComposite, this.postRT);
      postSrc = this.postRT;
    }

    // 5) Physical Karis Mip-Chain Bloom
    const mips = this.bloomMips;
    let src = postSrc;
    for (let i = 0; i < mips.length; i++) {
      this.mBloomDown.uniforms.tSrc.value = src.texture;
      this.mBloomDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.mBloomDown.uniforms.uKaris.value = i === 0 ? 1 : 0;
      this.quad.render(r, this.mBloomDown, mips[i]);
      src = mips[i];
    }
    for (let i = mips.length - 1; i > 0; i--) {
      this.mBloomUp.uniforms.tSrc.value = mips[i].texture;
      this.mBloomUp.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
      this.quad.render(r, this.mBloomUp, mips[i - 1]);
    }

    // 6) Final ACES Filmic Grade + Split-Tone + Vignette + Grain
    const fu = this.mFinal.uniforms;
    fu.tColor.value = postSrc.texture;
    fu.tBloom.value = mips[0].texture;
    fu.uExposure.value = P.debugLight ? 1.55 : P.exposure;
    this.quad.render(r, this.mFinal, null);
  }

  dispose() {
    this._disposeTargets();
    this.noise3D.dispose();
    this.dummyTex.dispose();
    this.quad.dispose();
    [this.mCopy, this.mAniso, this.mDepthDown, this.mFog, this.mBilateral, this.mFogComposite,
      this.mDofPre, this.mDofGather, this.mDofComposite, this.mBloomDown, this.mBloomUp, this.mFinal]
      .forEach(m => m?.dispose());
  }
}

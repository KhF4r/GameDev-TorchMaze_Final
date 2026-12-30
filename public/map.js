// Interactive Dynamic Map & ZZZ-Style Circular Minimap Renderer
// Supports:
// - 100% dynamic tile/door/terminal/pickup/clue/enemy rendering from live WASM state
// - Smooth player tracking, movement direction indicator, and wall-clipped flashlight cone
// - Distinct custom vector icons for every entity type
// - Circular ZZZ-inspired minimap + centered <50% hold-to-show big map
// - Automatic semi-transparency when Kroyte is behind the Map UI

const TILE_FLOOR = 0;
const TILE_WALL = 1;
const TILE_DOOR = 2;
const TILE_GRATE = 3;
const TILE_ELEVATOR = 4;
const TILE_TERMINAL = 5;
const TILE_CREST = 6;

function createHatchPattern(ctx, bg, lineColor, spacing = 6) {
  const c = document.createElement('canvas');
  c.width = spacing;
  c.height = spacing;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, spacing, spacing);
  g.strokeStyle = lineColor;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, spacing);
  g.lineTo(spacing, 0);
  g.moveTo(-spacing, spacing);
  g.lineTo(spacing, -spacing);
  g.moveTo(0, spacing * 2);
  g.lineTo(spacing * 2, 0);
  g.stroke();
  return ctx.createPattern(c, 'repeat');
}

function buildLockedDoorSet(doors) {
  const set = new Set();
  if (!doors) return set;
  for (const d of doors) {
    if (d.locked) set.add(`${d.tx},${d.ty}`);
  }
  return set;
}

function isOpaqueTile(mapState, lockedDoors, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= mapState.width || ty >= mapState.height) return true;
  const t = mapState.tiles[ty * mapState.width + tx];
  if (t === TILE_WALL || t === TILE_TERMINAL) return true;
  if (t === TILE_DOOR && lockedDoors.has(`${tx},${ty}`)) return true;
  return false;
}

function isWallTile(mapState, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= mapState.width || ty >= mapState.height) return true;
  return mapState.tiles[ty * mapState.width + tx] === TILE_WALL;
}

function castRay(mapState, lockedDoors, ox, oy, angle, maxDist) {
  const ts = mapState.tile_size || 16;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let dist = 3;
  const step = 2.5;
  while (dist < maxDist) {
    const wx = ox + dx * dist;
    const wy = oy + dy * dist;
    const tx = Math.floor(wx / ts);
    const ty = Math.floor(wy / ts);
    if (isOpaqueTile(mapState, lockedDoors, tx, ty)) {
      return Math.min(maxDist, dist + 2.5);
    }
    dist += step;
  }
  return maxDist;
}

export class InteractiveMapRenderer {
  constructor({
    gameShell,
    minimapWrap,
    minimapCanvas,
    minimapLocked,
    minimapKeyBadge,
    bigMapPanel,
    bigMapCanvas,
    bigMapTitle,
    bigMapStats,
  }) {
    this.gameShell = gameShell;
    this.minimapWrap = minimapWrap;
    this.minimapCanvas = minimapCanvas;
    this.minimapLocked = minimapLocked;
    this.minimapKeyBadge = minimapKeyBadge;
    this.bigMapPanel = bigMapPanel;
    this.bigMapCanvas = bigMapCanvas;
    this.bigMapTitle = bigMapTitle;
    this.bigMapStats = bigMapStats;

    this.miniCtx = minimapCanvas.getContext('2d');
    this.bigCtx = bigMapCanvas.getContext('2d');
    this.miniHatch = createHatchPattern(this.miniCtx, '#0b0e15', 'rgba(130, 152, 184, 0.08)', 7);
    this.bigHatch = createHatchPattern(this.bigCtx, '#0a0e16', 'rgba(130, 152, 184, 0.07)', 8);

    this.bigMapHeld = false;
    this.lastHasMap = false;
    this.noMapPulseTimer = null;
  }

  setBigMapHeld(held) {
    if (held && !this.lastHasMap) {
      this.bigMapHeld = false;
      this.triggerNoMapPulse();
      return false;
    }
    this.bigMapHeld = Boolean(held);
    this.updateVisibilityClasses();
    return this.bigMapHeld;
  }

  triggerNoMapPulse() {
    if (!this.minimapWrap) return;
    this.minimapWrap.classList.remove('no-map-pulse');
    void this.minimapWrap.offsetWidth;
    this.minimapWrap.classList.add('no-map-pulse');
    clearTimeout(this.noMapPulseTimer);
    this.noMapPulseTimer = setTimeout(() => {
      this.minimapWrap.classList.remove('no-map-pulse');
    }, 520);
  }

  updateVisibilityClasses() {
    const showBig = this.bigMapHeld && this.lastHasMap;
    this.bigMapPanel.classList.toggle('open', showBig);
    this.minimapWrap.classList.toggle('big-open', showBig);
    if (this.minimapKeyBadge) {
      this.minimapKeyBadge.classList.toggle('locked', !this.lastHasMap);
      this.minimapKeyBadge.classList.toggle('active', showBig);
    }
  }

  syncCanvasSize(canvas) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 4 || h < 4) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { w, h, dpr };
  }

  updateKroyteOverlap(mapState) {
    if (!this.gameShell || !mapState?.player) return;
    const shellRect = this.gameShell.getBoundingClientRect();
    if (shellRect.width <= 0 || shellRect.height <= 0) return;

    const kx = shellRect.left + (mapState.player.screen_x / 320) * shellRect.width;
    const ky = shellRect.top + (mapState.player.screen_y / 180) * shellRect.height;

    // 1. Circular hit-test against Minimap (generous padding for Kroyte sprite)
    const miniRect = this.minimapWrap.getBoundingClientRect();
    const mcx = miniRect.left + miniRect.width * 0.5;
    const mcy = miniRect.top + miniRect.height * 0.5;
    const mr = Math.max(miniRect.width, miniRect.height) * 0.5 + 26;
    const underMini = Math.hypot(kx - mcx, ky - mcy) <= mr;
    this.minimapWrap.classList.toggle('kroyte-under', underMini);

    // 2. Rectangular hit-test against Big Map when open
    if (this.bigMapHeld && this.lastHasMap) {
      const bigRect = this.bigMapPanel.getBoundingClientRect();
      const pad = 22;
      const underBig =
        kx >= bigRect.left - pad &&
        kx <= bigRect.right + pad &&
        ky >= bigRect.top - pad &&
        ky <= bigRect.bottom + pad;
      this.bigMapPanel.classList.toggle('kroyte-under', underBig);
    } else {
      this.bigMapPanel.classList.remove('kroyte-under');
    }
  }

  render(mapState, nowMs) {
    if (!mapState) return;
    const isExplore = mapState.mode === 0;
    this.minimapWrap.classList.toggle('hidden', !isExplore);

    if (!isExplore) {
      if (this.bigMapHeld) {
        this.bigMapHeld = false;
      }
      this.bigMapPanel.classList.remove('open');
      return;
    }

    const hasMap = Boolean(mapState.has_map);
    this.lastHasMap = hasMap;
    if (!hasMap && this.bigMapHeld) {
      this.bigMapHeld = false;
    }

    this.minimapLocked.classList.toggle('hidden', hasMap);
    this.minimapCanvas.classList.toggle('hidden', !hasMap);
    this.updateVisibilityClasses();
    this.updateKroyteOverlap(mapState);

    if (!hasMap) return;

    const lockedDoors = buildLockedDoorSet(mapState.doors);
    if (this.bigMapHeld) {
      this.renderBigMap(mapState, lockedDoors, nowMs);
    } else {
      this.renderMiniMap(mapState, lockedDoors, nowMs);
    }
  }

  renderMiniMap(mapState, lockedDoors, nowMs) {
    const dim = this.syncCanvasSize(this.minimapCanvas);
    if (!dim) return;
    const { w, h, dpr } = dim;
    const ctx = this.miniCtx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(w, h) * 0.5;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Clip to circular radar disc
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
    ctx.clip();

    // ZZZ dark carbon background
    ctx.fillStyle = this.miniHatch || '#0b0e15';
    ctx.fillRect(0, 0, w, h);

    // Scale: ~11.5 tiles across diameter so corridors & markers are crisp and readable
    const ts = mapState.tile_size || 16;
    const scale = (radius * 2) / (11.5 * ts);
    const ox = cx - mapState.player.x * scale;
    const oy = cy - mapState.player.y * scale;

    this.drawWorldLayer(ctx, mapState, lockedDoors, ox, oy, scale, nowMs, false);

    // Subtle radar range ring & inner vignette
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.54, 0, Math.PI * 2);
    ctx.stroke();

    const vig = ctx.createRadialGradient(cx, cy, radius * 0.62, cx, cy, radius);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(3, 5, 10, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }

  renderBigMap(mapState, lockedDoors, nowMs) {
    if (this.bigMapTitle) {
      this.bigMapTitle.textContent = mapState.level_name || `SL-${mapState.level}`;
    }
    if (this.bigMapStats) {
      const remItems = (mapState.pickups?.length || 0) + (mapState.clues?.length || 0);
      const remEnemies = mapState.enemies?.length || 0;
      const solvedTerms = (mapState.terminals || []).filter(t => t.solved).length;
      const totalTerms = mapState.terminals?.length || 0;
      this.bigMapStats.textContent =
        `Terminal ${solvedTerms}/${totalTerms} · Item ${remItems} · Musuh ${remEnemies}`;
    }

    const dim = this.syncCanvasSize(this.bigMapCanvas);
    if (!dim) return;
    const { w, h, dpr } = dim;
    const ctx = this.bigCtx;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // ZZZ dark carbon background
    ctx.fillStyle = this.bigHatch || '#0a0e16';
    ctx.fillRect(0, 0, w, h);

    const ts = mapState.tile_size || 16;
    const worldW = mapState.width * ts;
    const worldH = mapState.height * ts;
    const pad = 10;
    const scale = Math.min((w - pad * 2) / worldW, (h - pad * 2) / worldH);
    const ox = (w - worldW * scale) * 0.5;
    const oy = (h - worldH * scale) * 0.5;

    // Outer map border glow
    ctx.strokeStyle = 'rgba(103, 216, 240, 0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 2, oy - 2, worldW * scale + 4, worldH * scale + 4);

    this.drawWorldLayer(ctx, mapState, lockedDoors, ox, oy, scale, nowMs, true);
    ctx.restore();
  }

  drawWorldLayer(ctx, mapState, lockedDoors, ox, oy, scale, nowMs, isBig) {
    const ts = mapState.tile_size || 16;
    const tilePx = ts * scale;
    const w = mapState.width;
    const h = mapState.height;
    const tiles = mapState.tiles;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);

    // 1. Walkable corridors & special tiles
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = tiles[ty * w + tx];
        if (t === TILE_WALL) continue;
        const x = ox + tx * tilePx;
        const y = oy + ty * tilePx;

        // Corridor floor fill
        ctx.fillStyle = t === TILE_GRATE ? '#263140' : '#1d2431';
        ctx.fillRect(x, y, tilePx + 0.4, tilePx + 0.4);

        // Subtle tile micro-grid
        ctx.strokeStyle = 'rgba(160, 185, 220, 0.05)';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(x, y, tilePx, tilePx);

        // Grate hatching
        if (t === TILE_GRATE) {
          ctx.strokeStyle = 'rgba(148, 174, 206, 0.36)';
          ctx.lineWidth = Math.max(0.8, tilePx * 0.07);
          ctx.beginPath();
          for (let i = 1; i <= 3; i++) {
            const gx = x + (tilePx * i) / 4;
            ctx.moveTo(gx, y + 1.5);
            ctx.lineTo(gx, y + tilePx - 1.5);
          }
          ctx.stroke();
        }
      }
    }

    // 2. Crisp architectural corridor outlines ("garis lorong") where corridor meets wall
    ctx.strokeStyle = isBig ? '#7e93b0' : '#96adc9';
    ctx.lineWidth = isBig ? 1.5 : 1.9;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (tiles[ty * w + tx] === TILE_WALL) continue;
        const x = ox + tx * tilePx;
        const y = oy + ty * tilePx;
        if (isWallTile(mapState, tx, ty - 1)) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + tilePx, y);
        }
        if (isWallTile(mapState, tx, ty + 1)) {
          ctx.moveTo(x, y + tilePx);
          ctx.lineTo(x + tilePx, y + tilePx);
        }
        if (isWallTile(mapState, tx - 1, ty)) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + tilePx);
        }
        if (isWallTile(mapState, tx + 1, ty)) {
          ctx.moveTo(x + tilePx, y);
          ctx.lineTo(x + tilePx, y + tilePx);
        }
      }
    }
    ctx.stroke();

    // 3. Doors (locked red barrier vs unlocked green threshold)
    for (const d of mapState.doors || []) {
      const x = ox + d.tx * tilePx;
      const y = oy + d.ty * tilePx;
      if (d.locked) {
        ctx.fillStyle = 'rgba(239, 91, 103, 0.32)';
        ctx.fillRect(x, y, tilePx, tilePx);
        ctx.fillStyle = '#ef5b67';
        ctx.fillRect(x + 1, y + tilePx * 0.34, tilePx - 2, tilePx * 0.32);
        ctx.fillStyle = '#ffd6db';
        ctx.beginPath();
        ctx.arc(x + tilePx * 0.5, y + tilePx * 0.5, Math.max(1.6, tilePx * 0.14), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#6be89c';
        ctx.fillRect(x, y + tilePx * 0.25, Math.max(2, tilePx * 0.18), tilePx * 0.5);
        ctx.fillRect(x + tilePx - Math.max(2, tilePx * 0.18), y + tilePx * 0.25, Math.max(2, tilePx * 0.18), tilePx * 0.5);
      }
    }

    // 4. Elevator & Crest tile markers
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = tiles[ty * w + tx];
        const cx = ox + (tx + 0.5) * tilePx;
        const cy = oy + (ty + 0.5) * tilePx;
        if (t === TILE_ELEVATOR) {
          this.drawElevatorMarker(ctx, cx, cy, tilePx, isBig);
        } else if (t === TILE_CREST) {
          this.drawCrestMarker(ctx, cx, cy, tilePx, pulse, isBig);
        }
      }
    }

    // 5. Terminals
    for (const tm of mapState.terminals || []) {
      const cx = ox + (tm.tx + 0.5) * tilePx;
      const cy = oy + (tm.ty + 0.5) * tilePx;
      this.drawTerminalMarker(ctx, cx, cy, tilePx, tm.code, tm.solved, pulse, isBig);
    }

    // 6. Flashlight Cone (raycasted against live walls/doors so light stops at walls!)
    this.drawFlashlightCone(ctx, mapState, lockedDoors, ox, oy, scale);

    // 7. Pickups (distinct icon per item type)
    for (const p of mapState.pickups || []) {
      const cx = ox + (p.tx + 0.5) * tilePx;
      const cy = oy + (p.ty + 0.5) * tilePx;
      this.drawPickupMarker(ctx, cx, cy, tilePx, p.kind, pulse);
    }

    // 8. Dropped Clues
    for (const cl of mapState.clues || []) {
      const cx = ox + cl.x * scale;
      const cy = oy + cl.y * scale;
      this.drawClueMarker(ctx, cx, cy, tilePx, pulse);
    }

    // 9. Moving Enemies (live position, facing cone, movement ripple, alert status)
    for (const e of mapState.enemies || []) {
      const ex = ox + e.x * scale;
      const ey = oy + e.y * scale;
      this.drawEnemyMarker(ctx, ex, ey, tilePx, e, pulse, nowMs);
    }

    // 10. Kroyte (Player) — exact position, movement direction & ZZZ amber arrow
    this.drawPlayerMarker(ctx, mapState.player, ox, oy, scale, tilePx, nowMs);
  }

  drawFlashlightCone(ctx, mapState, lockedDoors, ox, oy, scale) {
    const p = mapState.player;
    const px = ox + p.x * scale;
    const py = oy + p.y * scale;
    const coneActive = p.torch_on && p.battery > 0.5;

    if (!coneActive) {
      // Subtle dim emergency radius when flashlight is off or depleted
      const r = 24 * scale;
      const grad = ctx.createRadialGradient(px, py, 1, px, py, r);
      grad.addColorStop(0, 'rgba(255, 214, 110, 0.22)');
      grad.addColorStop(1, 'rgba(255, 214, 110, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const baseAng = Math.atan2(p.torch_dy, p.torch_dx);
    const halfRad = ((p.torch_fov_deg || 66) * 0.5 * Math.PI) / 180;
    const maxRange = p.torch_range || 94;
    const rays = 32;

    const pts = [];
    for (let i = 0; i <= rays; i++) {
      const ang = baseAng - halfRad + (halfRad * 2 * i) / rays;
      const dist = castRay(mapState, lockedDoors, p.x, p.y, ang, maxRange);
      pts.push([
        ox + (p.x + Math.cos(ang) * dist) * scale,
        oy + (p.y + Math.sin(ang) * dist) * scale,
      ]);
    }

    const grad = ctx.createRadialGradient(px, py, 2, px, py, maxRange * scale);
    grad.addColorStop(0, 'rgba(255, 212, 82, 0.62)');
    grad.addColorStop(0.45, 'rgba(246, 178, 42, 0.30)');
    grad.addColorStop(1, 'rgba(242, 154, 28, 0.03)');

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle crisp edge rays for directional clarity
    ctx.strokeStyle = 'rgba(255, 224, 120, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(pts[0][0], pts[0][1]);
    ctx.moveTo(px, py);
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    ctx.stroke();
    ctx.restore();
  }

  drawElevatorMarker(ctx, cx, cy, tilePx, isBig) {
    const s = Math.max(4.5, tilePx * 0.42);
    ctx.save();
    ctx.fillStyle = 'rgba(242, 201, 76, 0.24)';
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 1.4;
    ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
    ctx.strokeRect(cx - s, cy - s, s * 2, s * 2);
    // Double up/down triangles inside lift pad
    ctx.fillStyle = '#ffe580';
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.65);
    ctx.lineTo(cx - s * 0.48, cy - s * 0.12);
    ctx.lineTo(cx + s * 0.48, cy - s * 0.12);
    ctx.closePath();
    ctx.moveTo(cx, cy + s * 0.65);
    ctx.lineTo(cx - s * 0.48, cy + s * 0.12);
    ctx.lineTo(cx + s * 0.48, cy + s * 0.12);
    ctx.closePath();
    ctx.fill();

    if (isBig) {
      ctx.font = '700 8px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f6d86b';
      ctx.fillText('LIFT', cx, cy + s + 8);
    }
    ctx.restore();
  }

  drawCrestMarker(ctx, cx, cy, tilePx, pulse, isBig) {
    const r = Math.max(4.2, tilePx * 0.36);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 143, 171, ${0.35 + pulse * 0.5})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2 + pulse * 2.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ff8fab';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0f5';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    if (isBig) {
      ctx.font = '700 8px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffb3c6';
      ctx.fillText('CREST', cx, cy + r + 9);
    }
    ctx.restore();
  }

  drawTerminalMarker(ctx, cx, cy, tilePx, code, solved, pulse, isBig) {
    const r = Math.max(4.2, tilePx * 0.38);
    ctx.save();
    if (!solved) {
      ctx.strokeStyle = `rgba(103, 216, 240, ${0.28 + pulse * 0.45})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1.5 + pulse * 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Diamond terminal badge
    ctx.fillStyle = solved ? '#246b47' : '#113c54';
    ctx.strokeStyle = solved ? '#6be89c' : '#67d8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner status glyph
    ctx.fillStyle = solved ? '#a7f3c5' : '#ccf6ff';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.5, r * 0.3), 0, Math.PI * 2);
    ctx.fill();

    if (isBig && code) {
      ctx.font = '700 8px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = solved ? '#6be89c' : '#9be8fb';
      ctx.fillText(code, cx, cy - r - 3);
    }
    ctx.restore();
  }

  drawPickupMarker(ctx, cx, cy, tilePx, kind, pulse) {
    const r = Math.max(3.2, tilePx * 0.28);
    ctx.save();
    switch (kind) {
      case 'battery': {
        // Yellow battery cell with top nub
        ctx.fillStyle = '#18202c';
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 1.3;
        ctx.fillRect(cx - r * 0.65, cy - r * 0.85, r * 1.3, r * 1.7);
        ctx.strokeRect(cx - r * 0.65, cy - r * 0.85, r * 1.3, r * 1.7);
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(cx - r * 0.3, cy - r * 1.12, r * 0.6, r * 0.28);
        ctx.fillRect(cx - r * 0.4, cy - r * 0.4, r * 0.8, r * 1.0);
        break;
      }
      case 'melee': {
        // Silver-amber diagonal pipe wrench
        ctx.strokeStyle = '#090c12';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.85, cy + r * 0.85);
        ctx.lineTo(cx + r * 0.85, cy - r * 0.85);
        ctx.stroke();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.85, cy + r * 0.85);
        ctx.lineTo(cx + r * 0.85, cy - r * 0.85);
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(cx + r * 0.75, cy - r * 0.75, r * 0.36, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'handgun': {
        // Glowing orange-gold weapon star
        ctx.fillStyle = '#fb923c';
        ctx.strokeStyle = '#111622';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.rect(cx - r, cy - r * 0.55, r * 2, r * 0.75);
        ctx.rect(cx - r, cy + r * 0.1, r * 0.75, r * 0.85);
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'ammo': {
        // Brass twin-shell bars
        ctx.fillStyle = '#d8a64c';
        ctx.strokeStyle = '#111622';
        ctx.lineWidth = 1;
        ctx.fillRect(cx - r * 0.8, cy - r * 0.7, r * 0.65, r * 1.45);
        ctx.fillRect(cx + r * 0.15, cy - r * 0.7, r * 0.65, r * 1.45);
        ctx.fillStyle = '#fff0b3';
        ctx.fillRect(cx - r * 0.8, cy - r * 0.7, r * 0.65, r * 0.35);
        ctx.fillRect(cx + r * 0.15, cy - r * 0.7, r * 0.65, r * 0.35);
        break;
      }
      case 'medkit': {
        // Crisp white box with red medical cross
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#111622';
        ctx.lineWidth = 1.1;
        ctx.fillRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
        ctx.strokeRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cx - r * 0.25, cy - r * 0.68, r * 0.5, r * 1.36);
        ctx.fillRect(cx - r * 0.68, cy - r * 0.25, r * 1.36, r * 0.5);
        break;
      }
      case 'audio_log': {
        // Glowing violet audio tape
        ctx.fillStyle = '#c084fc';
        ctx.strokeStyle = '#1b1029';
        ctx.lineWidth = 1.2;
        ctx.fillRect(cx - r * 1.0, cy - r * 0.72, r * 2.0, r * 1.44);
        ctx.strokeRect(cx - r * 1.0, cy - r * 0.72, r * 2.0, r * 1.44);
        ctx.fillStyle = '#1b1029';
        ctx.beginPath();
        ctx.arc(cx - r * 0.42, cy, r * 0.26, 0, Math.PI * 2);
        ctx.arc(cx + r * 0.42, cy, r * 0.26, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'map': {
        ctx.fillStyle = `rgba(103, 216, 240, ${0.7 + pulse * 0.3})`;
        ctx.fillRect(cx - r, cy - r * 0.8, r * 2, r * 1.6);
        break;
      }
      default: {
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawClueMarker(ctx, cx, cy, tilePx, pulse) {
    const r = Math.max(3.6, tilePx * 0.32);
    ctx.save();
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.35 + pulse * 0.55})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5 + pulse * 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#18150b';
    ctx.lineWidth = 1.1;
    ctx.fillRect(cx - r * 0.7, cy - r * 0.88, r * 1.4, r * 1.76);
    ctx.strokeRect(cx - r * 0.7, cy - r * 0.88, r * 1.4, r * 1.76);
    ctx.fillStyle = '#18150b';
    ctx.fillRect(cx - r * 0.42, cy - r * 0.4, r * 0.84, r * 0.22);
    ctx.fillRect(cx - r * 0.42, cy + r * 0.08, r * 0.62, r * 0.22);
    ctx.restore();
  }

  drawEnemyMarker(ctx, ex, ey, tilePx, enemy, pulse, nowMs) {
    const isBoss = enemy.kind === 6;
    const r = Math.max(isBoss ? 5.2 : 4.0, tilePx * (isBoss ? 0.42 : 0.33));
    const ang = Math.atan2(enemy.dy || 0, enemy.dx || 1);
    const alert = enemy.alert || 0; // 0=Patrol, 1=Warning, 2=Chase, 3=Search

    ctx.save();

    // 1. Subtle enemy vision cone
    const fovR = tilePx * (isBoss ? 2.6 : 2.0);
    const fovHalf = 0.46;
    const coneColor =
      alert === 2
        ? 'rgba(255, 68, 84, 0.36)'
        : alert === 1 || alert === 3
          ? 'rgba(255, 190, 62, 0.30)'
          : 'rgba(239, 68, 68, 0.17)';
    ctx.fillStyle = coneColor;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.arc(ex, ey, fovR, ang - fovHalf, ang + fovHalf);
    ctx.closePath();
    ctx.fill();

    // 2. Moving ripple indicator for patrolling / chasing enemies
    if (enemy.moving) {
      const ripple = (nowMs * 0.0018) % 1;
      ctx.strokeStyle =
        alert === 2
          ? `rgba(255, 72, 88, ${(1 - ripple) * 0.78})`
          : `rgba(239, 68, 68, ${(1 - ripple) * 0.5})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ex, ey, r + ripple * (r * 1.3), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Directional hostile chevron / boss diamond
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.fillStyle = alert === 2 ? '#ff3b4e' : alert === 1 ? '#f59e0b' : '#ef4444';
    ctx.strokeStyle = '#090c12';
    ctx.lineWidth = 1.5;

    if (isBoss) {
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0);
      ctx.lineTo(0, -r * 0.95);
      ctx.lineTo(-r * 0.95, 0);
      ctx.lineTo(0, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe4e6';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(r * 1.15, 0);
      ctx.lineTo(-r * 0.85, -r * 0.78);
      ctx.lineTo(-r * 0.45, 0);
      ctx.lineTo(-r * 0.85, r * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // 4. Alert glyph (! / ?)
    if (alert > 0) {
      ctx.save();
      ctx.font = '900 9px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = alert === 2 ? '#ff4d5e' : '#ffd166';
      ctx.fillText(alert === 2 ? '!' : '?', ex, ey - r - 2 - (alert === 2 ? pulse * 1.5 : 0));
      ctx.restore();
    }
  }

  drawPlayerMarker(ctx, player, ox, oy, scale, tilePx, nowMs) {
    const px = ox + player.x * scale;
    const py = oy + player.y * scale;
    const speed = Math.hypot(player.vx || 0, player.vy || 0);
    const isMoving = speed > 0.04;
    const moveAng = Math.atan2(player.move_dy || 0, player.move_dx || 1);
    const torchAng = Math.atan2(player.torch_dy || 0, player.torch_dx || 1);

    // Arrow shows movement direction while moving, and aligns smoothly with facing/torch when standing
    const arrowAng = isMoving ? moveAng : torchAng;
    const r = Math.max(4.6, tilePx * 0.38);

    ctx.save();

    // If moving, draw crisp cyan-white movement chevron ahead of Kroyte so movement direction is unmistakable even while mouse-aiming elsewhere!
    if (isMoving) {
      const bob = Math.sin(nowMs * 0.015) * 1.1;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(moveAng);
      ctx.strokeStyle = 'rgba(103, 216, 240, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(r * 1.2 + bob, -r * 0.55);
      ctx.lineTo(r * 1.78 + bob, 0);
      ctx.lineTo(r * 1.2 + bob, r * 0.55);
      ctx.stroke();
      ctx.restore();
    }

    // ZZZ-style warm amber directional arrow with thick dark rim
    ctx.translate(px, py);
    ctx.rotate(arrowAng);

    // Soft warm glow under player arrow
    ctx.fillStyle = 'rgba(255, 179, 36, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2);
    ctx.fill();

    // Rounded ZZZ amber pointer
    const grad = ctx.createLinearGradient(-r, 0, r * 1.25, 0);
    grad.addColorStop(0, '#f59e0b');
    grad.addColorStop(1, '#fde047');

    ctx.fillStyle = grad;
    ctx.strokeStyle = '#090c12';
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.78, -r * 0.82);
    ctx.lineTo(-r * 0.36, 0);
    ctx.lineTo(-r * 0.78, r * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crisp white center glint
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(r * 0.15, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

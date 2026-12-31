// Sprite HD Kroyte (mode labirin): memakai piksel NATIVE dari sprite sheet (tanpa diperkecil/kuantisasi).
// Lapisan 'badan' digambar normal, lapisan 'glow' (cahaya senter) digambar ADITIF.
// Dipakai oleh lapisan 2D (overlay di atas canvas game) dan bisa dipakai ulang oleh renderer HD-2D.
const REF_H = 126;        // tinggi badan Kroyte di sprite sheet (px) -> dasar skala
const FOOT_DY = 7;        // kaki berada 7 px (logis) di bawah titik tengah pemain
const BREATH = 0.012;     // amplitudo "napas" saat idle

export class KroyteHD {
  constructor() {
    this.ready = false; this.t = 0; this.facing = 'down'; this.turn = null;
    this.dust = []; this.lastPuff = 0; this.v = null; this.runT = 0;
  }
  async load(base = './assets/sprites/kroyte_hd/') {
    const meta = await (await fetch(base + 'kroyte_hd.json')).json();
    const img = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + src; });
    [this.body, this.glow] = await Promise.all([img(meta.image_body), img(meta.image_glow)]);
    this.A = meta.animations; this.idlePick = meta.idle_pick; this.ready = true;
    return this;
  }
  static dirOf(fx, fy, prev) {
    const ax = Math.abs(fx), ay = Math.abs(fy);
    const cand = ax >= ay ? (fx >= 0 ? 'right' : 'left') : (fy >= 0 ? 'down' : 'up');
    if (!prev || cand === prev) return cand;
    // histeresis diagonal: tetap di arah sebelumnya selama tandanya sama DAN sumbunya masih dominan (toleransi 25%)
    const same = prev === 'right' ? fx > 0 : prev === 'left' ? fx < 0 : prev === 'down' ? fy > 0 : fy < 0;
    const dominant = (prev === 'left' || prev === 'right') ? ax * 1.25 >= ay : ay * 1.25 >= ax;
    return (same && dominant) ? prev : cand;
  }
  update(dt, v) {
    if (!this.ready || !v) return;
    this.v = v; this.t += dt;
    const want = KroyteHD.dirOf(v.face[0], v.face[1], this.facing);
    if (v.moving) {
      this.turn = null; this.facing = want; this.runT += dt;
      if (dt > 0 && this.t - this.lastPuff > 0.17) {            // debu langkah
        this.lastPuff = this.t;
        const back = v.moving ? [-Math.sign(v.vx) * 3, -Math.sign(v.vy) * 2] : [0, 0];
        this.dust.push({ x: v.x + back[0], y: v.y + FOOT_DY + back[1], age: 0, life: 0.42, big: Math.random() < .3 });
      }
    } else {
      this.runT = 0;
      if (!this.turn && want !== this.facing) {       // putar badan di tempat memakai animasi putar dari sheet
        const key = this.facing + '>' + want;
        const clips = { 'right>left': ['turn_right_to_left', 1], 'left>right': ['turn_left_to_right', 1], 'down>up': ['turn_down_to_up', 1], 'up>down': ['turn_down_to_up', -1] };
        if (clips[key]) this.turn = { clip: clips[key][0], dir: clips[key][1], t: 0, to: want };
        else this.facing = want;
      }
      if (this.turn) {
        this.turn.t += dt;
        const A = this.A[this.turn.clip], n = A.frames.length;
        if (this.turn.t * A.fps >= n) { this.facing = this.turn.to; this.turn = null; }
      }
    }
    for (const d of this.dust) d.age += dt;
    this.dust = this.dust.filter(d => d.age < d.life);
  }
  // pilih (klip, indeks frame, cermin?)
  pick() {
    const A = this.A, f = this.facing;
    if (this.v.moving) {
      const a = A['run_' + f], n = a.frames.length;
      return { name: 'run_' + f, i: Math.floor(this.runT * a.fps) % n, flip: false };
    }
    if (this.turn) {
      const a = A[this.turn.clip], n = a.frames.length;
      let i = Math.min(n - 1, Math.floor(this.turn.t * a.fps));
      if (this.turn.dir < 0) i = n - 1 - i;
      return { name: this.turn.clip, i, flip: false };
    }
    if (f === 'right' || f === 'left') {
      const a = A.idle; return { name: 'idle', i: Math.floor(this.t * a.fps) % a.frames.length, flip: f === 'left' };
    }
    const ip = this.idlePick[f];                          // berdiri tegak: tampak depan (bawah) / belakang (atas)
    return { name: ip[0], i: ip[1], flip: false };
  }
  // sx, sy = posisi layar logis (320x180) titik tengah pemain; k = piksel kanvas per piksel logis; hLogis = tinggi karakter (px logis)
  draw(ctx, k, hLogis, camX, camY) {
    if (!this.ready || !this.v) return;
    const v = this.v, s = (hLogis * k) / REF_H;
    const fx = v.sx * k, fy = (v.sy + FOOT_DY) * k;
    // bayangan
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath();
    ctx.ellipse(fx, fy + 1.5 * k, 5.2 * k, 1.9 * k, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    // debu (koordinat dunia -> layar)
    for (const d of this.dust) {
      const a = this.A.dust, p = d.age / d.life, fi = a.frames[Math.min(2, Math.floor(p * 3))];
      const [rx, ry, rw, rh] = fi.rect, ds = s * (d.big ? 0.62 : 0.46);
      ctx.save(); ctx.globalAlpha = (1 - p) * 0.85;
      ctx.drawImage(this.body, rx, ry, rw, rh, (d.x - camX) * k - fi.pivot[0] * ds, (d.y - camY - p * 3) * k - fi.pivot[1] * ds, rw * ds, rh * ds);
      ctx.restore();
    }
    const c = this.pick(), fr = this.A[c.name].frames[c.i], [rx, ry, rw, rh] = fr.rect;
    const breath = (!v.moving && !this.turn) ? 1 + BREATH * Math.sin(this.t * 2.3) : 1;
    ctx.save();
    ctx.translate(fx, fy); ctx.scale((c.flip ? -1 : 1) * s, s * breath);
    ctx.drawImage(this.body, rx, ry, rw, rh, -fr.pivot[0], -fr.pivot[1], rw, rh);
    if (v.torch_on) {                                   // cahaya senter: aditif, ikut menyapu saat senter bergerak
      ctx.globalCompositeOperation = 'lighter';
      let r = 0;
      if (fr.lens) {
        const th = Math.atan2(v.aim[1], v.aim[0]) - Math.atan2(v.face[1], v.face[0]);
        r = 0.7 * Math.max(-0.7, Math.min(0.7, Math.atan2(Math.sin(th), Math.cos(th))));
        if (c.flip) r = -r;
        const lx = fr.lens[0] - fr.pivot[0], ly = fr.lens[1] - fr.pivot[1];
        ctx.translate(lx, ly); ctx.rotate(r); ctx.translate(-lx, -ly);
      }
      ctx.drawImage(this.glow, rx, ry, rw, rh, -fr.pivot[0], -fr.pivot[1], rw, rh);
    }
    ctx.restore();
  }
}

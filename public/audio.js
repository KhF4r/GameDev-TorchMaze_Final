// Web Audio API synthesizer — 100% prosedural (tanpa aset eksternal)
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.drone = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.drone && this.ctx) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 46;
      filter.type = 'lowpass';
      filter.frequency.value = 120;
      gain.gain.value = 0.028;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.drone = { osc, gain };
    }
  }

  playTone(freq, dur, type = 'square', vol = 0.08, slideTo = null) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playNoise(dur, vol = 0.12, cutoff = 1200) {
    if (this.muted || !this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  play(name) {
    if (this.muted || !this.ctx) return;
    switch (name) {
      case 'torch_click':
        this.playTone(900, 0.04, 'square', 0.05, 320);
        break;
      case 'pickup':
        this.playTone(520, 0.08, 'triangle', 0.09, 840);
        break;
      case 'weapon_swap':
        this.playTone(300, 0.06, 'sawtooth', 0.05, 420);
        break;
      case 'alert_warn':
        this.playTone(620, 0.12, 'triangle', 0.09, 540);
        break;
      case 'alert_chase':
        this.playTone(880, 0.18, 'sawtooth', 0.11, 440);
        setTimeout(() => this.playTone(920, 0.18, 'sawtooth', 0.11, 460), 140);
        break;
      case 'combat_start':
        this.playTone(180, 0.25, 'sawtooth', 0.12, 70);
        break;
      case 'melee_swing':
        this.playNoise(0.10, 0.09, 800);
        break;
      case 'melee_heavy':
        this.playNoise(0.16, 0.14, 520);
        this.playTone(160, 0.16, 'sawtooth', 0.08, 70);
        break;
      case 'gunshot':
        this.playNoise(0.14, 0.20, 2600);
        this.playTone(210, 0.10, 'square', 0.11, 55);
        break;
      case 'empty_click':
        this.playTone(1200, 0.03, 'square', 0.05, 800);
        break;
      case 'reload_start':
        this.playTone(360, 0.06, 'square', 0.06, 260);
        break;
      case 'reload_done':
        this.playTone(640, 0.07, 'square', 0.07, 920);
        break;
      case 'enemy_hit':
        this.playNoise(0.08, 0.14, 1500);
        this.playTone(150, 0.09, 'sawtooth', 0.09, 60);
        break;
      case 'player_hurt':
        this.playTone(120, 0.18, 'sawtooth', 0.13, 45);
        break;
      case 'block':
        this.playTone(760, 0.08, 'square', 0.08, 280);
        break;
      case 'dash':
      case 'dodge':
        this.playNoise(0.09, 0.07, 1600);
        break;
      case 'puzzle_ok':
        this.playTone(523, 0.10, 'triangle', 0.10);
        setTimeout(() => this.playTone(659, 0.12, 'triangle', 0.10), 100);
        setTimeout(() => this.playTone(784, 0.18, 'triangle', 0.10), 210);
        break;
      case 'elevator':
        this.playTone(110, 0.38, 'sine', 0.09, 165);
        break;
      case 'audio_log':
        this.playTone(420, 0.06, 'square', 0.07, 180);
        break;
      case 'victory':
        this.playTone(440, 0.12, 'triangle', 0.11);
        setTimeout(() => this.playTone(660, 0.22, 'triangle', 0.11), 130);
        break;
      case 'defeat':
        this.playTone(220, 0.30, 'sawtooth', 0.11, 65);
        break;
    }
  }
}

// 声音：原创的生成式配乐 + 合成音效。
// 全部用 WebAudio 节点搭出来，实时（AudioContext）和离线（OfflineAudioContext，录视频用）走同一套代码，
// 所以成片里的每一声都和画面里的事件逐帧对齐。
//
// 配乐：D 大调、72 BPM、每小节一个和弦的八小节循环。层次：合成弦乐铺底（pad）→ 八音盒琶音 → 低音 + 主旋律 → 高八度碎音。
// 音效：泡泡破裂的「啵」之外还带一个调在 D 大调五声音阶上的小铃音（越大的泡泡音越低），
// 所以无论什么时候破、破多少个，都和配乐在同一个调里 —— 终场一串泡泡依次破裂就是一段下行的铃声。

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const BPM = 72, BEAT = 60 / BPM, BAR = BEAT * 4;

// 每个和弦：低音、铺底的四个音、琶音用的六个音（MIDI 音高）
const CHORDS = [
  { bass: 38, pad: [54, 57, 61, 64], arp: [62, 66, 69, 73, 76, 78] },   // Dmaj9
  { bass: 35, pad: [50, 54, 57, 61], arp: [59, 62, 66, 69, 73, 78] },   // Bm11
  { bass: 43, pad: [54, 57, 59, 62], arp: [55, 62, 66, 69, 71, 74] },   // Gmaj9
  { bass: 33, pad: [52, 55, 59, 62], arp: [57, 62, 64, 67, 71, 76] },   // A9sus
  { bass: 42, pad: [52, 57, 59, 61], arp: [54, 61, 64, 66, 69, 73] },   // F#m11
  { bass: 43, pad: [54, 59, 61, 62], arp: [55, 62, 66, 71, 73, 78] },   // Gmaj7#11
  { bass: 40, pad: [50, 54, 55, 59], arp: [52, 59, 62, 66, 67, 71] },   // Em9
  { bass: 33, pad: [52, 55, 57, 62], arp: [57, 62, 64, 67, 69, 74] },   // A7sus
];
const PATS = [[0, 2, 4, 3, 5, 4, 2, 3], [0, 3, 2, 4, 3, 5, 4, 1], [1, 2, 4, 5, 4, 3, 2, 4], [0, 2, 3, 5, 4, 2, 3, 1]];
// 主旋律：[拍, 音高, 时值(拍)]
const MELODY = [
  [[0, 78, 2], [2.5, 81, 1.5]],
  [[0, 83, 2.5], [3, 78, 1]],
  [[0, 76, 1.5], [1.5, 74, 1], [2.5, 71, 1.5]],
  [[0, 69, 1], [1, 71, 1], [2, 76, 2]],
  [[0, 81, 2.5], [3, 78, 1]],
  [[0, 86, 1.5], [1.5, 83, 1], [2.5, 81, 1.5]],
  [[0, 78, 2], [2, 76, 1], [3, 74, 1]],
  [[0, 76, 3]],
];
// D 大调五声音阶 D5..D7：破裂铃音从这里取
const PENTA = [74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98];

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 混响脉冲响应：指数衰减的噪声，尾巴越来越暗
function makeIR(ctx, secs) {
  const sr = ctx.sampleRate, n = Math.floor(sr * secs), buf = ctx.createBuffer(2, n, sr), pre = Math.floor(sr * 0.018);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch), r = mulberry32(77 + ch * 13);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const tt = (i - pre) / sr;
      const a = Math.min(0.93, 0.35 + tt * 0.22);
      lp += (r() * 2 - 1 - lp) * (1 - a);
      d[i] = lp * Math.exp(-6.9 * tt / (secs * 0.92)) * Math.min(1, (i - pre) / (sr * 0.004));
    }
  }
  return buf;
}
function makeNoise(ctx) {
  const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), r = mulberry32(5);
  for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  return buf;
}

export class AudioEngine {
  // opts: totalBars / finaleBar（离线渲染时已知总长，用来安排起承转合）, music / sfx（音量 0..1）
  constructor(ctx, opts = {}) {
    this.ctx = ctx; const c = ctx;
    this.total = opts.totalBars ?? null;
    this.finale = opts.finaleBar ?? null;
    this.t0 = 0; this.nextBar = 0; this.n = 0; this.recent = [];
    this.external = null;

    this.master = c.createGain(); this.master.gain.value = opts.volume ?? 0.9;
    const lim = c.createDynamicsCompressor();
    // 只当保险用的限幅器：平时基本不动作，免得把铺底压得一呼一吸
    lim.threshold.value = -3; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.15;
    lim.connect(this.master); this.master.connect(c.destination);
    const rev = c.createConvolver(); rev.buffer = makeIR(c, 3.6);
    const revOut = c.createGain(); revOut.gain.value = 0.6; rev.connect(revOut); revOut.connect(lim);
    // k：这一路的基准增益（配乐整体抬一点，让它和音效的峰值差不多齐）
    const bus = (v, k) => {
      const dry = c.createGain(), wet = c.createGain();
      dry.gain.value = v * k; wet.gain.value = v * k; dry.connect(lim); wet.connect(rev);
      return { dry, wet, v, k };
    };
    this.music = bus(opts.music ?? 1, 1.4);
    this.sfx = bus(opts.sfx ?? 1, 1.25);
    this.ext = bus(opts.music ?? 1, 1);
    this.noise = makeNoise(c);

    // 吹气声：一直在响的带通噪声，只开关音量
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 0.8;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    this.blowGain = c.createGain(); this.blowGain.gain.value = 0;
    src.connect(bp); bp.connect(hp); hp.connect(this.blowGain);
    this._out(this.blowGain, 0, this.sfx, 0.15);
    src.start(0);
  }

  setBus(bus, v, t = this.ctx.currentTime) { bus.v = v; bus.dry.gain.setTargetAtTime(v * bus.k, t, 0.08); bus.wet.gain.setTargetAtTime(v * bus.k, t, 0.08); }

  // ------------------------------------------------------------ 基础发声
  _out(node, pan, bus, send) {
    const c = this.ctx, p = c.createStereoPanner();
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    node.connect(p); p.connect(bus.dry);
    if (send > 0) { const s = c.createGain(); s.gain.value = send; p.connect(s); s.connect(bus.wet); }
  }
  _osc(type, f, t, end, dest, detune = 0) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
    o.connect(dest); o.start(t); o.stop(end);
    return o;
  }
  _noise(t, dur, dest) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    s.connect(dest); s.start(t, hash(t * 7.3 + this.n) * 1.5); s.stop(t + dur);
    return s;
  }
  _pluck(t, a, peak, dur) {
    const g = this.ctx.createGain();
    g.gain.value = 0;      // 包络开始之前必须是 0，否则早一点启动的声源会满音量漏出来
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setTargetAtTime(0, t + a, dur / 4.6);
    return g;
  }

  // 八音盒 / 钢片琴：基音 + 快速衰减的二倍音 + 一下金属敲击声
  bell(t, midi, vel, dur, pan, bus, send = 0.35, bright = 1) {
    const c = this.ctx, f = mtof(midi), end = t + dur * 1.5 + 0.1;
    const g = this._pluck(t, 0.004, vel, dur);
    this._osc('sine', f, t, end, g);
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.32 * bright, t); g2.gain.setTargetAtTime(0, t, dur / 13);
    this._osc('sine', f * 2.003, t, end, g2); g2.connect(g);
    const g3 = c.createGain(); g3.gain.setValueAtTime(0.13 * bright, t); g3.gain.setTargetAtTime(0, t, 0.03);
    this._osc('sine', Math.min(f * 4.1, 15000), t, t + 0.3, g3); g3.connect(g);
    this._out(g, pan, bus, send);
  }

  // 铺底：两个失谐锯齿波过低通，慢起慢落，滤波随小节一开一合
  pad(t, dur, midi, vel, pan, bright) {
    const c = this.ctx, f = mtof(midi), end = t + dur + 4.5;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(520, t); lp.frequency.linearRampToValueAtTime(900 + 900 * bright, t + dur * 0.55); lp.frequency.linearRampToValueAtTime(600, t + dur + 1.5);
    const g = c.createGain(); g.gain.value = 0;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 1.3); g.gain.setValueAtTime(vel, t + dur); g.gain.setTargetAtTime(0, t + dur, 0.75);
    this._osc('sawtooth', f, t, end, lp, -9); this._osc('sawtooth', f, t, end, lp, 8);
    if (bright > 0.5) { const g2 = c.createGain(); g2.gain.value = 0.35; this._osc('triangle', f * 2, t, end, g2, 4); g2.connect(lp); }
    lp.connect(g);
    this._out(g, pan, this.music, 0.3);
  }

  bass(t, dur, midi, vel) {
    const c = this.ctx, f = mtof(midi), end = t + dur + 1.5;
    const g = c.createGain(); g.gain.value = 0;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.09); g.gain.setValueAtTime(vel, t + dur * 0.85); g.gain.setTargetAtTime(0, t + dur * 0.85, 0.25);
    this._osc('sine', f, t, end, g);
    const g2 = c.createGain(); g2.gain.value = 0.55; this._osc('triangle', f * 2, t, end, g2); g2.connect(g);
    this._out(g, 0, this.music, 0.04);
  }

  // 主旋律：带一点延迟颤音的玻璃音色
  lead(t, midi, vel, dur, pan) {
    const c = this.ctx, f = mtof(midi), end = t + dur * 1.6 + 0.3;
    const g = this._pluck(t, 0.03, vel, dur * 1.3);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const o1 = this._osc('triangle', f, t, end, lp), o2 = this._osc('sine', f, t, end, lp, 7);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.2;
    lg.gain.value = 0; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(7, t + 0.5);
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune); lfo.start(t); lfo.stop(end);
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.2, t); g2.gain.setTargetAtTime(0, t, 0.12);
    this._osc('sine', f * 3, t, t + 0.8, g2); g2.connect(g);
    lp.connect(g);
    this._out(g, pan, this.music, 0.6);
  }

  // ------------------------------------------------------------ 配乐
  _intensity(n) {
    if (this.total != null) {
      const N = this.total, fin = this.finale ?? N - 2;
      if (n >= fin) return 0;
      const a = Math.max(1, Math.round(N * 0.13)), b = Math.max(a + 1, Math.round(N * 0.27)), c = Math.max(b + 1, Math.round(N * 0.55));
      if (N >= 20 && n >= fin - 3) return 1;
      return n < a ? 0 : n < b ? 1 : n < c ? 2 : 3;
    }
    if (n < 4) return 0;
    if (n < 8) return 1;
    const k = (n - 8) % 24;
    return k < 8 ? 2 : k < 16 ? 3 : k < 20 ? 1 : 2;
  }

  scheduleBar(n) {
    const t = this.t0 + n * BAR, I = this._intensity(n), M = this.music;
    const ending = this.total != null && n >= this.total - 2;
    const ch = CHORDS[ending ? 0 : n % 8];
    const bright = I >= 3 ? 1 : I >= 2 ? 0.55 : 0.25;
    ch.pad.forEach((m, i) => this.pad(t, BAR, m, 0.046, (i - 1.5) * 0.35, bright));
    if (I >= 3) this.pad(t, BAR, ch.pad[3] + 12, 0.02, 0.2, 1);
    const E = BEAT / 2;
    if (I === 0) {
      // 引子 / 尾声：只有零星几颗高音
      for (let k = 0; k < 3; k++) {
        const h = hash(n * 31 + k * 7);
        if (h < 0.25) continue;
        const m = ch.arp[Math.floor(hash(n * 13 + k) * 6)] + (h > 0.6 ? 24 : 12);
        this.bell(t + Math.floor(h * 8) * E + k * 0.11, m, 0.075, 2.6, (h - 0.5) * 1.2, M, 0.6, 0.6);
      }
      return;
    }
    const pat = PATS[(n * 3 + (n >> 2)) % PATS.length];
    for (let s = 0; s < 8; s++) {
      if (I === 1 && (s === 1 || s === 5 || s === 7)) continue;
      const j = (hash(n * 17 + s) - 0.5) * 0.012;
      const acc = s === 0 ? 1.25 : s === 4 ? 1.1 : 0.85 + 0.2 * hash(n * 5 + s * 3);
      this.bell(t + s * E + j, ch.arp[pat[s]], (I === 1 ? 0.11 : 0.135) * acc, 1.5, s % 2 ? 0.4 : -0.4, M, 0.4);
      if (I >= 3) this.bell(t + (s + 0.5) * E + j, ch.arp[(pat[s] + 2) % 6] + 12, 0.042, 0.9, s % 2 ? -0.6 : 0.6, M, 0.5, 0.7);
    }
    if (I >= 2) {
      this.bass(t, BAR, ch.bass, 0.06);
      for (const [b, m, d] of MELODY[n % 8]) {
        this.lead(t + b * BEAT, m, 0.155, d * BEAT, 0.12);
        if (I >= 3) this.bell(t + b * BEAT + 0.02, m + 12, 0.04, d * BEAT, -0.25, M, 0.6, 0.5);
      }
    }
  }

  // 实时：提前一点把接下来的小节排好
  start() {
    this.t0 = this.ctx.currentTime + 0.2; this.nextBar = 0;
    const tick = () => { while (this.t0 + this.nextBar * BAR < this.ctx.currentTime + 1.6) this.scheduleBar(this.nextBar++); };
    tick(); this.timer = setInterval(tick, 250);
  }

  // 音乐文件走自己的一路（ext），可以和合成配乐（music）分别开关
  async loadMusic(url) {
    const data = await (await fetch(url)).arrayBuffer();
    this.external = await this.ctx.decodeAudioData(data);
  }
  playExternal(t, offset = 0) {
    const s = this.ctx.createBufferSource(); s.buffer = this.external; s.loop = true;
    const g = this.ctx.createGain(); g.gain.value = 0.7; s.connect(g); g.connect(this.ext.dry); s.start(t, offset);
  }

  // ------------------------------------------------------------ 音效
  // 破裂：膜撕开的一声「啵」+ 细碎的水雾 + 调在五声音阶上的小铃音和几粒碎闪
  pop(t, R, pan, speed = 1, gain = 1) {
    const c = this.ctx, S = this.sfx, n = this.n++;
    const s = Math.max(0, Math.min(1, (R - 4) / 56)), slow = 1 / Math.sqrt(Math.max(0.2, speed));
    // 同一瞬间破很多个时，各自放轻一点
    this.recent = this.recent.filter((x) => t - x < 0.09); this.recent.push(t);
    const vol = gain * (0.3 + 0.7 * Math.sqrt(s)) / (1 + 0.3 * (this.recent.length - 1));
    const d = (0.035 + 0.03 * s) * slow;
    const g = this._pluck(t, 0.0015, 0.42 * vol, 0.09 * slow + d);
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime((1000 - 480 * s) / slow, t); o.frequency.exponentialRampToValueAtTime((250 - 110 * s) / slow, t + d);
    o.connect(g); o.start(t); o.stop(t + 0.5 * slow);
    this._out(g, pan, S, 0.25);
    // 膜撕开的一下
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200;
    const gn = this._pluck(t, 0.001, 0.14 * vol, 0.025 * slow); this._noise(t, 0.15, hp); hp.connect(gn); this._out(gn, pan, S, 0.2);
    // 水雾
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 6500; bp.Q.value = 1.2;
    const gs = this._pluck(t + 0.01, 0.01, 0.09 * vol * (0.4 + s), 0.22 * slow); this._noise(t + 0.01, 0.6 * slow, bp); bp.connect(gs); this._out(gs, pan, S, 0.3);
    // 铃音：越大越低
    const idx = Math.max(0, Math.min(PENTA.length - 1, Math.round((1 - s) * (PENTA.length - 1)) + ((n % 3) - 1)));
    const m = PENTA[idx] - (speed < 0.6 ? 12 : 0);
    this.bell(t + 0.012, m, 0.26 * vol, 1.3 + 1.2 * s, pan, S, 0.55, 0.9);
    const k = s > 0.25 ? 3 : 1;
    for (let i = 0; i < k; i++) {
      const up = PENTA[(idx + 2 + i * 2 + (n % 2)) % PENTA.length] + 12;
      this.bell(t + (0.07 + 0.065 * i + 0.03 * hash(n * 3 + i)) * slow, up, 0.06 * vol, 0.7, pan + (hash(n + i * 9) - 0.5) * 0.7, S, 0.6, 0.5);
    }
  }

  // 蘸水：「咕咚」两声 + 一点水花
  dip(t, pan) {
    const c = this.ctx, S = this.sfx;
    const plop = (tt, f0, f1, d, v) => {
      const g = this._pluck(tt, 0.006, v, d * 1.6);
      const o = c.createOscillator(); o.frequency.setValueAtTime(f0, tt); o.frequency.exponentialRampToValueAtTime(f1, tt + d);
      o.connect(g); o.start(tt); o.stop(tt + d * 4);
      this._out(g, pan, S, 0.3);
    };
    plop(t, 250, 760, 0.085, 0.2); plop(t + 0.075, 430, 1150, 0.06, 0.09);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 0.8;
    const g = this._pluck(t, 0.012, 0.055, 0.2); this._noise(t, 0.5, bp); bp.connect(g); this._out(g, pan, S, 0.3);
  }

  // 泡泡离开工具：往上一滑的「噗噜」
  detach(t, R, pan) {
    const c = this.ctx, s = Math.max(0, Math.min(1, (R - 4) / 56));
    const g = this._pluck(t, 0.008, 0.1 + 0.06 * s, 0.16);
    const o = c.createOscillator(); o.frequency.setValueAtTime(640 - 380 * s, t); o.frequency.exponentialRampToValueAtTime((640 - 380 * s) * 1.6, t + 0.08);
    o.connect(g); o.start(t); o.stop(t + 0.5);
    this._out(g, pan, this.sfx, 0.35);
  }

  // 花洒吹出的每个小泡泡：一粒很轻的高音
  pip(t, R, pan) {
    const n = this.n++, f = 1500 + 1300 * hash(n * 1.7) - R * 40;
    const g = this._pluck(t, 0.003, 0.03, 0.06);
    const o = this.ctx.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.35, t + 0.035);
    o.connect(g); o.start(t); o.stop(t + 0.2);
    this._out(g, pan, this.sfx, 0.4);
  }

  blow(t, on) { this.blowGain.gain.setTargetAtTime(on ? 0.05 : 0, t, on ? 0.07 : 0.1); }

  toolChange(t, pan) { this.bell(t, 86, 0.05, 0.5, pan, this.sfx, 0.4); this.bell(t + 0.07, 93, 0.04, 0.6, pan, this.sfx, 0.4); }

  // 换场景：一串上行的琶音 + 一阵风
  scene(t) {
    const c = this.ctx;
    for (let i = 0; i < 8; i++) this.bell(t + i * 0.07, PENTA[i] + (i > 5 ? 12 : 0), 0.04, 1.4, -0.6 + i * 0.17, this.sfx, 0.6, 0.6);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(4500, t + 1.0);
    const g = c.createGain(); g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.03, t + 0.5); g.gain.linearRampToValueAtTime(0, t + 1.2);
    this._noise(t, 1.3, bp); bp.connect(g); this._out(g, 0, this.sfx, 0.5);
  }

  // 模拟 / 导演发出的事件 → 声音。x 是世界坐标（0..480），用来定左右声像
  handle(e, t) {
    const pan = e.x === undefined ? 0 : (e.x / (this.width || 480) - 0.5) * 1.5;
    switch (e.type) {
      case 'pop': this.pop(t, e.R, pan, e.speed ?? 1, e.gain ?? 1); break;
      case 'dip': this.dip(t, pan); break;
      case 'detach': this.detach(t, e.R, pan); break;
      case 'pip': this.pip(t, e.R, pan); break;
      case 'blow': this.blow(t, e.on); break;
      case 'tool': this.toolChange(t, pan); break;
      case 'scene': this.scene(t); break;
    }
  }
}

// ------------------------------------------------------------ 离线渲染（录视频）
function encodeWav(buf) {
  const n = buf.length, ch = buf.numberOfChannels, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, Math.round(v * 32767), true); o += 2; }
  return out.buffer;
}

// events: [{t, type, ...}]；finaleTime：终场（全部破裂）开始的时间，配乐从那里收成只剩铺底
// musicUrl：用这个音频文件做配乐（从 musicStart 秒处开始放）；不给就用合成配乐
// fade：开头淡入、结尾淡出（要做无缝循环时关掉）；width：画面宽度，定声像用
export async function renderOffline({ duration, events, finaleTime = null, musicUrl = null, musicStart = 0, music = 1, sfx = 1, fade = true, width = 480 }) {
  const sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil(duration * sr), sr);
  const total = Math.ceil(duration / BAR);
  const eng = new AudioEngine(ctx, { totalBars: total, finaleBar: finaleTime == null ? null : Math.round(finaleTime / BAR), music, sfx });
  eng.width = width;
  if (musicUrl) { await eng.loadMusic(musicUrl); eng.playExternal(0, musicStart); }
  // 一次把整段的节点全排进去会很慢：按小节分段，渲染到哪排到哪
  const items = [...events].sort((a, b) => a.t - b.t);
  let ei = 0, nb = 0;
  const fill = (until) => {
    while (!musicUrl && nb < total && nb * BAR < until) eng.scheduleBar(nb++);
    while (ei < items.length && items[ei].t < until) { eng.handle(items[ei], Math.max(0, items[ei].t)); ei++; }
  };
  fill(BAR);
  for (let k = 1; k * BAR < duration; k++) ctx.suspend(k * BAR - 0.3).then(() => { try { fill((k + 1) * BAR); } catch (e) { console.error('audio schedule error', e.message); } ctx.resume(); });
  const v = eng.master.gain.value;
  if (fade) {
    eng.master.gain.setValueAtTime(0, 0); eng.master.gain.linearRampToValueAtTime(v, 0.4);
    eng.master.gain.setValueAtTime(v, Math.max(0.5, duration - 2.6)); eng.master.gain.linearRampToValueAtTime(0, duration - 0.05);
  }
  return encodeWav(await ctx.startRendering());
}

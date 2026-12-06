// 泡泡物理与玩法：蘸泡泡水 → 吹（四种工具）→ 脱离 → 振荡回圆 → 漂浮 → 软碰撞压平 → 破裂。
// 世界坐标 = 低分辨率像素（y 向上），固定步长，带种子随机，可逐帧复现（录视频用）。
import { NREC } from './film.js';
import { TOOLS, JAR_COUNT, JAR_TOP, jarX } from './paint.js';

// 画面的逻辑尺寸。默认 480×270（16:9）；方形版是 480×480（多出来的是上方的天空），要在创建任何东西之前调用 setSize
export let W = 480;
export let H = 270;
export function setSize(w, h = H) { W = w; H = h; }
export const FLOOR = 32;                  // 罐子上沿，泡泡不会沉到搁板里
const TAU = Math.PI * 2;
const HANDLE_LEN = 620;
const MAX_LIVE = 60;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sim {
  constructor(seed = 7, opts = {}) {
    this.rand = mulberry32(seed);
    this.t = 0;
    this.bubbles = [];
    this.parts = [];
    this.order = 0;
    this.attached = null;
    this.tool = 0;
    this.pipeR = 3.5;
    this.pokeR = TOOLS[0].pokeR;
    this.anchor = { x: -110, y: -190 };       // 工具“握持点”，在画面外
    this.tip = { x: 90, y: 80 };
    this.tipV = { x: 0, y: 0 };
    this.pipeDir = { x: 0.7, y: 0.7 };
    this.pipeBase = { x: 0, y: 0 };
    this.autoPop = opts.autoPop ?? true;
    this.calm = opts.calm ?? false;           // 陈列模式：泡泡停在原位轻轻晃
    this.top = opts.top ?? H;                 // 泡泡能飘到的最高处（方形版把最上面一条留给字幕）
    this.loads = new Float32Array(NREC);      // 工具上蘸着的各配方泡泡水
    this.loadTotal = 0;
    this.jarWob = new Float32Array(JAR_COUNT);
    this.dipping = -1;
    this.streamAcc = 0;
    this.events = [];          // 声音事件，由外面每帧取走（不参与模拟，不消耗随机数）
    this.blowing = false;
    this._updatePipe(0, this.tip);
  }

  setTool(k) {
    if (k === this.tool || k < 0 || k >= TOOLS.length) return;
    if (this.attached) this._detach(this.attached);
    this.tool = k;
    this._ev({ type: 'tool', k, x: this.tip.x });
    this.pokeR = TOOLS[k].pokeR;
  }

  _ev(e) { if (this.events.length < 400) this.events.push(e); }

  // 当前蘸到的泡泡水：占比最大的两种配方及第二种的比例
  loadMix() {
    let a = -1, b = -1;
    for (let i = 0; i < NREC; i++) {
      const v = this.loads[i];
      if (v <= 0.004) continue;
      if (a < 0 || v > this.loads[a]) { b = a; a = i; } else if (b < 0 || v > this.loads[b]) b = i;
    }
    if (a < 0) return null;
    if (b < 0) return { rowA: a, rowB: a, mix: 0 };
    return { rowA: a, rowB: b, mix: this.loads[b] / (this.loads[a] + this.loads[b]) };
  }
  _spend(amount) {
    if (this.endless) return;                 // 演示终场：泡泡水用不完，可以一直吹
    if (this.loadTotal <= 0) return;
    const k = Math.max(0, 1 - amount / this.loadTotal);
    let sum = 0;
    for (let i = 0; i < NREC; i++) { this.loads[i] *= k; sum += this.loads[i]; }
    this.loadTotal = sum < 0.012 ? 0 : sum;
    if (!this.loadTotal) this.loads.fill(0);
  }

  _updatePipe(dt, target) {
    const px = this.tip.x, py = this.tip.y;
    const k = dt > 0 ? 1 - Math.exp(-dt * 12) : 1;
    this.tip.x += (target.x - this.tip.x) * k;
    this.tip.y += (target.y - this.tip.y) * k;
    if (dt > 0) { this.tipV.x = (this.tip.x - px) / dt; this.tipV.y = (this.tip.y - py) / dt; }
    const dx = this.tip.x - this.anchor.x, dy = this.tip.y - this.anchor.y;
    const l = Math.hypot(dx, dy) || 1;
    this.pipeDir.x = dx / l; this.pipeDir.y = dy / l;
    this.pipeBase.x = this.tip.x - this.pipeDir.x * HANDLE_LEN;
    this.pipeBase.y = this.tip.y - this.pipeDir.y * HANDLE_LEN;
  }

  addBubble(o = {}) {
    const r = this.rand;
    const b = {
      order: this.order++,
      x: o.x ?? W / 2, y: o.y ?? H / 2, vx: o.vx ?? 0, vy: o.vy ?? 0,
      hx: o.x ?? W / 2, hy: o.y ?? H / 2,
      R: o.R ?? 20,
      ax: 1, ay: 0, s: o.s ?? 0, sv: 0,
      wob: o.wob ?? 0.01, wobPhase: r() * TAU,
      seed: o.seed ?? r(),
      spin: r() * TAU, spinV: (r() - 0.5) * 0.5,
      opd: o.opd ?? 420 + r() * 620,       // 基础膜厚不同 → 同一配方里的主色调也不同
      grav: o.grav ?? 220 + r() * 130,
      turb: o.turb ?? 0.8,
      alpha: 1,
      rowA: o.rowA ?? 0, rowB: o.rowB ?? o.rowA ?? 0, mix: o.mix ?? 0,
      lobe: o.lobe ?? 0, lobeV: 0, lobeN: o.lobeN ?? 5, lobePh: o.lobePh ?? 0,
      neckR: o.neckR ?? 3.2,
      attached: false, neck: 0, grace: 0,
      age: 0, life: o.life ?? 26 + r() * 30,
      pop: null, dents: [], emitAcc: 0,
    };
    this.bubbles.push(b);
    return b;
  }

  byOrder(n) { return this.bubbles.find((b) => b.order === n); }

  // 戳破。px,py 给出时，破洞从朝向相机一侧的对应点开始撕开
  popBubble(b, px, py) {
    if (!b || b.pop) return;
    let dx, dy, dz;
    if (px !== undefined) {
      dx = (px - b.x) / b.R; dy = (py - b.y) / b.R;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.9) { const k = Math.sqrt(0.9 / d2); dx *= k; dy *= k; }
      dz = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
    } else {
      // 自然破裂：从顶部最薄处开始
      const a = (this.rand() - 0.5) * 1.2;
      dx = Math.sin(a) * 0.6; dy = 0.75; dz = 0.5;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    }
    b.pop = { dx, dy, dz, ang: 0, dur: 0.26 * Math.sqrt(b.R / 24) + 0.05 };
    if (this.attached === b) this.attached = null;
    b.attached = false;
    this._ev({ type: 'pop', x: b.x, R: b.R, row: b.rowA });
    this.parts.push(this._spark(b.x + dx * b.R, b.y + dy * b.R, 7, 0.28, 0, b.rowA));
  }

  pokeAt(x, y) {
    let best = null, bd = 1e9;
    for (const b of this.bubbles) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < b.R * 1.05 && d < bd && !b.pop) { best = b; bd = d; }
    }
    if (best) this.popBubble(best, x, y);
    return !!best;
  }

  _spark(x, y, size, life, delay, row = 0) {
    return { kind: 1, x, y, vx: 0, vy: 0, size, life, maxLife: life, delay, u: 0.2 + this.rand() * 0.6, g: 0, drag: 0, row };
  }
  _drop(x, y, vx, vy, row, life) {
    const r = this.rand;
    this.parts.push({ kind: 0, x, y, vx, vy, size: r() < 0.3 ? 2 : 1, life, maxLife: life, delay: 0, u: 0.15 + r() * 0.7, g: 120, drag: 2.0, row });
  }

  _detach(at) {
    // 脱离：颈部回缩，带着被拉长/星形的形状弹出去，之后阻尼振荡回到正圆
    const dir = this.pipeDir;
    at.attached = false; this.attached = null;
    this._ev({ type: 'detach', x: at.x, R: at.R });
    const sp = 42 + 520 / at.R;
    at.vx += dir.x * sp + this.tipV.x * 0.5; at.vy += dir.y * sp + this.tipV.y * 0.5;
    at.sv = -1.6; at.wob = 0.055; at.grace = 0.9; at.s0 = undefined;
    at.jigV = 0.9;                               // 脱离的一下也让它颤一颤
  }

  step(dt, inp) {
    if (dt <= 0) return;
    const r = this.rand;
    this.t += dt;
    if (inp.tool !== undefined) this.setTool(inp.tool);
    this._updatePipe(dt, inp.tip || this.tip);
    for (const p of inp.pokes || []) this.pokeAt(p.x, p.y);
    const dir = this.pipeDir, tip = this.tip, tool = TOOLS[this.tool];

    // ---- 蘸：工具头伸进哪个罐子，就挂上那种泡泡水；蘸第二种会按比例混在一起
    let dip = -1;
    if (tip.y <= JAR_TOP - 2 && tip.y >= 4) {
      for (let i = 0; i < JAR_COUNT; i++) if (Math.abs(tip.x - jarX(i)) <= 11) dip = i;
    }
    if (dip >= 0) {
      if (this.dipping !== dip) {
        for (let k = 0; k < 9; k++) this._drop(jarX(dip) + (r() - 0.5) * 16, JAR_TOP - 4, (r() - 0.5) * 70, 60 + r() * 90, dip, 0.35 + r() * 0.4);
        this.parts.push(this._spark(jarX(dip), JAR_TOP + 6, 7, 0.3, 0, dip));
        this._ev({ type: 'dip', x: jarX(dip), i: dip });
      }
      this.jarWob[dip] = 1;
      // 还有空位时蘸得快；已经蘸满后再蘸别的罐子是慢慢“置换”，方便控制混合比例
      const rate = this.loadTotal < 0.99 ? 1.7 : 0.75;
      this.loads[dip] = Math.min(1, this.loads[dip] + rate * dt);
      let others = 0;
      for (let i = 0; i < NREC; i++) if (i !== dip) others += this.loads[i];
      const room = 1 - this.loads[dip];
      if (others > room) { const k = room / others; for (let i = 0; i < NREC; i++) if (i !== dip) this.loads[i] *= k; others = room; }
      this.loadTotal = this.loads[dip] + others;
    }
    this.dipping = dip;
    for (let i = 0; i < JAR_COUNT; i++) this.jarWob[i] *= Math.exp(-dt * 3);

    // ---- 吹
    const canBlow = inp.blow && this.loadTotal > 0 && dip < 0;
    if (tool.kind === 'stream') {
      // 花洒：一口气吹出一串小泡泡，每个随机取一种蘸到的配方
      if (canBlow) {
        this.streamAcc += dt * (this.endless ? 15 : 11);
        this._spend(tool.cost * dt);
        while (this.streamAcc >= 1) {
          this.streamAcc -= 1;
          const m = this.loadMix();
          if (!m) break;
          const pick = r() < m.mix ? m.rowB : m.rowA;
          const a = Math.atan2(dir.y, dir.x) + (r() - 0.5) * 1.1;
          const sp = 80 + r() * 90, R = this.endless ? 4.5 + r() * 8.5 : 4 + r() * r() * 8;
          const b = this.addBubble({
            x: tip.x + Math.cos(a) * 6 + (r() - 0.5) * 8, y: tip.y + Math.sin(a) * 6 + (r() - 0.5) * 8,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, R, rowA: pick, rowB: m.mix > 0 && r() < 0.3 ? (pick === m.rowA ? m.rowB : m.rowA) : pick,
            mix: 0.45, s: 0.25, wob: 0.06, turb: 1.3,
            life: this.endless ? 2.2 + r() * 3.2 : undefined,   // 连吹的时候寿命很短：一边吹一边破
          });
          b.ax = Math.cos(a); b.ay = Math.sin(a); b.sv = -1; b.grace = 0.7;
          this._ev({ type: 'pip', x: b.x, R });
        }
      } else this.streamAcc = 0;
    } else if (canBlow && !this.attached && !this._blowLock) {
      const m = this.loadMix();
      const b = this.addBubble({
        x: tip.x + dir.x * 4, y: tip.y + dir.y * 4, R: Math.max(3.2, tool.neckR * 0.8), s: 0.1, wob: 0.05, turb: 1.5,
        rowA: m.rowA, rowB: m.rowB, mix: m.mix, neckR: tool.neckR * 0.9,
        lobe: tool.lobe, lobePh: -5 * Math.atan2(dir.y, dir.x),
      });
      b.attached = true; b.neck = 1; b.ax = dir.x; b.ay = dir.y;
      this.attached = b;
    }
    if (!inp.blow) this._blowLock = false;
    const at = this.attached;
    if (at) {
      if (canBlow) { at.R += (tool.grow / (1 + Math.pow(at.R / 14, 1.5))) * dt; this._spend(tool.cost * dt); }
      const breath = Math.sin(this.t * 13) * 0.5 + Math.sin(this.t * 7.3 + 1) * 0.5;
      const tx = tip.x + dir.x * (at.R * 0.9 + 1.5) - dir.y * breath * at.R * 0.05;
      const ty = tip.y + dir.y * (at.R * 0.9 + 1.5) + dir.x * breath * at.R * 0.05 - at.R * 0.07;
      at.vx += ((tx - at.x) * 220 - at.vx * 16) * dt;
      at.vy += ((ty - at.y) * 220 - at.vy * 16) * dt;
      at.x += at.vx * dt; at.y += at.vy * dt;
      at.ax = dir.x; at.ay = dir.y;
      // 吸管吹出来是拉长的梨形；圆环上先是贴着环的扁透镜，再鼓成长椭
      // 还在吹的时候不是圆的：被气流顺着吹的方向撑长，膜又软又薄，整个泡泡不停地颤
      const grow = Math.min(1, (at.R - tool.neckR) / 30);
      const base = this.tool === 1 ? -0.15 + 0.5 * grow : 0.26 + 0.12 * grow;
      const ts = base + 0.07 * breath + Math.min(0.12, Math.hypot(this.tipV.x, this.tipV.y) * 0.002);
      at.s0 = (at.s0 ?? at.s) + (ts - (at.s0 ?? at.s)) * (1 - Math.exp(-dt * 9));
      // 颤抖：几个不成倍数的频率叠在一起，泡泡越大抖得越慢、幅度越大；真正在送气时最明显
      const fq = Math.pow(16 / Math.max(8, at.R), 0.5), amp = (canBlow ? 1 : 0.45) * (0.6 + 0.4 * grow);
      const tr = Math.sin(this.t * 34 * fq) * 0.45 + Math.sin(this.t * 51 * fq + 2) * 0.25 + Math.sin(this.t * 21.3 * fq + 1) * 0.4;
      at.s = at.s0 + 0.05 * tr * amp;
      at.wob = 0.06 + 0.035 * Math.abs(tr) * amp + 0.02 * Math.abs(breath);
      at.wobPhase += dt * 30 * fq;
      at.x += -dir.y * tr * amp * at.R * 0.012; at.y += dir.x * tr * amp * at.R * 0.012;
      at.lobe = tool.lobe * (0.9 + 0.1 * breath);
      at.lobePh = -5 * Math.atan2(dir.y, dir.x);
      at.turb = 1.5;
      at.spin += dt * 0.9;
      at.age = 0;
      if (!canBlow || at.R >= tool.maxR) { this._blowLock = inp.blow && this.loadTotal > 0; this._detach(at); }
    }

    this.blowing = canBlow && (tool.kind === 'stream' || !!this.attached);

    // ---- 自由泡泡
    const cx = W / 2 + 12, cy = (this.top + FLOOR) / 2 + 10;
    for (const b of this.bubbles) {
      b.dents.length = 0;
      if (b.attached) continue;
      b.age += dt;
      b.grace = Math.max(0, b.grace - dt);
      b.neck = Math.max(0, b.neck - dt / 0.16);
      // 形状振荡（长椭↔扁椭），越大的泡泡振得越慢
      // 阻尼给得比较大：松开之后一两下就回到正圆
      // 小泡泡的固有频率很高，直接按 1/60 秒的步长积分会发散（形状在两个极端之间逐帧来回翻，看上去又尖又闪），
      // 所以给各个振子的角频率封顶在积分稳定的范围内
      const om = Math.min(TAU * 3.0 * Math.pow(20 / b.R, 1.1), 0.9 / dt);
      b.sv += (-om * om * b.s - 2 * 0.34 * om * b.sv) * dt;
      b.s += b.sv * dt;
      b.s = Math.max(-0.22, Math.min(0.5, b.s));
      // 颤：一个频率更高、几乎不衰减的小振子，被碰到时激起来，像果冻一样颤颤巍巍好一阵
      const oj = Math.min(om * 2.1, 1.2 / dt);
      b.jigV = (b.jigV || 0) + (-oj * oj * (b.jig || 0) - 2 * 0.055 * oj * (b.jigV || 0)) * dt;
      b.jig = Math.max(-0.11, Math.min(0.11, (b.jig || 0) + b.jigV * dt));
      // 星形的瓣：星 ↔ 反向的星，慢慢衰减成圆
      if (b.lobe !== 0 || b.lobeV !== 0) {
        const ol = Math.min(om * 1.7, 1.2 / dt);
        b.lobeV += (-ol * ol * b.lobe - 2 * 0.075 * ol * b.lobeV) * dt;
        b.lobe += b.lobeV * dt;
        if (Math.abs(b.lobe) < 0.003 && Math.abs(b.lobeV) < 0.02) { b.lobe = 0; b.lobeV = 0; }
      }
      b.wob = 0.006 + (b.wob - 0.006) * Math.exp(-dt * 2.6);
      b.wobPhase += dt * 9 * Math.pow(20 / b.R, 0.8);
      b.turb = 0.8 + (b.turb - 0.8) * Math.exp(-dt * 0.35);   // 刚吹出来时膜内漩涡更剧烈
      b.spin += b.spinV * dt;
      if (b.pop) continue;
      let wx, wy;
      const ph = b.seed * 40;
      if (this.calm) {
        wx = (b.hx - b.x) * 1.5 + 4 * Math.sin(this.t * 0.6 + ph); wy = (b.hy - b.y) * 1.5 + 4 * Math.cos(this.t * 0.5 + ph * 1.3);
      } else {
        // 气流：缓慢环流 + 各自的飘荡 + 微弱浮力
        const rx = b.x - cx, ry = b.y - cy;
        wx = -ry * 0.12 + 6 * Math.sin(this.t * 0.37 + ph) + 3 * Math.sin(b.y * 0.03 + this.t * 0.6);
        wy = rx * 0.055 + 4 * Math.cos(this.t * 0.29 + ph * 1.3) + 3 * Math.sin(b.x * 0.025 - this.t * 0.5) + 2.5;
        wx -= rx * 0.006; wy -= ry * 0.035;
      }
      const k = 1 - Math.exp(-dt * 1.1);
      b.vx += (wx - b.vx) * k; b.vy += (wy - b.vy) * k;
    }

    // ---- 接触：软弹簧 + 压平面
    const squash = (b, nx, ny, pen, vn) => {
      // 被压的方向上变扁，并激起一点表面波
      const dot = b.ax * nx + b.ay * ny;
      const sg = dot < 0 ? -1 : 1;
      const m = Math.abs(b.s) < 0.03 ? 0.5 : 0.12;
      const ax = b.ax + (nx * sg - b.ax) * m, ay = b.ay + (ny * sg - b.ay) * m;
      const l = Math.hypot(ax, ay) || 1; b.ax = ax / l; b.ay = ay / l;
      const om = Math.min(TAU * 2.3 * Math.pow(20 / b.R, 1.1), 0.9 / dt);
      b.sv -= Math.min(0.3, pen / b.R) * om * om * 0.25 * dt;
      if (vn > 0) { b.sv -= vn * 0.004; b.wob = Math.min(0.07, b.wob + vn * 0.0012); }
      // 碰到的一下把「颤」激起来；贴在一起的时候也一直被对方带着轻轻抖
      const oj = Math.min(om * 2.1, 1.2 / dt);
      b.jigV -= Math.min(60, Math.max(vn, 0)) * 0.012 * oj * dt;
      b.jigV += Math.sin(this.t * 27 + b.seed * 50) * Math.min(0.25, pen / b.R) * oj * oj * 0.16 * dt;
    };
    const L = this.bubbles;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.pop) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.pop) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-3;
        const pen = a.R + b.R - d;
        if (pen <= 0) continue;
        const nx = dx / d, ny = dy / d;
        const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;   // >0 表示相互靠近
        const f = 34 * pen + 2.5 * Math.max(vn, 0);
        const ma = a.attached ? 1e6 : a.R * a.R, mb = b.attached ? 1e6 : b.R * b.R;
        const ia = (2 * mb) / (ma + mb), ib = (2 * ma) / (ma + mb);
        if (!a.attached) { a.vx -= nx * f * ia * dt; a.vy -= ny * f * ia * dt; }
        if (!b.attached) { b.vx += nx * f * ib * dt; b.vy += ny * f * ib * dt; }
        // 两球相交圆所在平面：两个泡泡在这里共用一张平的膜
        const ha = (d * d + a.R * a.R - b.R * b.R) / (2 * d);
        a.dents.push({ nx, ny, h: Math.max(ha, a.R * 0.55) });
        b.dents.push({ nx: -nx, ny: -ny, h: Math.max(d - ha, b.R * 0.55) });
        if (!a.attached) squash(a, nx, ny, pen, vn);
        if (!b.attached) squash(b, nx, ny, pen, vn);
      }
    }
    const handleEnd = HANDLE_LEN - tool.head;
    for (const b of L) {
      if (b.attached || b.pop) continue;
      // 画面边界与搁板（软墙）
      const walls = [[1, 0, b.x], [-1, 0, W - b.x], [0, 1, b.y - FLOOR], [0, -1, this.top - b.y]];
      for (const [nx, ny, dist] of walls) {
        const pen = b.R - dist;
        if (pen > 0) {
          const vn = -(b.vx * nx + b.vy * ny);
          b.vx += nx * (70 * pen + 3 * Math.max(vn, 0)) * dt;
          b.vy += ny * (70 * pen + 3 * Math.max(vn, 0)) * dt;
          b.dents.push({ nx: -nx, ny: -ny, h: Math.max(dist, b.R * 0.6) });
          squash(b, nx, ny, pen, vn);
        }
      }
      // 工具：头部轻碰会压出凹坑并把泡泡推开，手柄蹭到压出平面，撞得太猛才会破
      if (b.grace <= 0) {
        const px = b.x - this.pipeBase.x, py = b.y - this.pipeBase.y;
        const proj = px * dir.x + py * dir.y;
        const atTip = proj >= handleEnd;
        const u = Math.max(0, Math.min(atTip ? HANDLE_LEN : handleEnd, proj));
        const qx = atTip ? tip.x : this.pipeBase.x + dir.x * u, qy = atTip ? tip.y : this.pipeBase.y + dir.y * u;
        const dx = b.x - qx, dy = b.y - qy;
        const d = Math.hypot(dx, dy) || 1e-3;
        const pr = atTip ? this.pokeR : this.pipeR;
        const pen = b.R + pr - d;
        if (pen > 0) {
          const nx = dx / d, ny = dy / d;
          const vn = (this.tipV.x - b.vx) * nx + (this.tipV.y - b.vy) * ny;
          if (vn > 260) { this.popBubble(b, qx, qy); continue; }
          const f = atTip ? 13 * pen + 1.5 * Math.max(vn, 0) : 80 * pen + 4 * Math.max(vn, 0);
          b.vx += nx * f * dt; b.vy += ny * f * dt;
          if (!atTip) b.dents.push({ nx: -nx, ny: -ny, h: Math.max(d - this.pipeR, b.R * 0.72) });
          squash(b, nx, ny, atTip ? 0 : pen, atTip ? vn * 0.3 : vn);
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (this.autoPop && b.age > b.life) this.popBubble(b);
    }
    for (const b of L) {
      if (b.dents.length > 4) { b.dents.sort((p, q) => p.h - q.h); b.dents.length = 4; }
    }
    // 泡泡太多时，最老的先破
    let live = 0, oldest = null;
    for (const b of L) if (!b.pop) { live++; if (!b.attached && (!oldest || b.order < oldest.order)) oldest = b; }
    if (live > MAX_LIVE && oldest) this.popBubble(oldest);

    // ---- 破裂：破洞沿球面撕开，边缘甩出水珠
    for (const b of L) {
      const p = b.pop;
      if (!p) continue;
      b.x += b.vx * dt * 0.3; b.y += b.vy * dt * 0.3;
      const prev = p.ang;
      p.ang = Math.min(Math.PI + 0.4, p.ang + (Math.PI / p.dur) * dt * (0.55 + 0.9 * (p.ang / Math.PI)));
      const a0 = Math.min(prev, Math.PI), a1 = Math.min(p.ang, Math.PI);
      b.emitAcc += b.R * 1.7 * (Math.cos(a0) - Math.cos(a1));
      // 破洞方向的正交基
      let e1x = -p.dy, e1y = p.dx;
      let l = Math.hypot(e1x, e1y);
      if (l < 1e-3) { e1x = 1; e1y = 0; l = 1; }
      e1x /= l; e1y /= l;
      const e2x = -p.dz * e1y, e2y = p.dz * e1x;
      while (b.emitAcc >= 1) {
        b.emitAcc -= 1;
        const ang = a0 + (a1 - a0) * r();
        const phi = r() * TAU;
        const cp = Math.cos(phi), sp = Math.sin(phi), ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = ca * p.dx + sa * (cp * e1x + sp * e2x), ry = ca * p.dy + sa * (cp * e1y + sp * e2y);
        const tx = -sa * p.dx + ca * (cp * e1x + sp * e2x), ty = -sa * p.dy + ca * (cp * e1y + sp * e2y);
        const sp1 = 70 + 110 * r();
        this._drop(b.x + rx * b.R, b.y + ry * b.R, tx * sp1 + rx * 25 + b.vx, ty * sp1 + ry * 25 + b.vy,
          r() < b.mix ? b.rowB : b.rowA, 0.3 + 0.55 * r());
      }
      if (p.ang >= Math.PI + 0.4) {
        b.dead = true;
        const n = 3 + Math.floor(b.R / 9);
        for (let i = 0; i < n; i++) {
          const a = r() * TAU, d = b.R * (0.3 + 0.9 * r());
          this.parts.push(this._spark(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, r() < 0.4 ? 7 : 5, 0.25 + 0.3 * r(), r() * 0.22, r() < b.mix ? b.rowB : b.rowA));
        }
      }
    }
    this.bubbles = L.filter((b) => !b.dead);

    for (const q of this.parts) {
      if (q.delay > 0) { q.delay -= dt; continue; }
      q.vy -= q.g * dt;
      const k = Math.exp(-q.drag * dt);
      q.vx *= k; q.vy *= k;
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.life -= dt;
    }
    this.parts = this.parts.filter((q) => q.life > 0);
  }
}

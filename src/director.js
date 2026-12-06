// 脚本化演示（录视频 / 自动演示用）。用一个小小的顺序 DSL 排出：
// 管口轨迹、蘸哪罐泡泡水、吹多久、换工具、换场景、戳破、慢动作。
import { W, H, FLOOR } from './sim.js';
import { JAR_TOP, jarX } from './paint.js';

const sm = (x) => x * x * (3 - 2 * x);
function track(keys, t, fields) {
  if (t <= keys[0].t) return keys[0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.t) {
      const k = b.t > a.t ? sm((t - a.t) / (b.t - a.t)) : 1;
      const o = {};
      for (const f of fields) o[f] = a[f] + (b[f] - a[f]) * k;
      return o;
    }
  }
  return keys[keys.length - 1];
}

export function build(opts, fn) {
  const s = { seed: 1, autoPop: true, scene: 0, props: true, calm: false, ...opts, tip: [], blow: [], pops: [], tools: [], scenes: [], sweeps: [], speed: [], flags: [] };
  let t = 0, pos = { x: 60, y: 70 }, sp = 1;
  const key = () => s.tip.push({ t, x: pos.x, y: pos.y });
  const a = {
    at(x, y) { pos = { x, y }; },
    wait(d) { key(); t += d; key(); },
    move(x, y, d = 0.6) { key(); t += d; pos = { x, y }; key(); },
    // 蘸第 i 罐：移到罐口上方 → 探进去停一会儿 → 提起来
    dip(i, d = 0.55) { a.move(jarX(i), JAR_TOP + 16, 0.6); a.move(jarX(i), 13, 0.22); a.wait(d); a.move(jarX(i), JAR_TOP + 20, 0.25); },
    blow(d) { s.blow.push([t, t + d]); a.wait(d); },
    // 接下来 d 秒一直按着吹（不占时间，后面接着排移动，边走边吹）
    hold(d) { s.blow.push([t, t + d]); },
    // 泡泡水用不完 + 小泡泡寿命很短：一边不停地吹、一边不停地破
    endless(v = true) { s.flags.push({ t, v }); },
    tool(k) { s.tools.push({ t, k }); },
    scene(k, d = 1.6) { s.scenes.push({ t, k, d }); },
    pop(n, ox = 0.3, oy = 0.5) { s.pops.push({ t, n, ox, oy }); },
    popAll(gap = 0.2) { s.sweeps.push({ t, gap }); },
    now() { return t; },
    speed(v, d = 0.4) { s.speed.push({ t, v: sp }); s.speed.push({ t: t + d, v }); sp = v; },
  };
  fn(a);
  s.duration = t;
  if (!s.tip.length) s.tip.push({ t: 0, x: pos.x, y: pos.y });
  if (!s.speed.length) s.speed.push({ t: 0, v: 1 });
  s.speed.unshift({ t: -1, v: 1 });
  return s;
}

export const SCRIPTS = {
  // 三个场景、十二种配方、四种工具的总览
  showreel: () => build({ seed: 21, scene: 3 }, (a) => {
    a.at(40, 70);
    // —— 紫夜星空：吸管，经典皂液 → 银河
    a.wait(0.6);
    a.dip(0); a.move(120, 92, 0.7); a.blow(2.7); a.wait(0.35); a.blow(0.8); a.wait(0.3); a.blow(0.5); a.wait(0.4);
    a.dip(9); a.move(150, 84, 0.7); a.blow(3.1); a.wait(0.5);
    // 大圆环：红宝石 + 蓝宝石各蘸一下
    a.tool(1); a.dip(1, 0.6); a.dip(3, 0.32); a.move(176, 96, 0.8); a.blow(3.7); a.wait(1.2);
    // —— 夏日海边：连珠花洒，樱花 + 月光石
    a.scene(2);
    a.tool(2); a.dip(11, 0.6); a.dip(8, 0.3); a.move(110, 120, 0.7); a.blow(1.5); a.move(170, 84, 0.5); a.blow(1.5); a.wait(0.4);
    // 星星魔杖：蜜糖黄钻；再蘸帕拉伊巴 + 紫水晶
    a.tool(3); a.dip(6); a.move(150, 96, 0.7); a.blow(2.0); a.wait(0.5); a.blow(1.4); a.wait(0.5);
    a.dip(5, 0.6); a.dip(4, 0.32); a.move(130, 110, 0.7); a.blow(2.4); a.wait(1.0);
    // —— 晨露绿叶：一个祖母绿大泡泡慢慢飘过瓢虫
    a.scene(0);
    a.tool(1); a.dip(2); a.move(160, 100, 0.8); a.blow(3.9); a.wait(0.6);
    a.tool(0); a.dip(0); a.move(120, 90, 0.6); a.blow(1.2); a.wait(0.3); a.blow(0.7); a.wait(0.3); a.blow(1.6); a.wait(0.4);
    a.tool(2); a.dip(10, 0.6); a.dip(7, 0.3); a.move(140, 110, 0.7); a.blow(2.6); a.wait(1.2);
    // —— 回到星空：星星魔杖吹银河，圆环吹黑欧泊
    a.scene(3);
    a.tool(3); a.dip(9, 0.6); a.dip(10, 0.3); a.move(150, 100, 0.7); a.blow(2.2); a.wait(0.5); a.blow(1.6); a.wait(0.4);
    a.tool(1); a.dip(7); a.move(180, 100, 0.8); a.blow(3.6); a.wait(0.6);
    a.tool(0); a.dip(8); a.move(120, 96, 0.6); a.blow(1.8); a.wait(0.3); a.blow(0.9);
    // 终场：花洒一直吹，密密的小泡泡一边冒出来一边破掉
    a.tool(2); a.dip(0, 0.4); a.dip(11, 0.3); a.endless(); a.move(110, 120, 0.5);
    a.hold(8.4); a.move(210, 160, 2.1); a.move(320, 110, 2.1); a.move(200, 84, 2.1); a.move(110, 130, 2.1);
    a.endless(false); a.move(40, 56, 1.0); a.wait(0.6);
    a.popAll(0.07); a.wait(5.5);
  }),

};

export class Director {
  // view：传入外部的场景状态时锁定场景（脚本里的换场景不生效，由外面决定背景）
  constructor(script, sim, view = null) {
    this.s = script; this.sim = sim; this.t = 0;
    this.cam = { x: W / 2, y: H / 2, zoom: 1 };
    this.lock = !!view;
    this.view = view || { scene: script.scene, next: script.scene, xfade: 0 };
    this.done_ = new Set();
    this.sweep = null;
    this.tool = 0;
    this.speed = 1;
    if (script.init) script.init(sim);
    const t0 = script.tip[0];
    sim.tip.x = t0.x; sim.tip.y = t0.y;
    sim._updatePipe(0, sim.tip);
  }
  get done() { return this.t >= this.s.duration; }
  _once(ev) { if (this.done_.has(ev)) return false; this.done_.add(ev); return true; }

  // 推进一帧输出时间
  advance(frameDt) {
    const s = this.s, sim = this.sim, t = this.t;
    const speed = this.speed = track(s.speed, t, ['v']).v;
    const tip = track(s.tip, t, ['x', 'y']);
    const blow = s.blow.some(([a, b]) => t >= a && t < b);
    for (const e of s.tools) if (t >= e.t && this._once(e)) this.tool = e.k;
    for (const e of s.flags) if (t >= e.t && this._once(e)) sim.endless = e.v;
    for (const p of s.pops) {
      if (t >= p.t && this._once(p)) { const b = sim.byOrder(p.n); if (b) sim.popBubble(b, b.x + p.ox * b.R, b.y + p.oy * b.R); }
    }
    for (const e of s.sweeps) if (t >= e.t && this._once(e)) this.sweep = { gap: e.gap, next: t };
    if (this.sweep && t >= this.sweep.next) {
      // 从大到小依次戳破
      const live = sim.bubbles.filter((b) => !b.pop && !b.attached).sort((p, q) => q.R - p.R);
      if (live.length) { const b = live[0]; sim.popBubble(b, b.x + (sim.rand() - 0.5) * b.R, b.y + (0.2 + sim.rand() * 0.5) * b.R); }
      this.sweep.next = t + this.sweep.gap;
    }
    // 换场景：像素溶解
    if (!this.lock) for (const e of s.scenes) if (t >= e.t && this._once(e)) { this.view.next = e.k; this.xf = { t0: t, d: e.d }; }
    if (this.xf) {
      const k = (t - this.xf.t0) / this.xf.d;
      if (k >= 1) { this.view.scene = this.view.next; this.view.xfade = 0; this.xf = null; }
      else this.view.xfade = k;
    }
    sim.step(frameDt * speed, { tip: { x: tip.x, y: tip.y }, blow, pokes: [], tool: this.tool });
    this.t += frameDt;
  }
}

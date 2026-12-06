// 背景场景：自绘场景 / 程序化夜空（也支持直接放一张图片）。
// 每个场景给出一张 480×270 的底图（y 向上的 RGBA 缓冲）、调色参数和氛围光点。
import { Pix, bayer, hex, hash, drawLadybug } from './paint.js';
import { W, H } from './sim.js';
import { paintSea, animateSea } from './sea.js';
import { paintDream, animateDream } from './dream.js';
import { paintGalaxy, animateGalaxy } from './galaxy.js';

const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function ramp(stops, t) {
  t = Math.max(0, Math.min(0.9999, t)) * (stops.length - 1);
  const i = Math.floor(t);
  return mixc(stops[i], stops[i + 1], t - i);
}

// ---------------------------------------------------------------- 自绘：晨露绿叶与七星瓢虫
const LEAF = { p0: [22, 62], p1: [215, 205], p2: [462, 128] };   // 主叶脉（二次贝塞尔）
function leafPoint(s) {
  const { p0, p1, p2 } = LEAF, k = 1 - s;
  return [k * k * p0[0] + 2 * k * s * p1[0] + s * s * p2[0], k * k * p0[1] + 2 * k * s * p1[1] + s * s * p2[1]];
}
function leafTangent(s) {
  const { p0, p1, p2 } = LEAF;
  const x = 2 * (1 - s) * (p1[0] - p0[0]) + 2 * s * (p2[0] - p1[0]);
  const y = 2 * (1 - s) * (p1[1] - p0[1]) + 2 * s * (p2[1] - p1[1]);
  const l = Math.hypot(x, y);
  return [x / l, y / l];
}
const leafWidth = (s) => 58 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s))), 0.72) * (1.08 - 0.42 * s);

function paintLeaf(pix) {
  const BG = ['#fff8cf', '#e2f2a6', '#9fd98a', '#4fae7c', '#22807a', '#125a66', '#0d3b52'].map(hex);
  const G = ['#0b3d2a', '#125c36', '#1c7d40', '#31a04a', '#5cc257', '#9ee06a', '#d8f79a'].map(hex);
  const lx = 418, ly = 262;
  // 沿主脉预采样，用来求每个像素到叶片的最近点
  const N = 160, pts = [];
  for (let i = 0; i <= N; i++) pts.push(leafPoint(i / N));
  const bokeh = [];
  for (let k = 0; k < 22; k++) bokeh.push({ x: hash(k * 3.1) * W, y: 40 + hash(k * 7.7) * (H - 30), r: 9 + hash(k * 5.3) * 30, a: 0.05 + 0.09 * hash(k * 2.9) });
  const drops = [[0.30, 22, 5], [0.44, -16, 4], [0.57, 26, 6], [0.69, -9, 3], [0.80, 12, 4], [0.22, -12, 3], [0.50, 4, 3]];
  const dropPos = drops.map(([s, off, r]) => { const p = leafPoint(s), t = leafTangent(s); return [p[0] - t[1] * off, p[1] + t[0] * off, r]; });

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const b = bayer(x, y);
    // --- 虚化的花园背景：光源在右上，越远越沉入青蓝
    let d = Math.hypot(x - lx, (y - ly) * 1.15) / 470;
    const ang = Math.atan2(ly - y, lx - x);
    d -= 0.035 * Math.max(0, Math.sin(ang * 9 + 0.6)) * (1 - d);                 // 光束
    let lev = Math.floor(d * 12 + b) / 12;
    let c = ramp(BG, lev);
    for (const k of bokeh) {
      const dd = Math.hypot(x - k.x, y - k.y);
      if (dd < k.r) { const a = k.a + (dd > k.r - 1.6 ? 0.07 : 0); if (b < 0.55 + a * 2) c = mixc(c, [255, 252, 214], a * 1.6); }
    }
    // --- 后景的一片暗叶（失焦，只有两个色阶）
    {
      const u = (x - 60) * 0.94 + (y - 232) * -0.34, v = (x - 60) * 0.34 + (y - 232) * 0.94;
      const e = (u / 150) ** 2 + (v / (40 * (1 - 0.3 * Math.max(-1, Math.min(1, u / 150))))) ** 2;
      if (e < 1) c = mixc(c, e < 0.55 && b < 0.5 ? hex('#1d6f5f') : hex('#155a55'), 0.82);
    }
    // --- 主叶
    let best = 1e9, bi = 0;
    for (let i = 0; i <= N; i++) { const dx = x - pts[i][0], dy = y - pts[i][1]; const q = dx * dx + dy * dy; if (q < best) { best = q; bi = i; } }
    const s = bi / N, tg = leafTangent(s);
    const side = (x - pts[bi][0]) * -tg[1] + (y - pts[bi][1]) * tg[0];           // >0 在主脉上方
    const dist = Math.sqrt(best), wdt = leafWidth(s) * (side > 0 ? 1 : 0.86);
    const serr = 1.4 * Math.sin(s * 95);                                         // 细小的锯齿边
    if (bi > 0 && bi < N && dist < wdt + serr) {
      const rel = dist / Math.max(1, wdt);
      // 侧脉：从主脉斜向叶缘
      const vein = Math.abs((((s * 13 - rel * 1.25) % 1) + 1) % 1 - 0.5) < 0.035 + 0.02 * (1 - rel) && rel > 0.06 && rel < 0.9;
      // 明暗：上半受光，靠近叶尖更亮；起伏的叶面用抖动过渡
      let L = 0.46 + (side > 0 ? 0.2 : -0.07) + 0.22 * s - 0.2 * rel * (side > 0 ? 0.3 : 1) + 0.08 * Math.sin(s * 13 * Math.PI * 2 - rel * 7);
      if (side > 0 && rel > 0.28 && rel < 0.62 && s > 0.3 && s < 0.86) L += 0.13;  // 叶面的一条光泽带
      let gi = Math.floor(L * 6 + (b - 0.5) * 0.9 + 0.5);
      gi = Math.max(0, Math.min(5, gi));
      c = G[gi];
      if (vein) c = G[Math.min(6, gi + 1)];
      if (dist < 1.4) c = G[6];                                                  // 主脉
      else if (dist < 2.6 && side < 0) c = G[Math.max(0, gi - 1)];
      if (dist > wdt + serr - 1.3) c = side > 0 ? hex('#e6fbb0') : G[0];         // 叶缘：上缘亮边，下缘暗线
    } else if (dist < wdt + serr + 1 && bi > 0 && bi < N) {
      c = hex('#0a3324');
    }
    // 叶柄
    { const sx = x - 22, sy = y - 62; const u = sx * -0.83 + sy * -0.56, v = sx * 0.56 + sy * -0.83; if (u > 0 && u < 60 && Math.abs(v) < 2.6) c = Math.abs(v) > 1.7 ? G[0] : v > 0 ? G[2] : G[4]; }
    // --- 露珠
    for (const [dxp, dyp, r] of dropPos) {
      const ox = x - dxp, oy = y - dyp, dd = Math.hypot(ox, oy);
      if (dd < r + 0.5) {
        if (dd > r - 0.7) c = hex('#0f4a30');
        else if (ox + oy > r * 0.55) c = hex('#e9ffd0');                          // 透过水珠聚到右上的亮弧
        else if (ox + oy < -r * 0.5) c = hex('#16663a');
        else c = hex('#3fae52');
        if (Math.abs(ox + r * 0.35) < 0.8 && Math.abs(oy - r * 0.35) < 0.8) c = [255, 255, 255];
      } else if (Math.hypot(ox - 2, oy + 2.2) < r && b < 0.6) c = mixc(c, hex('#0b3d2a'), 0.5);
    }
    pix.set(x, y, c);
  }
}
// 瓢虫沿主脉来回散步
function animateLeaf(pix, t) {
  const cyc = (t / 34) % 1;
  const tri = cyc < 0.5 ? cyc * 2 : 2 - cyc * 2;
  const e = tri * tri * (3 - 2 * tri);
  const s = 0.3 + 0.36 * e;
  const p = leafPoint(s), tg = leafTangent(s);
  const dir = cyc < 0.5 ? 1 : -1;
  const walking = tri > 0.02 && tri < 0.98;
  drawLadybug(pix, Math.round(p[0] - tg[1] * 9), Math.round(p[1] + tg[0] * 9), Math.atan2(tg[1] * dir, tg[0] * dir), t, walking);
}

// ---------------------------------------------------------------- 场景表
// grade: [压暗, 饱和度, 染色量, 暗角]；tint: 染色；mote: 氛围光点颜色；rim: 泡泡描边偏亮(0)或偏深(1)
export const SCENES = [
  { id: 'leaf', name: '晨露绿叶', paint: paintLeaf, animate: animateLeaf, grade: [0.92, 1.05, 0.06, 0.3], tint: [0.6, 1.0, 0.8], mote: [1.0, 0.98, 0.7], moteN: 30, key: [1.0, 0.98, 0.9] },
  { id: 'night', name: '紫夜星空', proc: true, grade: [1, 1, 0, 0], tint: [1, 1, 1], mote: [1, 1, 1], moteN: 0, key: [1.0, 0.98, 0.94] },
  { id: 'sea', name: '黄昏海边', paint: paintSea, animate: animateSea, grade: [1, 1, 0, 0.06], tint: [1, 1, 1], mote: [1, 0.9, 0.8], moteN: 8, key: [1.0, 0.95, 0.88] },
  // proc + paint：程序夜空打底，画的部分（透明底）盖在上面
  { id: 'dream', name: '星夜瓢虫', proc: true, paint: paintDream, animate: animateDream, grade: [1, 1, 0, 0], tint: [1, 1, 1], mote: [1, 1, 1], moteN: 0, key: [1.0, 0.98, 0.94] },
  { id: 'galaxy', name: '银河', paint: paintGalaxy, animate: animateGalaxy, grade: [1, 1, 0, 0], tint: [1, 1, 1], mote: [1, 1, 1], moteN: 0, key: [1.0, 0.98, 0.94] },
  // 也可以放一张现成的 480×270 图片：{ id, name, img: 'assets/bg/xxx.png', grade, tint, mote, moteN, key }
];

async function loadImage(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = false;
  // 生成图的边长可能差几个像素：等比“铺满”后居中裁切
  const k = Math.max(W / bmp.width, H / bmp.height);
  const dw = Math.round(bmp.width * k), dh = Math.round(bmp.height * k);
  cx.drawImage(bmp, Math.round((W - dw) / 2), Math.round((H - dh) / 2), dw, dh);
  const src = cx.getImageData(0, 0, W, H).data;
  const pix = new Pix(W, H);
  for (let y = 0; y < H; y++) pix.d.set(src.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);  // 翻成 y 向上
  return pix;
}

export async function loadScenes() {
  for (const s of SCENES) {
    if (s.img) s.base = await loadImage(s.img);
    else if (s.paint) { s.base = new Pix(W, H); s.paint(s.base); }
    else s.base = new Pix(W, H);
    if (s.animate) s.frame = new Pix(W, H);
  }
  return SCENES;
}

// 取某场景在时刻 t 的底图缓冲（有动画的场景每帧重画动的部分）
export function sceneBuffer(s, t) {
  if (!s.animate) return s.base.d;
  s.frame.d.set(s.base.d);
  s.animate(s.frame, t);
  return s.frame.d;
}

// 自绘场景：星夜里的一片叶子。夜空本身是程序生成的（和「紫夜星空」同一片天），
// 这里只画叠在上面的东西：右下角伸进来一片叶子，上面睡着一只七星瓢虫，旁边挂着一滴水珠。
// 底图除了叶子以外都是透明的，着色器会把它盖在夜空上。
import { hex, drawLadybug } from './paint.js';
import { W } from './sim.js';

// 主叶脉（二次贝塞尔）：叶柄从右边伸进画面，叶尖指向左边
// 16:9 版叶子伸进来 150 像素；方形版画面窄，叶子缩到八成、整体抬高一点（避开手机播放器右下角的按钮）
let P0 = [494, 46], P1 = [432, 104], P2 = [330, 62], K = 1, BUG, DROP;
function layout() {
  K = 1;
  P0 = [W + 14, 46];
  P1 = [P0[0] - 62 * K, P0[1] + 58 * K];
  P2 = [P0[0] - 164 * K, P0[1] + 16 * K];
  BUG = on(0.45, 3); DROP = [...on(0.74, 9 * K), 5.5];
}
// 动的东西的周期都取 26.67 秒（循环短片的长度）的整数分之一，首尾能接上
const LOOP = 1600 / 60, TAU = Math.PI * 2;
const pt = (s) => { const k = 1 - s; return [k * k * P0[0] + 2 * k * s * P1[0] + s * s * P2[0], k * k * P0[1] + 2 * k * s * P1[1] + s * s * P2[1]]; };
const tan = (s) => { const x = 2 * (1 - s) * (P1[0] - P0[0]) + 2 * s * (P2[0] - P1[0]), y = 2 * (1 - s) * (P1[1] - P0[1]) + 2 * s * (P2[1] - P1[1]); const l = Math.hypot(x, y); return [x / l, y / l]; };
const width = (s) => 31 * K * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.94 + 0.06))), 0.7) * (1.12 - 0.4 * s);
// 夜里的绿：偏青，被月光勾出一道亮边
const G = ['#0a2633', '#0e3a42', '#14534c', '#1d705b', '#35946f', '#74c798', '#c4f2d2'].map(hex);
const on = (s, off) => { const p = pt(s), t = tan(s); return [p[0] + t[1] * off, p[1] - t[0] * off]; };   // 沿主脉 s 处、偏到上侧 off 像素

export function paintDream(pix) {
  layout();
  const N = 110, pts = [];
  for (let i = 0; i <= N; i++) pts.push(pt(i / N));
  for (let y = 20; y < 140; y++) for (let x = Math.floor(P2[0] - 12); x < pix.w; x++) {
    let best = 1e9, bi = 0;
    for (let i = 0; i <= N; i++) { const dx = x - pts[i][0], dy = y - pts[i][1], q = dx * dx + dy * dy; if (q < best) { best = q; bi = i; } }
    const s = bi / N, tg = tan(s);
    const side = (x - pts[bi][0]) * tg[1] - (y - pts[bi][1]) * tg[0];            // >0 在主脉上侧（主脉是从右往左走的）
    const dist = Math.sqrt(best), wdt = width(s) * (side > 0 ? 1 : 0.84);
    const inside = bi < N && dist < wdt && (bi > 0 || x < pix.w);
    if (!inside) { if (bi < N && dist < wdt + 1) pix.set(x, y, hex('#071c28')); continue; }
    const rel = dist / Math.max(1, wdt);
    const vein = Math.abs((((s * 9 - rel * 1.2) % 1) + 1) % 1 - 0.5) < 0.05 && rel > 0.08 && rel < 0.9;
    // 干净的平涂明暗：上半片受月光，下半片在暗处，叶尖更亮一点
    let gi = side > 0 ? (rel < 0.5 ? 3 : 4) : (rel < 0.55 ? 2 : 1);
    if (side > 0 && s > 0.55 && rel > 0.25 && rel < 0.7) gi = 4;
    let c = G[gi];
    if (vein) c = G[Math.min(6, gi + 1)];
    if (dist < 1.3) c = G[5];                                                    // 主脉
    if (dist > wdt - 1.4) c = side > 0 ? G[6] : G[0];                            // 上缘一道月光，下缘暗线
    pix.set(x, y, c);
  }
  // 水珠：圆鼓鼓地停在叶面上，右上聚着一弯亮光
  const [dx, dy, r] = DROP;
  for (let y = Math.floor(dy - r - 3); y <= dy + r + 1; y++) for (let x = Math.floor(dx - r - 1); x <= dx + r + 3; x++) {
    const ox = x + 0.5 - dx, oy = y + 0.5 - dy, d = Math.hypot(ox, oy);
    if (d < r) {
      let c = hex('#2b8f78');
      if (d > r - 1) c = hex('#0a2e36');
      else if (ox + oy > r * 0.5) c = hex('#d9fff0');
      else if (ox + oy < -r * 0.55) c = hex('#145a55');
      if (Math.hypot(ox + r * 0.35, oy - r * 0.38) < 1.1) c = [255, 255, 255];
      pix.set(x, y, c);
    } else if (Math.hypot(ox - 1.8, oy + 2.2) < r && oy < 0 && d >= r) pix.set(x, y, G[1]);   // 水珠落在叶面上的影子
  }
}

// 4 / 5 / 6 像素见方的 “z”
function glyphZ(pix, x, y, n, c, a) {
  for (let i = 0; i < n; i++) { pix.set(x + i, y + n - 1, c, a); pix.set(x + i, y, c, a); pix.set(x + i, y + i, c, a); }
}

export function animateDream(pix, t) {
  // 睡着的瓢虫：趴着不动，背壳随着呼吸慢慢鼓起来又落下去（约 3 秒一次），触角偶尔轻轻动一下
  const tg = tan(0.45);
  const puff = 0.5 - 0.5 * Math.cos(t * TAU * 9 / LOOP);
  drawLadybug(pix, Math.round(BUG[0]), Math.round(BUG[1]), Math.atan2(tg[1], tg[0]), Math.sin(t * TAU * 2 / LOOP) > 0.9 ? t * 0.5 : 0, false, puff);
  // 头顶冒出来的 z z Z：一个接一个往上飘、变大、淡出
  const hx = BUG[0] + tg[0] * 13, hy = BUG[1] + tg[1] * 13;
  for (let k = 0; k < 3; k++) {
    const p = ((t * 9 / LOOP + k / 3) % 1 + 1) % 1;
    const n = p < 0.34 ? 4 : p < 0.68 ? 5 : 6;
    const a = Math.round(255 * Math.min(1, p * 5, (1 - p) * 2.5));
    glyphZ(pix, Math.round(hx - 4 - p * 16 + Math.sin(p * 6 + k) * 2), Math.round(hy + 7 + p * 26), n, [226, 232, 255], a);
  }
  // 水珠上的高光偶尔闪一下
  const tw = Math.sin(t * TAU * 4 / LOOP);
  if (tw > 0.75) {
    const x = Math.round(DROP[0] - DROP[2] * 0.35), y = Math.round(DROP[1] + DROP[2] * 0.38);
    for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, 0], [1, 0], [0, -1], [0, 1]]) pix.set(x + ox, y + oy, [255, 255, 255], Math.abs(ox) + Math.abs(oy) > 1 ? 150 : 255);
  }
}

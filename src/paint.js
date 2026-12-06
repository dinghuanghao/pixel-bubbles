// 软件像素画笔：在一块 RGBA 缓冲上逐像素作画（y 向上，与世界坐标一致），每帧上传成纹理。
// 泡泡水罐子、各种吹泡泡工具、瓢虫都在这里“手绘”。
import { RECIPES, recipeColor } from './film.js';

const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x, y) => B4[(x & 3) + (y & 3) * 4];
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

export class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); }
  clear() { this.d.fill(0); }
  set(x, y, c, a = 255) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const o = (y * this.w + x) * 4, d = this.d;
    if (a >= 255) { d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; return; }
    const k = a / 255, da = d[o + 3] / 255;
    const oa = k + da * (1 - k);
    if (oa <= 0) return;
    d[o] = (c[0] * k + d[o] * da * (1 - k)) / oa;
    d[o + 1] = (c[1] * k + d[o + 1] * da * (1 - k)) / oa;
    d[o + 2] = (c[2] * k + d[o + 2] * da * (1 - k)) / oa;
    d[o + 3] = oa * 255;
  }
  rect(x0, y0, x1, y1, c, a = 255) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c, a); }
  line(x0, y0, x1, y1, c, a = 255) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (let i = 0; i < 2000; i++) {
      this.set(x0, y0, c, a);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  // 在包围盒内逐像素调用 f(x,y) → null 或 [r,g,b,(a)]
  shade(x0, y0, x1, y1, f) {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(this.w - 1, Math.ceil(x1)); y1 = Math.min(this.h - 1, Math.ceil(y1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = f(x, y);
      if (c) this.set(x, y, c, c[3] ?? 255);
    }
  }
}

// ------------------------------------------------------------------ 泡泡水罐子
export const JAR_COUNT = RECIPES.length;
export const JAR_TOP = 25;                       // 罐口高度
// 摆出来的罐子：JARS 里是配方编号，按顺序从左到右排。没摆出来的配方 jarX 返回一个画面外的位置
let JARS = RECIPES.map((_, i) => i), JAR_X0 = 42;
export const jarX = (i) => { const k = JARS.indexOf(i); return k < 0 ? -9999 : JAR_X0 + k * 36; };
const OUTLINE = [22, 14, 44];

// 某配方液体在 (x,y,t) 处的颜色：沿高度走一段色带并缓慢流动
function liquidColor(rec, x, y, t) {
  const fx = RECIPES[rec].fx;
  const flow = Math.sin(x * 0.45 + t * 1.3) * 60 + Math.sin(y * 0.7 - t * 0.9 + x * 0.2) * 50;
  let opd = 420 + y * 34 + flow + t * 30;
  opd = Math.floor(opd / 90) * 90;                 // 平涂色带
  let c = recipeColor(rec, ((opd % 1700) + 1700) % 1700 + 300);
  if (fx === 1) {                                   // 欧泊：深底上的彩斑
    const cell = Math.floor((x + Math.sin(y * 0.8) * 1.5) / 4) * 7 + Math.floor(y / 3) * 13;
    const h = hash(cell);
    if (h > 0.5 && Math.sin(t * 1.6 + h * 40) > -0.2) c = recipeColor(0, 350 + hash(cell + 3) * 1300);
  }
  if (fx === 2 && hash(x * 13 + y * 57) > 0.9 && Math.sin(t * 3 + x * 2.1 + y) > 0.2) c = [255, 255, 255];
  return c;
}

export function drawJars(pix, t, dips) {
  // 玻璃搁板
  pix.rect(0, 0, pix.w - 1, 2, [18, 12, 40], 215);
  pix.rect(0, 3, pix.w - 1, 3, [150, 130, 220], 150);
  for (let i = 0; i < JAR_COUNT; i++) {
    const cx = jarX(i), hw = 13, y0 = 4, y1 = JAR_TOP;
    if (cx < 0) continue;
    const wob = dips && dips[i] ? dips[i] : 0;    // 被蘸时液面晃动
    for (let y = y0; y <= y1; y++) {
      for (let x = cx - hw - 1; x <= cx + hw + 1; x++) {
        const ax = Math.abs(x - cx);
        const lip = y >= y1 - 1;                   // 罐口外翻的唇边
        const w = lip ? hw + 1 : hw - (y <= y0 + 1 ? (y0 + 2 - y) : 0);
        if (ax > w) continue;
        const edge = ax === w || y === y0 || (lip && (y === y1 || ax >= hw));
        const level = 18 + Math.round(Math.sin(x * 0.9 + t * 5) * wob * 2 + Math.sin(x * 0.5 + t * 1.7) * 0.6);
        if (edge) { pix.set(x, y, lip ? [226, 232, 255] : [170, 180, 235], lip ? 255 : 235); continue; }
        if (y <= level) {
          let c = liquidColor(i, x, y, t);
          if (y === level) c = mixc(c, [255, 255, 255], 0.55);          // 液面高光
          else if (ax >= w - 2) c = mul(c, 0.72);                       // 罐壁处压暗
          if (x - cx === -hw + 3 && y > y0 + 2) c = mixc(c, [255, 255, 255], 0.45); // 玻璃竖向高光
          pix.set(x, y, c);
        } else {
          pix.set(x, y, [200, 215, 255], x - cx === -hw + 3 ? 120 : 46); // 罐内空的部分：淡淡的玻璃
        }
      }
    }
    // 罐内上浮的小气泡
    for (let k = 0; k < 3; k++) {
      const ph = (t * (0.35 + 0.1 * k) + hash(i * 9 + k)) % 1;
      const bx = cx - 7 + Math.floor(hash(i * 5 + k * 3) * 14), by = y0 + 2 + Math.floor(ph * 13);
      pix.set(bx, by, [255, 255, 255], 190);
    }
    pix.rect(cx - hw + 1, y0 - 1, cx + hw - 1, y0 - 1, OUTLINE, 160);
  }
}

// ------------------------------------------------------------------ 工具
export const TOOLS = [
  { id: 'straw', name: '吸管', kind: 'single', maxR: 30, grow: 34, cost: 0.2, pokeR: 6.5, neckR: 4, lobe: 0, head: 0 },
  { id: 'ring', name: '大圆环', kind: 'single', maxR: 40, grow: 60, cost: 0.24, pokeR: 9, neckR: 11, lobe: 0, head: 8 },
  { id: 'flower', name: '连珠花洒', kind: 'stream', maxR: 10, grow: 0, cost: 0.3, pokeR: 11, neckR: 3, lobe: 0, head: 11 },
  { id: 'star', name: '星星魔杖', kind: 'single', maxR: 30, grow: 38, cost: 0.22, pokeR: 9, neckR: 9, lobe: 0.24, head: 12 },
];
const HANDLE = [
  { a: hex('#f7f0e0'), b: hex('#fa8fb8') },
  { a: hex('#bff3e0'), b: hex('#58c9b0') },
  { a: hex('#e3d4ff'), b: hex('#a98bf0') },
  { a: hex('#fff3c4'), b: hex('#ffc94a') },
];
const GOLD = hex('#ffd45e'), GOLD_D = hex('#b97a1c'), GOLD_L = hex('#fff6c9');

// 工具上挂着的那层泡泡水的颜色（按蘸到的配方比例混色）
function loadColor(sim, x, y, t) {
  const m = sim.loadMix();
  if (!m) return null;
  const useB = m.mix > 0 && hash(Math.floor(x / 2) * 31 + Math.floor(y / 2) * 17 + Math.floor(t * 4)) < m.mix;
  const rec = useB ? m.rowB : m.rowA;
  const opd = 500 + Math.floor((x * 23 + y * 37 + t * 160) / 110) * 110;
  return recipeColor(rec, (opd % 1500) + 350);
}

export function drawTool(pix, sim, t) {
  const tool = TOOLS[sim.tool], hc = HANDLE[sim.tool];
  const dx = sim.pipeDir.x, dy = sim.pipeDir.y, nx = -dy, ny = dx;
  const tip = sim.tip, hw = sim.pipeR;
  const endU = -tool.head;                       // 手柄止于头部后缘
  const loaded = sim.loadTotal > 0.01;
  // 手柄
  const bx0 = Math.min(tip.x, sim.pipeBase.x) - 6, bx1 = Math.max(tip.x, sim.pipeBase.x) + 6;
  const by0 = Math.min(tip.y, sim.pipeBase.y) - 6, by1 = Math.max(tip.y, sim.pipeBase.y) + 6;
  pix.shade(bx0, by0, bx1, by1, (x, y) => {
    const rx = x + 0.5 - tip.x, ry = y + 0.5 - tip.y;
    const u = rx * dx + ry * dy, v = rx * nx + ry * ny;
    if (u > endU || Math.abs(v) > hw) return null;
    if (Math.abs(v) > hw - 1 || u > endU - 1) return OUTLINE;
    const vv = v / hw;
    let base = Math.floor((u * 0.8 + v * 1.3) / 5) & 1 ? hc.b : hc.a;
    if (u > endU - 8 && u < endU - 5) base = GOLD;
    if (sim.tool === 0) {
      // 吸管里吸上来的那一截泡泡水
      const fill = 4 + sim.loadTotal * 34;
      if (loaded && u > endU - fill) { const lc = loadColor(sim, x, y, t); if (lc) base = mixc(base, lc, 0.75); }
    }
    const sh = vv > 0.25 ? 1 : vv > -0.4 ? 0.84 : 0.6;
    return mul(base, sh);
  });
  // 头部
  if (sim.tool === 0) {
    if (loaded) { const lc = loadColor(sim, tip.x, tip.y, t) || [140, 200, 240]; pix.set(tip.x + dx, tip.y + dy, mixc(lc, [255, 255, 255], 0.4)); }
    return;
  }
  const ringShape = (x, y) => {
    const rx = x + 0.5 - tip.x, ry = y + 0.5 - tip.y;
    const u = rx * dx + ry * dy, v = rx * nx + ry * ny;
    if (sim.tool === 1) return Math.hypot(u / 8.5, v / 13) * 13 - 13;            // 斜看的椭圆环
    if (sim.tool === 3) {                                                        // 五角星框
      const ang = Math.atan2(v, u), r = Math.hypot(u, v);
      const k = Math.abs((((ang / (Math.PI * 2)) * 5 + 0.25) % 1 + 1) % 1 - 0.5) * 2;   // 0 尖 → 1 凹
      return r - (13 - 6.5 * k);
    }
    // 花洒：五个小环围成一朵花，花心一颗金珠
    if (Math.hypot(u, v) < 2.3) return -0.6;
    let uni = 1e9, ring = 1e9;
    for (let k = 0; k < 5; k++) {
      const a = Math.PI + k * Math.PI * 0.4;
      const dk = Math.hypot(u - Math.cos(a) * 7, v - Math.sin(a) * 7) - 4.2;
      uni = Math.min(uni, dk); ring = Math.min(ring, Math.abs(dk + 0.8));
    }
    if (ring < 0.85) return -0.6;          // 金环
    if (uni > 0.2) return uni;             // 外轮廓 / 环外
    return ring < 1.7 ? -2.0 : -5;         // 内描边 / 皂膜
  };
  pix.shade(tip.x - 18, tip.y - 18, tip.x + 18, tip.y + 18, (x, y) => {
    const d = ringShape(x, y);
    if (d > 1.2) return null;
    if (d > 0.2) return OUTLINE;
    if (d > -1.6) {
      const lit = (x - tip.x) * -0.5 + (y - tip.y) * 0.6 > 2;
      return lit ? GOLD_L : d > -0.8 ? GOLD : GOLD_D;
    }
    if (d > -2.4) return OUTLINE;
    if (!loaded) return null;
    // 环里绷着的皂膜：按存量抖动出透明度，带流动的色带
    const lc = loadColor(sim, x, y, t);
    if (!lc) return null;
    const a = 110 + 120 * Math.min(1, sim.loadTotal * 1.5);
    return bayer(x, y) < 0.35 + sim.loadTotal * 0.6 ? [lc[0], lc[1], lc[2], a] : null;
  });
  if (sim.tool === 3) {                          // 星星魔杖自带的闪光
    const k = Math.floor(t * 6) % 6;
    if (k < 3) { const px = tip.x - 9 + k * 3, py = tip.y + 11 - k * 2; pix.set(px, py, [255, 255, 255]); pix.set(px + 1, py, GOLD_L); pix.set(px - 1, py, GOLD_L); pix.set(px, py + 1, GOLD_L); pix.set(px, py - 1, GOLD_L); }
  }
}

// ------------------------------------------------------------------ 七星瓢虫（俯视，约 22×16 像素）
// puff：0..1，背壳鼓起来的程度（睡着时的呼吸）
export function drawLadybug(pix, cx, cy, ang, t, walking, puff = 0) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const RED = hex('#e3262b'), RED_L = hex('#ff7a5c'), RED_D = hex('#9a1420'), BLK = hex('#1a1022'), WHT = [255, 250, 240];
  const step = walking ? Math.floor(t * 7) % 2 : 0;
  // 影子
  pix.shade(cx - 16, cy - 18, cx + 18, cy + 12, (x, y) => {
    const rx = x - cx - 3, ry = y - cy + 4;
    const u = rx * ca + ry * sa, v = -rx * sa + ry * ca;
    return (u / 11) ** 2 + (v / 8) ** 2 < 1 && bayer(x, y) < 0.6 ? [8, 50, 34, 150] : null;
  });
  // 六条腿（两帧交替）
  const legs = [[5, 1], [0, 1], [-5, 1], [5, -1], [0, -1], [-5, -1]];
  legs.forEach(([lu, side], i) => {
    const sw = ((i + (side > 0 ? 0 : 1)) % 2 === step ? 1.6 : -1.6) * (walking ? 1 : 0);
    const u0 = lu, v0 = side * 6, u1 = lu + sw + (lu > 0 ? 1.5 : lu < 0 ? -1.5 : 0), v1 = side * 10.5;
    pix.line(cx + u0 * ca - v0 * sa, cy + u0 * sa + v0 * ca, cx + u1 * ca - v1 * sa, cy + u1 * sa + v1 * ca, BLK);
  });
  // 触角
  for (const side of [1, -1]) {
    const wig = Math.sin(t * 5 + side) * 0.8;
    const u0 = 11, v0 = side * 1.5, u1 = 14.5, v1 = side * (4 + wig);
    pix.line(cx + u0 * ca - v0 * sa, cy + u0 * sa + v0 * ca, cx + u1 * ca - v1 * sa, cy + u1 * sa + v1 * ca, BLK);
  }
  const spots = [[3.2, 0, 2.3], [1.5, 4.6, 2.1], [1.5, -4.6, 2.1], [-3.2, 3.6, 2.2], [-3.2, -3.6, 2.2], [-7.0, 1.9, 1.5], [-7.0, -1.9, 1.5]];
  pix.shade(cx - 15, cy - 15, cx + 15, cy + 15, (x, y) => {
    const rx = x + 0.5 - cx, ry = y + 0.5 - cy;
    const u = rx * ca + ry * sa, v = -rx * sa + ry * ca;
    // 头
    if ((u - 10.5) ** 2 / 6 + v ** 2 / 9 < 1) return Math.abs(Math.abs(v) - 1.6) < 0.7 && u > 10.6 ? WHT : BLK;
    // 前胸背板：黑底两块白斑
    const pr = ((u - 6.5) / 4.2) ** 2 + (v / 6.2) ** 2;
    const el = ((u + 1.5) / (9.6 + 0.45 * puff)) ** 2 + (v / (7.6 + 0.75 * puff)) ** 2;
    if (pr < 1 && u > 4.2 && el >= 0.86) return Math.abs(Math.abs(v) - 3.9) < 1.3 && u > 5.6 ? WHT : BLK;
    if (el >= 1) return null;
    if (el > 0.86) return BLK;                                      // 鞘翅轮廓
    if (Math.abs(v) < 0.55 && u < 5.5) return RED_D;                // 鞘翅合缝
    for (const [su, sv, sr] of spots) if ((u - su) ** 2 + (v - sv) ** 2 < sr * sr) return BLK;
    // 球面明暗：光从右上来
    const lx = rx * 0.55 + ry * 0.75;
    if ((rx - 2.5) ** 2 + (ry - 3.2 - 0.6 * puff) ** 2 < 3.2 + 0.9 * puff) return [255, 236, 226];   // 高光点
    if (lx > 3.2) return RED_L;
    if (lx < -3.6) return bayer(x, y) < 0.7 ? RED_D : RED;
    return RED;
  });
}

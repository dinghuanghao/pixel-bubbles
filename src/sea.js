// 自绘场景：黄昏的海边。太阳刚落到海平线，天从橘粉一路沉到靛蓝，海面上一道暖色的碎光。
// 画面用干净的平涂色带（不加颗粒、不做抖动），整体压得比较深，让泡泡的颜色跳出来。
// 风景画一次存成底图；海面碎光、浪花和海鸥每帧重画。
import { hex, hash } from './paint.js';
import { W, H } from './sim.js';

const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function ramp(stops, t) {
  t = Math.max(0, Math.min(0.9999, t)) * (stops.length - 1);
  const i = Math.floor(t);
  return mixc(stops[i], stops[i + 1], t - i);
}

const SKY = ['#ffc79c', '#f79aa2', '#c979bd', '#8562bd', '#5148a6', '#33388c', '#222a72', '#171d58'].map(hex);   // 地平线 → 天顶
const SEA = ['#3b4596', '#333c8a', '#2c347e', '#283074', '#2f3380'].map(hex);                                    // 近岸 → 地平线
const SAND = hex('#3f3a6c'), SAND_WET = hex('#565290'), FOAM = hex('#ece6ff'), FOAM_S = hex('#b9b0ea');
const SUN = hex('#fff0c4'), GLINT = hex('#ffd9b0'), GLINT_S = hex('#f5a8a6');

export const HORIZON = 92, SHORE = 44;
let SUN_X = 366;

// ---------------------------------------------------------------- 风景（底图）
let glints = [], stars = [];
export function paintSea(pix) {
  // 横向位置按画面宽度等比摆（16:9 和方形版共用一套）
  const kx = W / 480;
  SUN_X = Math.round(366 * kx);
  const clouds = [[300, 106, 30, 3.5], [330, 110, 40, 3], [408, 104, 26, 3], [436, 108, 20, 2.5], [196, 103, 22, 2.5], [84, 108, 28, 3], [120, 104, 16, 2]].map(([x, y, rx, ry]) => [x * kx, y, rx * Math.sqrt(kx), ry]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c;
    if (y >= HORIZON) {
      // 天：一条一条干净的色带，靠近落日的地方暖色抬得更高
      let v = Math.pow((y - HORIZON) / (H - HORIZON), 0.62);
      const glow = Math.max(0, 1 - Math.hypot((x - SUN_X) / 2.4, y - HORIZON) / 120);
      v -= glow * glow * 0.3;
      c = ramp(SKY, Math.floor(v * 18 + 0.5) / 18);
      for (const [cx, cy, rx, ry] of clouds) {
        const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (e < 1 && y >= cy - 0.5) c = mixc(hex('#7a5aa8'), hex('#ffb7a0'), Math.max(0, 1 - Math.abs(x - SUN_X) / 190));   // 逆光的薄云，云底是平的
      }
      // 半沉进海里的太阳
      const ds = Math.hypot(x + 0.5 - SUN_X, y + 0.5 - HORIZON);
      if (ds < 11) c = SUN; else if (ds < 13) c = mixc(SUN, c, 0.5);
    } else if (y >= SHORE - 6) {
      // 海：近岸稍亮，地平线上压一道暖色的反光
      const v = (y - SHORE) / (HORIZON - SHORE);
      c = ramp(SEA, Math.floor(Math.pow(Math.max(0, v), 0.8) * 8 + 0.5) / 8);
      if (y >= HORIZON - 2) c = mixc(c, hex('#c98aa8'), 0.45 * Math.max(0, 1 - Math.abs(x - SUN_X) / 200));
    } else {
      c = y > 24 ? SAND_WET : SAND;       // 沙滩：刚退过水的一带反着天光
    }
    pix.set(x, y, c);
  }
  // 天顶的几颗早星
  stars = [];
  for (let k = 0; k < 46; k++) {
    const x = Math.floor(hash(k * 5.3 + 1) * W), y = 150 + Math.floor(hash(k * 8.7 + 2) * (H - 152));
    stars.push({ x, y, ph: hash(k * 3.1) * 6.283, big: hash(k * 9.9) > 0.86 });
  }
  // 海面碎光：集中在落日下方那一道，越近岸铺得越开
  glints = [];
  for (let k = 0; k < 2200; k++) {
    const y = SHORE + 1 + Math.floor(hash(k * 3.71) * (HORIZON - SHORE - 2));
    const near = 1 - (y - SHORE) / (HORIZON - SHORE);
    const x = Math.floor(hash(k * 9.13 + 4) * W);
    const spread = 12 + near * 70;
    const dens = Math.exp(-(((x - SUN_X) / spread) ** 2)) * 0.62 + 0.012;
    if (hash(k * 5.77 + 9) > dens) continue;
    glints.push({ x, y, len: 1 + Math.floor(hash(k * 2.3) * (1 + near * 3.2)), ph: hash(k * 7.9) * 6.283, sp: 1.2 + hash(k * 4.1) * 2.6, warm: Math.abs(x - SUN_X) < spread * 1.2 });
  }
}

// ---------------------------------------------------------------- 每帧重画的部分
export function animateSea(pix, t) {
  for (const s of stars) {
    const k = Math.sin(t * 1.3 + s.ph);
    if (k < -0.3) continue;
    const c = k > 0.5 ? [255, 250, 240] : [190, 190, 235];
    pix.set(s.x, s.y, c);
    if (s.big && k > 0.6) { pix.set(s.x - 1, s.y, [150, 150, 215]); pix.set(s.x + 1, s.y, [150, 150, 215]); pix.set(s.x, s.y - 1, [150, 150, 215]); pix.set(s.x, s.y + 1, [150, 150, 215]); }
  }
  // 海面碎光一闪一闪
  for (const g of glints) {
    const s = Math.sin(t * g.sp + g.ph);
    if (s < 0.1) continue;
    const c = g.warm ? (s > 0.6 ? SUN : GLINT) : (s > 0.6 ? GLINT_S : hex('#6d6fc0'));
    for (let k = 0; k < g.len; k++) pix.set(g.x + k, g.y, c);
  }
  // 浪花：一道白沫沿着岸线慢慢涌上来又退下去
  for (let x = 0; x < W; x++) {
    const edge = Math.round(SHORE - 7 + 4.5 * Math.sin(t * 0.55 + x * 0.013) + 2.2 * Math.sin(x * 0.071 + t * 0.9));
    const top = Math.round(SHORE + 1.5 + 1.5 * Math.sin(x * 0.05 + t * 0.7) + Math.sin(x * 0.11 + t * 1.1));
    for (let y = edge - 3; y <= top + 1; y++) {
      if (y < edge) pix.set(x, y, SAND_WET);
      else if (y <= top) pix.set(x, y, y >= top - 1 && y > edge + 1 ? FOAM_S : FOAM);
      else pix.set(x, y, FOAM_S);
    }
  }
  // 远处两只海鸥慢慢飘过（逆光的剪影）
  for (let k = 0; k < 2; k++) {
    const gx = Math.round(((250 * W / 480 + k * 34 + t * (2.2 + k * 0.5)) % (W + 40)) - 20), gy = Math.round(150 - k * 11 + Math.sin(t * 0.5 + k * 2) * 3);
    const up = Math.sin(t * 5.2 + k * 1.7) > 0 ? 1 : 0;
    const c = hex('#2a2466');
    pix.set(gx, gy, c); pix.set(gx - 1, gy + up, c); pix.set(gx + 1, gy + up, c); pix.set(gx - 2, gy + (up ? 2 : 0), c); pix.set(gx + 2, gy + (up ? 2 : 0), c);
  }
}

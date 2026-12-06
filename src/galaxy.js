// 自绘场景：银河。从地面仰望，一条光带从左下斜贯到右上：中段是偏暖的核心，
// 一道暗色的尘埃裂隙顺着光带劈开它，两侧挂着青、品红、紫的星云色斑，脚下是一线山影。
// 画面用有限调色板的平涂色带（边界只用一点 Bayer 有序抖动咬合，不加任何随机颗粒），
// 整体压得很暗，让泡泡的虹彩跳出来。底图画一次；星星闪烁、流星和星云闪点每帧覆盖几百个像素。
import { hex, hash, bayer } from './paint.js';
import { W, H } from './sim.js';

// 动的东西的周期都取 26.67 秒（循环短片的长度）的整数分之一，首尾能接上
const LOOP = 1600 / 60, TAU = Math.PI * 2;

// 夜空 → 光带 → 核心：8 级亮度（0–5 是夜空和光带，6–7 只出现在核心）
const RAMP = ['#04051a', '#070a26', '#0b1034', '#111842', '#1a2152', '#262e63', '#46375e', '#6a5864'].map(hex);
// 星云色斑：每种三级（暗 / 中 / 亮），盖在光带的对应亮度上
const NEB = {
  cyan: ['#082338', '#0c3349', '#10445a'].map(hex),
  magenta: ['#220a30', '#3a1042', '#541852'].map(hex),
  purple: ['#160e40', '#261860', '#382278'].map(hex),
};
const DUST = hex('#0d0a1e'), DUST_L = hex('#151230'), GOLD = hex('#483424');   // 尘埃裂隙：偏暖的暗色；贴着核心的缝边透出一点暖金
const GROUND = hex('#020309'), GROUND_L = hex('#05071a');      // 山影
// 星星：暗 / 中 / 亮 / 暖 / 冷 / 十字的臂
const ST_DIM = hex('#565c8c'), ST_MID = hex('#9aa0cc'), ST_HI = hex('#eef0ff'), ST_WARM = hex('#ffdfb4'), ST_COOL = hex('#b4d6ff'), ST_ARM = hex('#6c74ac');

// 用 hash 搭的平滑值噪声（低频，只用来让色带的边缘不那么规则；量化之后仍是干净的色块）
const lat = (ix, iy, s) => hash(ix * 57.31 + iy * 131.73 + s * 17.17);
function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = lat(ix, iy, s), b = lat(ix + 1, iy, s), c = lat(ix, iy + 1, s), d = lat(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x, y, s) => vnoise(x, y, s) * 0.65 + vnoise(x * 2.1, y * 2.1, s + 5) * 0.35;
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 光带的轴线：从左下 (0.06W, 36) 到右上 (0.94W, 214)，核心在中点略偏下。
// 两种画幅共用一套：宽的那版光带躺得更平、更长，方形版更陡，但都完整地斜贯画面。
let CX = 0, CY = 0, DX = 1, DY = 0, HALF = 1;
function layout() {
  const ax = 0.06 * W, ay = 36, bx = 0.94 * W, by = 214;
  const len = Math.hypot(bx - ax, by - ay);
  DX = (bx - ax) / len; DY = (by - ay) / len; HALF = len / 2;
  CX = ax + (bx - ax) * 0.5; CY = ay + (by - ay) * 0.48;
}
// 沿轴 un（-1..1）、垂直偏移 v（像素，>0 在光带上侧）→ 画面坐标
const at = (un, v) => [Math.round(CX + DX * un * HALF - DY * v), Math.round(CY + DY * un * HALF + DX * v)];

// 星云色斑：[沿轴位置 un, 垂直偏移 v, 半径, 颜色]
const BLOBS = [
  [-0.5, 12, 30, 'cyan'], [0.5, -13, 26, 'cyan'],
  [-0.22, -17, 26, 'magenta'], [0.3, 17, 25, 'magenta'],
  [-0.8, -4, 30, 'purple'], [0.76, 6, 28, 'purple'], [0.02, 24, 20, 'purple'],
];

// 山影的轮廓：几道缓坡叠在一起，留在罐子那一排的上沿附近
const ridge = (x) => 31 + 7 * Math.sin(x * 0.021 + 0.8) + 4 * Math.sin(x * 0.047 + 2.1) + 2 * Math.sin(x * 0.113 + 4);

// ---------------------------------------------------------------- 底图
let twinkles = [], sparks = [];
export function paintGalaxy(pix) {
  layout();
  const blobs = BLOBS.map(([un, v, r, k]) => ({ u: un * HALF, v, r, c: NEB[k] }));
  // 山脊上的几棵小松树（剪影）
  const trees = [];
  for (let k = 0; k < Math.round(W / 34); k++) trees.push({ x: Math.floor(hash(k * 6.1 + 3) * W), h: 5 + Math.floor(hash(k * 2.7 + 1) * 6) });

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const rg = ridge(x);
    if (y < rg) { pix.set(x, y, y > rg - 2 ? GROUND_L : GROUND); continue; }
    const b = bayer(x, y) - 0.5;
    const px = x + 0.5 - CX, py = y + 0.5 - CY;
    const u = px * DX + py * DY, v = -px * DY + py * DX, un = u / HALF;
    // 光带：中段鼓、两头细，越往两端越淡；顶上留给字幕的那一带再压一道
    const wv = 24 * (1 - 0.35 * Math.min(1, Math.abs(un))) + 8 * Math.exp(-((un / 0.32) ** 2));
    const fade = (1 - 0.9 * sstep(0.7, 1.3, Math.abs(un))) * (1 - 0.85 * sstep(186, 222, y));
    const tex = 0.5 + 0.95 * fbm(u / 30, v / 11, 1);                       // 顺着光带拉长的云絮
    let band = Math.exp(-(Math.abs(v / wv) ** 1.6)) * (0.6 + 0.4 * Math.exp(-((un / 0.5) ** 2))) * fade * tex;
    band = Math.min(1, band);
    const core = Math.exp(-((u / 44) ** 2) - ((v / 11) ** 2)) * (0.72 + 0.56 * fbm(u / 20, v / 8, 7));
    // 尘埃裂隙：一道弯弯曲曲的主缝，右半边再分出一条细的岔
    const v0 = -2 + 6 * Math.sin(u / 36 + 1) + 12 * (fbm(u / 48, 0.5, 3) - 0.5);
    const wd = 2.6 + 4.2 * vnoise(u / 24, 2.5, 4);
    const dfade = 1 - sstep(0.6, 1.1, Math.abs(un));
    let dust = Math.exp(-(((v - v0) / wd) ** 2)) * dfade;
    const v1 = v0 + 8 + 5 * Math.sin(u / 25 + 2);
    dust = Math.max(dust, Math.exp(-(((v - v1) / 2.4) ** 2)) * sstep(0, 0.25, un) * dfade * 0.85);
    const v2 = v0 - 9 - 4 * Math.sin(u / 21 + 0.5);
    dust = Math.max(dust, Math.exp(-(((v - v2) / 2) ** 2)) * sstep(-0.1, -0.35, un) * (1 - sstep(0.55, 0.8, -un)) * 0.8);
    // 夜空本身：贴着光带有一圈很暗的晕
    let I = 0.05 + 0.08 * sstep(120, 36, y) + 0.13 * Math.exp(-((v / 50) ** 2)) * fade + band * 0.6;
    I *= 1 - 0.8 * dust;
    let lev = Math.max(0, Math.min(5, Math.floor(I * 8 + b * 0.5)));
    // 核心：在光带上再叠两级偏暖的亮色，最亮的一级只留中间一小条
    const cl = core * (1 - 0.8 * dust) + b * 0.07;
    if (cl > 0.5) lev = 7; else if (cl > 0.3) lev = 6; else if (cl > 0.2) lev = 5;
    let c = RAMP[lev];
    const lit = band * 0.6 + core * 0.42;                                    // 没被尘埃遮住时这里有多亮
    if (dust > 0.5 && lit > 0.26) c = dust > 0.78 ? DUST : DUST_L;
    else if (dust > 0.2 && core > 0.3 && lev <= 5) c = GOLD;
    else if (lev >= 2 && lev <= 5) {
      // 星云色斑：边缘用噪声咬成不规则的形状，最外一圈用抖动和夜空咬合
      for (const k of blobs) {
        const m = 1 - Math.hypot((u - k.u) / 1.5, v - k.v) / k.r + (fbm(u / 20, v / 10, 11) - 0.5) * 1.1;
        if (m <= 0 || (m < 0.12 && b > 0)) continue;
        c = k.c[Math.max(0, (lev <= 2 ? 0 : lev === 3 ? 1 : 2) - (m < 0.22 ? 1 : 0))];
        break;
      }
    }
    pix.set(x, y, c);
  }
  for (const tr of trees) {
    const y0 = Math.floor(ridge(tr.x));
    for (let k = 0; k < tr.h; k++) { const hw = Math.floor((tr.h - k) / 3); pix.rect(tr.x - hw, y0 + k, tr.x + hw, y0 + k, GROUND); }
  }

  // 星星：离散的 1 像素点，光带里更密；亮星和大星交给 animate 去闪
  twinkles = [];
  const n = Math.round(W * H / 80);
  for (let k = 0; k < n; k++) {
    const x = Math.floor(hash(k * 3.71 + 1) * W), y = Math.floor(hash(k * 8.13 + 2) * H);
    if (y < ridge(x) + 2 || y < 36) continue;
    const px = x - CX, py = y - CY, u = px * DX + py * DY, v = -px * DY + py * DX;
    const dens = 0.26 + 0.74 * Math.exp(-((v / 30) ** 2)) * (1 - sstep(0.6, 1.1, Math.abs(u / HALF)));
    if (hash(k * 5.77 + 9) > dens * (y >= 205 ? 0.5 : 1)) continue;
    const h = hash(k * 9.91 + 4), tintH = hash(k * 2.33 + 6);
    if (h < 0.7) pix.set(x, y, ST_DIM);
    else if (h < 0.9) pix.set(x, y, ST_MID);
    else {
      const col = tintH < 0.2 ? ST_WARM : tintH < 0.4 ? ST_COOL : ST_HI;
      const big = h > 0.972 && x > 1 && x < W - 2;
      pix.set(x, y, big ? col : ST_MID);
      if (twinkles.length < 90) twinkles.push({ x, y, col, big, ph: hash(k * 3.1 + 8) * TAU, n: 9 + Math.floor(hash(k * 4.3 + 5) * 14) });
    }
  }
  // 星云里的几处闪点
  sparks = [[-0.46, 13], [0.5, -15], [-0.22, -20], [0.3, 20], [0.72, 6], [-0.7, -4]].map(([un, v], k) => {
    const [x, y] = at(un, v);
    return { x, y, ph: hash(k * 7.3 + 2) * TAU, n: 5 + k };
  });
}

// ---------------------------------------------------------------- 每帧覆盖的部分
export function animateGalaxy(pix, t) {
  // 星星闪烁：各有各的相位和快慢
  for (const s of twinkles) {
    const k = Math.sin(t * TAU * s.n / LOOP + s.ph);
    if (k < -0.45) { pix.set(s.x, s.y, s.big ? ST_MID : ST_DIM); continue; }
    if (k > 0.2) pix.set(s.x, s.y, s.col);
    if (s.big && k > 0.2) {
      const a = k > 0.7 ? ST_MID : ST_ARM;
      pix.set(s.x - 1, s.y, a); pix.set(s.x + 1, s.y, a); pix.set(s.x, s.y - 1, a); pix.set(s.x, s.y + 1, a);
    }
  }
  // 星云里的闪点：偶尔亮一下
  for (const s of sparks) {
    const k = Math.sin(t * TAU * s.n / LOOP + s.ph);
    if (k < 0.93) continue;
    pix.set(s.x, s.y, ST_HI);
    if (k > 0.97) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) pix.set(s.x + ox, s.y + oy, ST_MID, 120);
  }
  // 流星：每个循环两颗，很短很淡，从左上的暗处斜着划下来
  for (let m = 0; m < 2; m++) {
    const p = (((t / LOOP - (m ? 0.68 : 0.23)) % 1) + 1) % 1 * LOOP / 0.55;   // 0..1 是划过的那半秒多
    if (p >= 1) continue;
    const x0 = (m ? 0.4 : 0.12) * W, y0 = m ? 200 : 188, len = 44;
    const a0 = Math.sin(p * Math.PI);
    for (let k = 0; k < 9; k++) {
      const d = p * len - k;
      if (d < 0) break;
      pix.set(Math.round(x0 + d * 0.9), Math.round(y0 - d * 0.44), k ? ST_COOL : ST_HI, Math.round(a0 * 190 * (1 - k / 9)));
    }
  }
}

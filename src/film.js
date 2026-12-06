// 泡泡水配方与色表。
// 每个配方是色表里的一行：横轴是光程差（OPD, nm），着色器按膜厚查色。
//  - 经典皂液：按可见光谱积分 sin²(π·OPD/λ) 得到的真实牛顿色序
//  - 宝石 / 银河 / 极光等：手调色带沿 OPD 循环，再掺一点真实干涉色保留“油膜感”

export const LUT_SIZE = 1024;
export const LUT_MAX_OPD = 2200; // nm

// fx: 0 普通；1 欧泊（彩斑）；2 银河（膜里嵌星星）；3 极光（竖向光幕）；4 珠光（柔和乳光）
export const RECIPES = [
  { id: 'classic', name: '经典皂液', fx: 0, film: 1 },
  { id: 'ruby', name: '红宝石', fx: 0, stops: ['#ff2d55', '#ff7aa8', '#c2185b', '#ffb347', '#ff4f81', '#8e1040'] },
  { id: 'emerald', name: '祖母绿', fx: 0, stops: ['#00c97b', '#7dffb0', '#0a8f5a', '#c8ff7a', '#19e0a0', '#066b4a'] },
  { id: 'sapphire', name: '蓝宝石', fx: 0, stops: ['#2f6bff', '#7fb2ff', '#1a2fb8', '#6ff0ff', '#4a52ff', '#0d1a7a'] },
  { id: 'amethyst', name: '紫水晶', fx: 0, stops: ['#a04dff', '#e0a8ff', '#6a1fd0', '#ff8ae2', '#8a6bff', '#3d0f8a'] },
  { id: 'paraiba', name: '帕拉伊巴', fx: 0, stops: ['#00e5d0', '#8affee', '#00a3c8', '#3df5a0', '#22c8ff', '#007a8a'] },
  { id: 'citrine', name: '蜜糖黄钻', fx: 0, stops: ['#ffc21a', '#fff0a0', '#ff8c1a', '#ffe066', '#ffab40', '#b85a00'] },
  { id: 'opal', name: '黑欧泊', fx: 1, stops: ['#0b1238', '#122a5a', '#0a0f2a', '#1a3a6a', '#0d1b44', '#081030'] },
  { id: 'moonstone', name: '月光石', fx: 4, stops: ['#cfe8ff', '#7fb4f0', '#f4f8ff', '#a996f0', '#9af0e0', '#5f86d0'] },
  { id: 'galaxy', name: '银河', fx: 2, stops: ['#1b0f4a', '#5a2bd6', '#ff4fd8', '#2a1a8a', '#35c8ff', '#120a33'] },
  { id: 'aurora', name: '极光', fx: 3, stops: ['#19ff9c', '#6affd8', '#0b6b5a', '#7a5cff', '#b8ff6a', '#083a4a'] },
  { id: 'sakura', name: '樱花', fx: 0, stops: ['#ffb7d5', '#fff0f6', '#ff7eb6', '#ffd9a8', '#f7a8ff', '#e86a9a'] },
];
export const NREC = RECIPES.length;

// Wyman et al. 2013 对 CIE 1931 色匹配函数的解析拟合
function cmf(l) {
  const g = (x, mu, s1, s2) => {
    const t = (x - mu) / (x < mu ? s1 : s2);
    return Math.exp(-0.5 * t * t);
  };
  return [
    1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2),
    0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1),
    1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8),
  ];
}
function xyz2rgb(X, Y, Z) {
  return [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ];
}

// 真实薄膜干涉色（显示空间 0..1）
function filmRow(sat = 1.55, lift = 0.1) {
  const samples = [];
  for (let l = 380; l <= 730; l += 5) samples.push([l, cmf(l)]);
  let wX = 0, wY = 0, wZ = 0;
  for (const [, c] of samples) { wX += c[0]; wY += c[1]; wZ += c[2]; }
  const white = xyz2rgb(wX, wY, wZ);
  const row = [];
  for (let i = 0; i < LUT_SIZE; i++) {
    const opd = (i / (LUT_SIZE - 1)) * LUT_MAX_OPD;
    let X = 0, Y = 0, Z = 0;
    for (const [l, c] of samples) {
      const s = Math.sin((Math.PI * opd) / l);
      X += s * s * c[0]; Y += s * s * c[1]; Z += s * s * c[2];
    }
    let rgb = xyz2rgb(X, Y, Z).map((v, k) => v / white[k]);
    const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    rgb = rgb.map((v) => luma + (v - luma) * sat);
    const fadeIn = Math.min(1, opd / 260); // 极薄区保持黑膜
    rgb = rgb.map((v) => Math.max(0, v) * (1 - lift) + lift * fadeIn);
    const mx = Math.max(rgb[0], rgb[1], rgb[2], 1);
    row.push(rgb.map((v) => Math.pow(Math.min(1, Math.max(0, v / mx)), 1 / 2.2)));
  }
  return row;
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// 返回 { data: Uint8Array(LUT_SIZE*NREC*4), rows: 每行的 [r,g,b] 数组（给 JS 侧画瓶子、工具用） }
export function buildRecipeLUT() {
  const film = filmRow();
  const rows = RECIPES.map((rec) => {
    if (rec.film) return film;
    const stops = rec.stops.map(hex);
    const n = stops.length;
    const period = 900; // 一轮色带对应的光程差
    const row = [];
    for (let i = 0; i < LUT_SIZE; i++) {
      const opd = (i / (LUT_SIZE - 1)) * LUT_MAX_OPD;
      const u = ((opd / period) % 1) * n;
      const a = stops[Math.floor(u) % n], b = stops[(Math.floor(u) + 1) % n];
      let f = u - Math.floor(u); f = f * f * (3 - 2 * f);
      const iri = rec.fx === 1 ? 0.0 : 0.2;   // 掺入真实干涉色
      row.push([0, 1, 2].map((k) => (a[k] + (b[k] - a[k]) * f) * (1 - iri) + film[i][k] * iri));
    }
    return row;
  });
  const data = new Uint8Array(LUT_SIZE * NREC * 4);
  rows.forEach((row, r) => row.forEach((c, i) => {
    const o = (r * LUT_SIZE + i) * 4;
    data[o] = Math.round(c[0] * 255); data[o + 1] = Math.round(c[1] * 255); data[o + 2] = Math.round(c[2] * 255); data[o + 3] = 255;
  }));
  return { data, rows };
}

let _rows = null;
// 取某配方在某光程差下的颜色（0..255），JS 侧画瓶中液体、工具上的膜、水珠时用
export function recipeColor(rec, opd) {
  if (!_rows) _rows = buildRecipeLUT().rows;
  const i = Math.max(0, Math.min(LUT_SIZE - 1, Math.round((opd / LUT_MAX_OPD) * (LUT_SIZE - 1))));
  const c = _rows[rec][i];
  return [c[0] * 255, c[1] * 255, c[2] * 255];
}

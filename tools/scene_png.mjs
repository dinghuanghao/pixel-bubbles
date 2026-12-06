// 不开浏览器，直接把某个自绘场景在时刻 t 的底图导成 PNG（画场景时快速预览用）。
//   node tools/scene_png.mjs sea 2.0 [--scale 3] [--crop x,y,w,h] [--square]   → out/shots/scene_sea_2.0.png
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCENES } from '../src/scenes.js';
import { Pix } from '../src/paint.js';
import { W, H, setSize } from '../src/sim.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
if (args.includes('--square')) setSize(480, 480);
const s = SCENES.find((q) => q.id === args[0]);
if (!s || !s.paint) throw new Error('只支持自绘场景：' + SCENES.filter((q) => q.paint).map((q) => q.id).join(' / '));
const t = +(args[1] ?? 0), scale = +opt('scale', 3);
const base = new Pix(W, H); s.paint(base);
const frame = new Pix(W, H); frame.d.set(base.d);
if (s.animate) s.animate(frame, t);
// 缓冲是 y 向上的，翻成图像的 y 向下
const out = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) out.set(frame.d.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
const crop = opt('crop', null);   // 以图像坐标（y 向下）裁切
const vf = (crop ? `crop=${crop.split(',')[2]}:${crop.split(',')[3]}:${crop.split(',')[0]}:${crop.split(',')[1]},` : '') + `scale=iw*${scale}:ih*${scale}:flags=neighbor`;
const file = path.join(root, 'out', 'shots', `scene_${s.id}_${t}.png`);
fs.mkdirSync(path.dirname(file), { recursive: true });
const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '-', '-vf', vf, '-frames:v', '1', file], { input: out });
if (r.status !== 0) throw new Error(String(r.stderr));
console.log(file);

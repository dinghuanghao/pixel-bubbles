// 交互模式冒烟测试：真实鼠标/键盘事件走一遍「蘸 → 吹 → 混合 → 换工具 → 换场景 → 戳破」，检查无报错并截图。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url'; import puppeteer from 'puppeteer-core';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.m4a': 'audio/mp4' };
const server = http.createServer((req, res) => { const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text()); });
await page.setViewport({ width: 1152, height: 700 });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?lang=zh`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.waitForFunction('window.__dbg', { timeout: 15000 });
const rect = await page.evaluate(() => { const r = document.getElementById('c').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
const W = 480, H = 270, jarX = (i) => 42 + i * 36;
const to = (x, y) => [rect.l + (x / W) * rect.w, rect.t + (1 - y / H) * rect.h];
const move = (x, y, steps = 14) => page.mouse.move(...to(x, y), { steps });
const dbg = () => page.evaluate(() => window.__dbg());
const shot = (n) => page.screenshot({ path: path.join(root, `out/shots/smoke_${n}.png`) });
const checks = [];
const check = (name, ok, extra = '') => { checks.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const dip = async (i, ms) => { await move(jarX(i), 46); await move(jarX(i), 13, 6); await wait(ms); await move(jarX(i), 50, 6); };

// 1. 没蘸泡泡水：吹不出来
await move(200, 150); await page.mouse.down(); await wait(700); await page.mouse.up();
let d = await dbg(); check('不蘸水吹不出泡泡', d.n === 0 && d.load === 0, JSON.stringify(d));
d = await dbg(); check('第一次点击后声音启动', d.audio === 'running' && d.bars > 0, `audio=${d.audio} bars=${d.bars}`);
// 2. 蘸经典 + 银河 → 混合，吹一个
await wait(1500);   // 第一次点击后页面要解码配乐，等它缓过来再测蘸水的时间
await dip(0, 600); d = await dbg(); check('蘸水后有存量', d.load > 0.3, `load=${d.load}`);
await dip(9, 350); d = await dbg(); check('两罐混合', /经典.*\+.*银河|银河.*\+.*经典/.test(d.hud), d.hud);
await move(190, 150); await page.mouse.down(); await wait(1700); await shot('blow');
d = await dbg(); check('吸管吹出泡泡', d.n === 1, `n=${d.n}`);
await page.mouse.up(); await wait(900);
// 3. 大圆环：红宝石
await page.keyboard.press('2'); await dip(1, 700); await move(230, 140); await page.mouse.down(); await wait(1800); await page.mouse.up();
d = await dbg(); check('切到大圆环并吹出', d.tool === 1 && d.n >= 2, `tool=${d.tool} n=${d.n}`);
// 4. 连珠花洒：樱花
await page.keyboard.press('3'); await dip(11, 800); await move(150, 120); await page.mouse.down(); await move(260, 170, 40); await wait(600); await page.mouse.up();
d = await dbg(); check('花洒吹出一串', d.tool === 2 && d.n >= 6, `n=${d.n}`);
// 5. 星星魔杖：极光
await page.keyboard.press('4'); await dip(10, 700); await move(120, 190); await page.mouse.down(); await wait(1500); await page.mouse.up(); await wait(500);
d = await dbg(); check('星星魔杖', d.tool === 3, `n=${d.n}`);
await shot('many');
// 6. 默认星空；B / V 切背景（像素溶解），G 切柔化
check('默认是星夜瓢虫', d.scene === 3 && /星夜瓢虫/.test(d.hud), d.hud);
await page.keyboard.press('b'); await wait(700); await shot('xfade'); await wait(1400);
d = await dbg(); check('B 换到下一个背景（银河）', d.scene === 4 && d.hud.includes('银河'), d.hud);
await shot('soft0');
await page.keyboard.press('g'); await wait(300); await shot('soft1');
await page.keyboard.press('g'); await wait(300); await shot('soft2');
d = await dbg(); check('G 背景柔化', d.soft === 1 && /深柔焦/.test(d.hud), d.hud);
await page.keyboard.press('v'); await wait(2100);
d = await dbg(); check('V 换回上一个背景', d.scene === 3, d.hud);
// 7. 全部戳破
const before = d.n; await page.keyboard.press('x'); await wait(2500);
d = await dbg(); check('X 全部戳破', d.n === 0, `${before} -> ${d.n}`);
// 曲子文件不随仓库分发：有就默认用它，没有就退回合成配乐（M 的四档里少了第一档）
const hasTrack = fs.existsSync(path.join(root, 'assets/audio/natsu.m4a'));
const pressM = async () => { await page.keyboard.press('m'); await wait(200); return dbg(); };
d = await dbg();
if (hasTrack) {
  check('默认配乐是夏の喚く', d.amode === 0 && /夏の喚く/.test(d.hud), d.hud);
  d = await pressM(); check('M 切到合成配乐', d.amode === 1 && /合成配乐/.test(d.hud), d.hud);
} else {
  check('没有曲子文件时用合成配乐', d.amode === 1 && /合成配乐/.test(d.hud), d.hud);
}
d = await pressM(); check('M 切到只有音效', d.amode === 2 && /只有音效/.test(d.hud), d.hud);
d = await pressM(); check('M 切到静音', d.amode === 3 && /静音/.test(d.hud), d.hud);
d = await pressM(); check('M 切回默认配乐', d.amode === (hasTrack ? 0 : 1), d.hud);
// 8. 自动演示里也能自己切背景
await page.keyboard.press('d'); await wait(2500);
d = await dbg(); check('演示沿用当前背景', d.demo && d.scene === 3, d.hud);
await page.keyboard.press('b'); await wait(2100); await page.keyboard.press('b'); await wait(2100);
d = await dbg(); check('演示中切背景', d.demo && d.scene === 0, d.hud);
await shot('demo');
check('页面无报错', errs.length === 0, JSON.stringify(errs));
await browser.close(); server.close();
process.exit(checks.every(Boolean) ? 0 : 1);

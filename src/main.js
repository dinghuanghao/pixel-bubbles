import { Sim, W, H, setSize } from './sim.js';
import { Renderer } from './render.js';
import { Director, SCRIPTS } from './director.js';
import { loadScenes } from './scenes.js';
import { RECIPES } from './film.js';
import { TOOLS, JAR_TOP, JAR_COUNT, jarX } from './paint.js';
import { AudioEngine, renderOffline } from './audio.js';
import { t as tr, getLang, toggleLang } from './i18n.js';

const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const q = new URLSearchParams(location.search);
const rec = q.get('rec');
// ?scripts=模块路径：额外加载一组演示脚本（导出 SCRIPTS，可选导出 SQUARE 列出要用方形画面的脚本名）
const extra = q.get('scripts') ? await import(q.get('scripts')) : null;
// 方形版（?layout=square）：480×480，和 16:9 一样宽、12 罐都在，上面多出一大片天空
const square = q.get('layout') === 'square' || !!extra?.SQUARE?.includes(rec);
if (square) setSize(480, 480);
const scenes = await loadScenes();
const R = new Renderer(canvas, W, H, scenes);
if (q.has('band')) R.band = +q.get('band');
if (q.has('levels')) R.levels = +q.get('levels');
if (q.has('soft')) R.soft = Math.max(0, Math.min(1, +q.get('soft')));
const NIGHT = scenes.findIndex((s) => s.id === 'dream');
// 默认配乐是一首现成的曲子；?music=synth 用代码合成的那首，?music=路径 换成别的文件
const TRACK = { name: '夏の喚く', url: 'assets/audio/natsu.m4a' };
const musicArg = q.get('music');
const musicUrl = musicArg === 'synth' ? null : musicArg || TRACK.url;
const sceneArg = q.has('scene') ? Math.max(0, Math.min(scenes.length - 1, +q.get('scene') || 0)) : null;

function fit() {
  // 下面两行提示（各 20px，见 index.html）加间距要留够，不然画面加文字比窗口高，居中后上下都会被裁掉
  const k = Math.max(1, Math.floor(Math.min(innerWidth / W, (innerHeight - 52) / H)));
  canvas.style.width = W * k + 'px';
  canvas.style.height = H * k + 'px';
}
addEventListener('resize', fit); fit();

const FRAME = 1 / 60;

if (rec) {
  // 录制模式：外部逐帧驱动，完全确定
  document.body.classList.add('rec');
  const script = (extra?.SCRIPTS?.[rec] || SCRIPTS[rec])();
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const sim = new Sim(script.seed, { autoPop: script.autoPop, calm: script.calm, top: script.top });
  // ?scene=N 把整段演示锁在一个背景上（不传则按脚本自己换场景）
  const dir = new Director(script, sim, sceneArg === null ? null : { scene: sceneArg, next: sceneArg, xfade: 0 });
  R.showProps = script.props;
  window.__total = Math.round(script.duration * 60);
  // 逐帧推进的同时把声音事件记到时间线上，最后离线渲染成和画面逐帧对齐的音轨
  const timeline = [];
  let frame = 0, wasBlow = false, lastNext = dir.view.next;
  const step = () => {
    dir.advance(FRAME);
    const t = frame++ / 60;
    // 脚本可以给一段时间里的破裂声单独定音量（密集连破的时候压一压）
    const duck = script.duck && t >= script.duck[0] && t < script.duck[1] ? script.duck[2] : 1;
    for (const e of sim.events) timeline.push({ ...e, t, speed: dir.speed, gain: duck });
    sim.events.length = 0;
    if (sim.blowing !== wasBlow) { wasBlow = sim.blowing; timeline.push({ type: 'blow', on: wasBlow, t }); }
    if (dir.view.next !== lastNext) { lastNext = dir.view.next; timeline.push({ type: 'scene', t }); }
  };
  window.__frame = () => {
    step();
    R.draw(sim, dir.cam, dir.view);
    return canvas.toDataURL('image/png');
  };
  // 只要音轨时不用画：把剩下的帧空跑完
  window.__simulate = () => { while (frame < window.__total) step(); return timeline.length; };
  window.__audio = async () => {
    const wav = await renderOffline({
      duration: script.duration, events: timeline, finaleTime: script.sweeps[0]?.t ?? null,
      fade: !script.loop, width: W,
      musicUrl, musicStart: +(q.get('musicstart') ?? 0), music: +(q.get('musicvol') ?? 1), sfx: +(q.get('sfxvol') ?? 1),
    });
    const r = await fetch('/__audio', { method: 'POST', body: wav });
    return { ok: r.ok, bytes: wav.byteLength, events: timeline.length };
  };
  window.__ready = true;
} else {
  let sim = new Sim((Math.random() * 1e9) | 0);
  let director = null;
  const cam = { x: W / 2, y: H / 2, zoom: 1 };
  // 默认是最干净的星空；背景由玩家自己切（自动演示时也一样）
  const view = { scene: sceneArg ?? NIGHT, next: 0, xfade: 0 };
  view.next = view.scene;
  const SOFT = [0, 0.5, 1];

  // 声音要等第一次点击 / 按键之后才能开（浏览器的规定）
  let audio = null, wasBlow = false;
  // 四档：曲子 + 音效 / 合成配乐 + 音效 / 只有音效 / 静音。曲子没加载成功时退回合成配乐
  const amodeName = (L) => [`${musicArg && musicArg !== 'synth' ? L.custom : TRACK.name} + ${L.sfx}`, `${L.synth} + ${L.sfx}`, L.sfxOnly, L.muted][amode];
  let amode = musicUrl ? 0 : 1;
  const applyAmode = () => {
    if (!audio) return;
    if (amode === 0 && !audio.external) amode = 1;
    audio.setBus(audio.ext, amode === 0 ? 1 : 0); audio.setBus(audio.music, amode === 1 ? 1 : 0); audio.setBus(audio.sfx, amode === 3 ? 0 : 1);
  };
  const initAudio = async () => {
    if (audio) { if (audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
    const ctx = new AudioContext();
    const a = new AudioEngine(ctx);
    audio = a;
    a.setBus(a.ext, 0); a.setBus(a.music, 0);
    a.start();
    if (musicUrl) {
      try { await a.loadMusic(musicUrl); a.playExternal(ctx.currentTime + 0.1); } catch (e) { console.warn('音乐文件加载失败，改用合成配乐', e); a.external = null; }
    }
    applyAmode();
  };
  addEventListener('pointerdown', initAudio);
  addEventListener('keydown', initAudio);
  let xf = null;
  const inp = { tip: { x: 100, y: 90 }, blow: false, pokes: [], tool: 0 };
  const toWorld = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: (1 - (e.clientY - r.top) / r.height) * H };
  };
  canvas.addEventListener('pointermove', (e) => { inp.tip = toWorld(e); });
  canvas.addEventListener('pointerdown', (e) => {
    inp.tip = toWorld(e);
    if (e.button === 2) inp.pokes.push(toWorld(e)); else inp.blow = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerup', () => { inp.blow = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { inp.tool = (inp.tool + (e.deltaY > 0 ? 1 : TOOLS.length - 1)) % TOOLS.length; e.preventDefault(); }, { passive: false });
  const startDemo = () => { const s = SCRIPTS.showreel(); sim = new Sim(s.seed, { autoPop: s.autoPop }); director = new Director(s, sim, view); };
  const gotoScene = (step) => { if (xf) return; view.next = (view.scene + step + scenes.length) % scenes.length; xf = { t: 0 }; if (audio) audio.scene(audio.ctx.currentTime + 0.02); };
  addEventListener('keydown', (e) => {
    if (e.code === 'Space') { inp.blow = true; e.preventDefault(); }
    if (e.key >= '1' && e.key <= String(TOOLS.length)) inp.tool = +e.key - 1;
    if (e.key === 'x') for (const b of sim.bubbles) sim.popBubble(b);
    if (e.key === 'b') gotoScene(1);
    if (e.key === 'v') gotoScene(-1);
    if (e.key === 'm') { amode = (amode + 1) % 4; applyAmode(); }
    if (e.key === 'l') switchLang();
    if (e.key === 'g') R.soft = SOFT[(SOFT.indexOf(R.soft) + 1) % SOFT.length];
    if (e.key === 'd') {
      if (director) { director = null; sim = new Sim((Math.random() * 1e9) | 0); }
      else startDemo();
    }
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space') inp.blow = false; });

  // 画面下面的两行字：一行状态、一行操作提示，都跟着语言走
  const hint = document.getElementById('hint'), langBtn = document.getElementById('lang');
  function applyLang() {
    const L = tr();
    document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
    document.title = L.title;
    hint.replaceChildren(...L.hint.map((x) => Object.assign(document.createElement('span'), { textContent: x })));
    langBtn.textContent = L.other;
    updateHud();
  }
  function switchLang() { toggleLang(); applyLang(); }
  langBtn.addEventListener('click', switchLang);
  langBtn.addEventListener('pointerdown', (e) => e.stopPropagation());

  function updateHud() {
    const L = tr(), s = director ? director.sim : sim;
    const parts = [];
    for (let i = 0; i < RECIPES.length; i++) if (s.loads[i] > 0.02) parts.push(`${L.recipes[RECIPES[i].id]} ${Math.round((s.loads[i] / Math.max(s.loadTotal, 1e-6)) * 100)}%`);
    let hover = '';
    if (!director && inp.tip.y < JAR_TOP + 14) for (let i = 0; i < JAR_COUNT; i++) if (Math.abs(inp.tip.x - jarX(i)) <= 13) hover = `${L.jar}: ${L.recipes[RECIPES[i].id]}`;
    const bar = '█'.repeat(Math.round(s.loadTotal * 10)).padEnd(10, '░');
    const sc = scenes[view.scene];
    const soft = sc.proc || !R.soft ? '' : ` (${L.soft[SOFT.indexOf(R.soft)] ?? R.soft})`;
    const items = [L.scenes[sc.id] + soft, L.tools[TOOLS[s.tool].id], `${bar} ${parts.length ? parts.join(' + ') : L.empty}`, hover, `♪ ${audio ? amodeName(L) : L.clickSound}`];
    hud.replaceChildren(...items.filter(Boolean).map((x) => Object.assign(document.createElement('span'), { textContent: x })));
  }
  applyLang();

  // 冒烟测试用的只读状态
  window.__dbg = () => { const s = director ? director.sim : sim; return { n: s.bubbles.length, load: +s.loadTotal.toFixed(3), tool: s.tool, scene: view.scene, soft: R.soft, demo: !!director, audio: audio ? audio.ctx.state : 'off', amode, bars: audio ? audio.nextBar : 0, hud: hud.textContent }; };

  let last = performance.now(), acc = 0, hudT = 0;
  function loop(now) {
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    while (acc >= FRAME) {
      if (director) {
        director.advance(FRAME);
        if (director.done) startDemo();
      } else {
        sim.step(FRAME, inp);
        inp.pokes.length = 0;
      }
      if (xf) { xf.t += FRAME / 1.4; view.xfade = xf.t; if (xf.t >= 1) { view.scene = view.next; view.xfade = 0; xf = null; } }
      acc -= FRAME;
    }
    {
      const s = director ? director.sim : sim;
      if (audio) {
        const t = audio.ctx.currentTime + 0.02;
        for (const e of s.events) audio.handle({ ...e, speed: director ? director.speed : 1 }, t);
        if (s.blowing !== wasBlow) { wasBlow = s.blowing; audio.blow(t, wasBlow); }
      }
      s.events.length = 0;
    }
    R.draw(director ? director.sim : sim, director ? director.cam : cam, view);
    if (now - hudT > 120) { updateHud(); hudT = now; }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

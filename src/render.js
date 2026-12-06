import { MAX_BUBBLES, VS_QUAD, FS_SCENE, FS_BG, VS_PART, FS_PART, FS_POST } from './shaders.js';
import { buildRecipeLUT, LUT_SIZE, LUT_MAX_OPD, NREC } from './film.js';
import { Pix, drawJars, drawTool } from './paint.js';
import { sceneBuffer } from './scenes.js';

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
  return s;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

export class Renderer {
  constructor(canvas, W, H, scenes) {
    this.W = W; this.H = H; this.scenes = scenes;
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('需要 WebGL2');
    this.gl = gl;
    this.bg = program(gl, VS_QUAD, FS_BG);
    this.scene = program(gl, VS_QUAD, FS_SCENE);
    this.part = program(gl, VS_PART, FS_PART);
    this.post = program(gl, VS_QUAD, FS_POST);
    this.band = 56;      // 色带步长 nm
    this.levels = 32;    // 最终每通道色阶
    this.showProps = true;
    this.soft = 0;            // 背景柔化 0..1

    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.pvao = gl.createVertexArray();
    gl.bindVertexArray(this.pvao);
    this.pbuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
    const lp = gl.getAttribLocation(this.part.p, 'aPos'), ld = gl.getAttribLocation(this.part.p, 'aData');
    gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(ld); gl.vertexAttribPointer(ld, 4, gl.FLOAT, false, 24, 8);
    gl.bindVertexArray(null);

    const mkTex = (w = W, h = H, data = null, filter = gl.NEAREST) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const mkFbo = (...tex) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      return f;
    };
    this.bgTex = mkTex(); this.colTex = mkTex(); this.auxTex = mkTex();
    this.bgFbo = mkFbo(this.bgTex);
    this.fbo = mkFbo(this.colTex, this.auxTex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.sceneTexA = mkTex(); this.sceneTexB = mkTex(); this.propsTex = mkTex();
    this.lut = mkTex(LUT_SIZE, NREC, buildRecipeLUT().data);
    this.props = new Pix(W, H);
    this.loadedA = -1; this.loadedB = -1;

    const n = MAX_BUBBLES;
    for (const k of 'ABCDEFGH') this['b' + k] = new Float32Array(n * 4);
    this.bDent = new Float32Array(n * 16);
  }

  _upload(tex, data) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  // sim: 模拟状态；cam: {x,y,zoom}；view: {scene, next, xfade}
  draw(sim, cam, view) {
    const gl = this.gl, W = this.W, H = this.H;
    const zoom = cam.zoom, t = sim.t;
    const sA = this.scenes[view.scene], sB = this.scenes[view.next ?? view.scene];

    // ---- 底图与道具层（CPU 像素画 → 纹理）
    gl.activeTexture(gl.TEXTURE0);
    if (sA.animate || this.loadedA !== view.scene) { this._upload(this.sceneTexA, sceneBuffer(sA, t)); this.loadedA = view.scene; }
    if (view.xfade > 0 && (sB.animate || this.loadedB !== view.next)) { this._upload(this.sceneTexB, sceneBuffer(sB, t)); this.loadedB = view.next; }
    this.props.clear();
    if (this.showProps) { drawJars(this.props, t, sim.jarWob); drawTool(this.props, sim, t); }
    this._upload(this.propsTex, this.props.d);

    // ---- 背景通道
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bgFbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    let { p, u } = this.bg;
    gl.useProgram(p);
    gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uTime, t); gl.uniform3f(u.uCam, cam.x, cam.y, zoom);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneTexA); gl.uniform1i(u.uSceneA, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.sceneTexB); gl.uniform1i(u.uSceneB, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.propsTex); gl.uniform1i(u.uProps, 2);
    gl.uniform1f(u.uProcA, sA.proc ? 1 : 0); gl.uniform1f(u.uProcB, sB.proc ? 1 : 0);
    gl.uniform4fv(u.uGradeA, sA.grade); gl.uniform4fv(u.uGradeB, sB.grade);
    gl.uniform3fv(u.uTintA, sA.tint); gl.uniform3fv(u.uTintB, sB.tint);
    gl.uniform4f(u.uMoteA, ...sA.mote, sA.moteN); gl.uniform4f(u.uMoteB, ...sB.mote, sB.moteN);
    gl.uniform1f(u.uXfade, view.xfade || 0);
    gl.uniform1f(u.uSoft, this.soft);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // ---- 泡泡
    const snap = (v, c) => Math.round((v - c) * zoom) / zoom + c; // 球心吸附到屏幕像素，轮廓不抖
    const list = sim.bubbles.slice(0, MAX_BUBBLES);
    list.forEach((b, i) => {
      const o = i * 4;
      this.bA.set([snap(b.x, cam.x), snap(b.y, cam.y), 0, b.R], o);
      this.bB.set([b.ax, b.ay, 0, b.s + (b.jig || 0)], o);
      this.bC.set([b.wob, b.wobPhase, b.seed, b.spin], o);
      if (b.pop) this.bD.set([b.pop.dx, b.pop.dy, b.pop.dz, b.pop.ang], o);
      else this.bD.set([0, 1, 0, -1], o);
      this.bE.set([sim.tip.x, sim.tip.y, b.neck, b.neckR * (b.attached || b.grace > 0 ? 1 : -1)], o);
      this.bF.set([b.opd, b.turb, b.alpha, b.grav], o);
      this.bG.set([b.rowA, b.rowB, b.mix, b.lobeN], o);
      this.bH.set([b.lobe, b.lobePh, 0, 0], o);
      for (let j = 0; j < 4; j++) {
        const d = b.dents[j];
        if (d) this.bDent.set([d.nx, d.ny, 0, d.h], i * 16 + j * 4);
        else this.bDent.set([0, 0, 1, 1e5], i * 16 + j * 4);
      }
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    ({ p, u } = this.scene);
    gl.useProgram(p);
    gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uTime, t); gl.uniform3f(u.uCam, cam.x, cam.y, zoom);
    gl.uniform1i(u.uCount, list.length);
    for (const k of 'ABCDEFGH') gl.uniform4fv(u['u' + k], this['b' + k]);
    gl.uniform4fv(u.uDent, this.bDent);
    gl.uniform3f(u.uPoke, sim.tip.x, sim.tip.y, sim.pokeR);
    gl.uniform1f(u.uBand, this.band); gl.uniform1f(u.uLutMax, LUT_MAX_OPD); gl.uniform1f(u.uNRec, NREC);
    gl.uniform3fv(u.uKey, sA.key);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.uniform1i(u.uLUT, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.bgTex); gl.uniform1i(u.uBg, 1);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // ---- 粒子（只写颜色，不写 id）
    const parts = sim.parts.filter((q) => q.delay <= 0);
    if (parts.length) {
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      const data = new Float32Array(parts.length * 6);
      parts.forEach((q, i) => data.set([q.x, q.y, q.size, q.kind + (q.row || 0) * 4, q.u, 1 - q.life / q.maxLife], i * 6));
      ({ p, u } = this.part);
      gl.useProgram(p);
      gl.uniform2f(u.uRes, W, H); gl.uniform3f(u.uCam, cam.x, cam.y, zoom);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lut);
      gl.uniform1i(u.uLUT, 0); gl.uniform1f(u.uNRec, NREC);
      gl.bindVertexArray(this.pvao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, parts.length);
    }

    // ---- 后处理
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    ({ p, u } = this.post);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.colTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.auxTex);
    gl.uniform1i(u.uColTex, 0); gl.uniform1i(u.uAuxTex, 1);
    gl.uniform1f(u.uLevels, this.levels);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }
}

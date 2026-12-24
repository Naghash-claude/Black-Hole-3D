/* Конвейер WebGL 2: ресурсы, порядок проходов, адаптивное разрешение. */
class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl2');
    this.canvas = canvas; this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('float');
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.par = gl.getExtension('KHR_parallel_shader_compile');
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    gl.getExtension('OES_texture_float_linear');
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    gl.disable(gl.DITHER); gl.disable(gl.BLEND);
    this.prog = {}; this.n = 0; this.scale = .75; this.out = [0, 0]; this.res = [0, 0];
    this.cur = 0; this.key = ''; this.reset = 2; this.expoReset = 3; this.queries = []; this.gpuMs = 0;
    this.accum = 0;
  }

  // ---------- Программы ----------
  begin(name, fs) {
    const gl = this.gl, mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
    const p = gl.createProgram(), v = mk(gl.VERTEX_SHADER, Shaders.VERT), f = mk(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    this.prog[name] = { p, f, v, u: null };
  }
  ready(name) {
    const q = this.prog[name];
    return !q || q.u || !this.par || this.gl.getProgramParameter(q.p, this.par.COMPLETION_STATUS_KHR);
  }
  finish(name) {
    const gl = this.gl, q = this.prog[name];
    if (q.u) return q;
    if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) {
      const log = gl.getShaderInfoLog(q.f) || gl.getShaderInfoLog(q.v) || gl.getProgramInfoLog(q.p);
      throw new Error('shader ' + name + ': ' + log);
    }
    q.u = {}; q.s = {}; let unit = 0;
    const n = gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS);
    gl.useProgram(q.p);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(q.p, i), k = a.name.replace('[0]', '');
      q.u[k] = { loc: gl.getUniformLocation(q.p, a.name), type: a.type, size: a.size };
      if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.UNSIGNED_INT_SAMPLER_2D].includes(a.type)) { q.s[k] = unit; gl.uniform1i(q.u[k].loc, unit++); }
    }
    return q;
  }
  use(name, vals) {
    const gl = this.gl, q = this.finish(name); gl.useProgram(q.p);
    for (const k in vals) {
      const u = q.u[k], v = vals[k]; if (!u) continue;
      if (k in q.s) { gl.activeTexture(gl.TEXTURE0 + q.s[k]); gl.bindTexture(v.target, v.tex); continue; }
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.INT: gl.uniform1i(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      }
    }
    return q;
  }
  draw(fbo, w, h) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------- Текстуры ----------
  tex(w, h, ifmt, fmt, type, o = {}) {
    const gl = this.gl, target = o.target || gl.TEXTURE_2D, tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target, tex);
    const lv = o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    if (target === gl.TEXTURE_3D) gl.texStorage3D(target, lv, ifmt, w, h, o.depth);
    else gl.texStorage2D(target, lv, ifmt, w, h);
    if (o.data) gl.texSubImage2D(target, 0, 0, 0, w, h, fmt, type, o.data);
    const lin = o.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, lin);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : lin);
    const wr = o.wrap || gl.CLAMP_TO_EDGE;
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(target, gl.TEXTURE_WRAP_T, o.wrapT || wr);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wr);
    if (o.aniso && this.aniso) gl.texParameterf(target, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return { tex, target, w, h, lv };
  }
  fbo(...t) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x.tex, 0));
    gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer');
    return f;
  }
  free(...l) { const gl = this.gl; l.flat().forEach(x => x && (x.tex ? gl.deleteTexture(x.tex) : gl.deleteFramebuffer(x))); }

  // ---------- Старт ----------
  compileAll() {
    const S = Shaders;
    [['noise2', S.NOISE2], ['noise3', S.NOISE3], ['skygen', S.SKYGEN], ['skymap', S.SKYMAP], ['bake', S.BAKE], ['relief', S.RELIEF], ['geo', S.GEO], ['taa', S.TAA], ['sky', S.SKY],
     ['down', S.DOWN], ['up', S.UP], ['expo', S.EXPO], ['final', S.FINAL]].forEach(([n, s]) => this.begin(n, s));
    return Object.keys(this.prog);
  }
  wantJets() { if (!this.prog.geojet) this.begin('geojet', Shaders.GEO.replace('precision highp int;', 'precision highp int;\n#define JET')); return this.ready('geojet'); }

  // Цвет абсолютно чёрного тела: свёртка закона Планка с кривыми зрения CIE 1931
  blackbody() {
    const N = 512, d = new Float32Array(N * 4), g = (x, m, a, b) => Math.exp(-.5 * ((x - m) / (x < m ? a : b)) ** 2);
    for (let i = 0; i < N; i++) {
      const T = 500 * 100 ** ((i + .5) / N); let X = 0, Y = 0, Z = 0;
      for (let l = 380; l <= 780; l += 5) {
        const B = l ** -5 / (Math.exp(1.4387769e7 / (l * T)) - 1) * 1e14;
        X += B * (1.056 * g(l, 599.8, 37.9, 31) + .362 * g(l, 442, 16, 26.7) - .065 * g(l, 501.1, 20.4, 26.2));
        Y += B * (.821 * g(l, 568.8, 46.9, 40.5) + .286 * g(l, 530.9, 16.3, 31.1));
        Z += B * (1.217 * g(l, 437, 11.8, 36) + .681 * g(l, 459, 26, 13.8));
      }
      X /= Y; Z /= Y;
      let c = [3.2406 * X - 1.5372 - .4986 * Z, -.9689 * X + 1.8758 + .0415 * Z, .0557 * X - .204 + 1.057 * Z];
      const m = Math.min(...c); if (m < 0) c = c.map(v => (v - m) / (1 - m));
      c.forEach((v, j) => d[i * 4 + j] = v); d[i * 4 + 3] = 1;
    }
    const gl = this.gl; this.tBB = this.tex(N, 1, gl.RGBA16F, gl.RGBA, gl.FLOAT, { data: d });
  }
  // Синий шум 64x64: высокочастотный, поэтому глаз не видит узора выборок
  blueNoise() {
    const N = 64, n = N * N; let s = 1; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
    let a = Float32Array.from({ length: n }, r); const k = [-3, -2, -1, 0, 1, 2, 3].map(x => Math.exp(-x * x / 3.2)), ks = k.reduce((x, y) => x + y);
    for (let it = 0; it < 12; it++) {
      const t = new Float32Array(n), b = new Float32Array(n);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let j = -3; j <= 3; j++) v += k[j + 3] * a[y * N + ((x + j) & 63)]; t[y * N + x] = v / ks; }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let j = -3; j <= 3; j++) v += k[j + 3] * t[((y + j) & 63) * N + x]; b[y * N + x] = a[y * N + x] - v / ks; }
      const o = Array.from(b.keys()).sort((i, j) => b[i] - b[j]); a = new Float32Array(n); o.forEach((i, q) => a[i] = (q + .5) / n);
    }
    const gl = this.gl; this.tBN = this.tex(N, N, gl.R8, gl.RED, gl.UNSIGNED_BYTE, { data: Uint8Array.from(a, v => v * 256), nearest: true });
  }
  makeNoise(big, an = 8) {
    this.blueNoise();
    const gl = this.gl, N = 1024, M = big ? 128 : 64, rgba8 = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    this.tN2 = this.tex(N, N, ...rgba8, { mips: true, wrap: gl.REPEAT, aniso: an });
    const f = this.fbo(this.tN2); this.use('noise2', { uSize: N }); this.draw(f, N, N);
    gl.bindTexture(this.tN2.target, this.tN2.tex); gl.generateMipmap(gl.TEXTURE_2D);
    this.tN3 = this.tex(M, M, ...rgba8, { target: gl.TEXTURE_3D, depth: M, mips: true, wrap: gl.REPEAT });
    const f3 = gl.createFramebuffer(); this.use('noise3', { uSize: M });
    for (let z = 0; z < M; z++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f3); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tN3.tex, 0, z);
      this.use('noise3', { uZ: z }); this.draw(f3, M, M);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.tN3.tex); gl.generateMipmap(gl.TEXTURE_3D);
    this.free(f, f3);
  }
  makeMap(w, h) {
    const gl = this.gl; if (this.maps) this.maps.forEach(m => this.free(m.t, m.f));
    this.maps = [0, 1].map(() => {
      const t = this.tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, { mips: true, wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, aniso: 8 });
      return { t, f: this.fbo(t), time: 0, key: '', row: 0 };
    });
    const raw = this.tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, { wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE });
    if (this.raw) this.free(this.raw.t, this.raw.f); this.raw = { t: raw, f: this.fbo(raw) };
  }
  // Грань диффузного неба: из картинки, если она есть, иначе вычисленная
  skyFace(i, N, img) {
    const gl = this.gl;
    if (i === 0) {
      if (this.tMWnew) this.free(this.tMWnew);
      this.tMWnew = this.tex(N, N, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, { target: gl.TEXTURE_CUBE_MAP, mips: true });
      if (!this.fCube) this.fCube = gl.createFramebuffer();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fCube);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, this.tMWnew.tex, 0);
    if (img) this.use('skymap', { uSize: N, uImg: img, uGain: Sky.gain }); else this.use('skygen', { uFace: i, uSize: N });
    this.draw(this.fCube, N, N);
    if (i === 5) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.tMWnew.tex); gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      if (this.tMW) this.free(this.tMW); this.tMW = this.tMWnew; this.tMWnew = null; this.key = '';
    }
  }
  image(bmp) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex: t, target: gl.TEXTURE_2D };
  }
  setStars(s) {
    const gl = this.gl; if (this.tStars) this.free(this.tStars, this.tCells);
    this.tStars = this.tex(1024, s.rows, gl.RGBA32F, gl.RGBA, gl.FLOAT, { data: s.data, nearest: true });
    this.tCells = this.tex(s.N * 6, s.N, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, { data: s.cells, nearest: true });
    this.cellsN = s.N; this.key = '';
  }

  // ---------- Размеры ----------
  resize(W, H, scale) {
    W = Math.max(16, W | 0); H = Math.max(16, H | 0);
    const w = Math.max(16, Math.round(W * scale)), h = Math.max(16, Math.round(H * scale)), gl = this.gl;
    if (W !== this.out[0] || H !== this.out[1]) {
      this.out = [W, H]; if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      this.free(this.H || [], this.fH || [], this.tSky, this.fSky, this.bl || [], this.fbl || [], this.up || [], this.fup || []);
      const hf = [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT];
      this.H = []; this.fH = [];
      for (let i = 0; i < 2; i++) { const a = this.tex(W, H, ...hf), b = this.tex(W, H, gl.R16F, gl.RED, gl.HALF_FLOAT); this.H.push(a, b); this.fH.push(this.fbo(a, b)); }
      this.tSky = this.tex(W, H, ...hf); this.fSky = this.fbo(this.tSky);
      this.bl = []; this.fbl = []; this.up = []; this.fup = [];
      for (let i = 0, a = W, b = H; i < 8; i++) {
        a = Math.max(1, Math.ceil(a / 2)); b = Math.max(1, Math.ceil(b / 2));
        const t = this.tex(a, b, ...hf), u = this.tex(a, b, ...hf); this.bl.push(t); this.fbl.push(this.fbo(t)); this.up.push(u); this.fup.push(this.fbo(u));
        if (Math.min(a, b) < 6) break;
      }
      if (!this.ex) { this.ex = [0, 1].map(() => this.tex(1, 1, ...hf, { nearest: true })); this.fex = this.ex.map(t => this.fbo(t)); }
      this.reset = 2; this.key = '';
    }
    if (w !== this.res[0] || h !== this.res[1]) {
      this.res = [w, h]; this.free(this.G ? this.G.flat() : [], this.fG || []);
      this.G = []; this.fG = [];
      for (let i = 0; i < 2; i++) {
        const t = [this.tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, { nearest: true }), this.tex(w, h, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, { nearest: true }), this.tex(w, h, gl.RG32UI, gl.RG_INTEGER, gl.UNSIGNED_INT, { nearest: true })];
        this.G.push(t); this.fG.push(this.fbo(...t));
      }
      this.gFresh = true; this.key = '';
    }
    this.scale = scale;
  }

  // Поколения узора в момент t: возраст, случайный сдвиг, вес
  layers(t, life, Pref, rnd) {
    const lay = new Float32Array(27 * 4);
    for (let b = 0; b < 9; b++) for (let l = 0; l < 3; l++) {
      const T = life * Pref * 2 ** (b - 1.5), x = t / T + l / 3 + b * .137 + 40, g = Math.floor(x), q = x - g, i = (b * 3 + l) * 4;
      lay[i] = q * T; lay[i + 1] = rnd(b, l, g % 4096); lay[i + 2] = rnd(l + 7, b + 3, g % 4096); lay[i + 3] = Math.sin(Math.PI * q) ** 2;
    }
    return lay;
  }
  /* Карта турбулентности. Новая версия печётся полосами за несколько кадров во вторую
     текстуру; готовая до обмена точно доворачивается в основном шейдере. */
  bake(f, { ri, Pref, omH, map, a, rnd }) {
    const gl = this.gl, p = f.p, key = [a, p.rOut, p.contrast, p.wind, p.life].join(), front = this.maps[0], back = this.maps[1], strips = f.strips || 6;
    const strip = (m, y0, y1) => {
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, m.t.w, y1 - y0);
      this.use('bake', { uNz: this.tN2, uSize: [m.t.w, m.t.h], uMap: map, uLay: m.lay, uD: [ri, p.rOut, a, Pref], uP: [omH, p.contrast, p.wind, m.time] });
      this.draw(this.raw.f, m.t.w, m.t.h); gl.disable(gl.SCISSOR_TEST);
    };
    const start = (m, t) => { m.key = key; m.time = t; m.row = 0; m.lay = this.layers(t, p.life, Pref, rnd); };
    const mips = m => { this.use('relief', { uT: this.raw.t, uSize: [m.t.w, m.t.h], uDlr: map[2] / m.t.h }); this.draw(m.f, m.t.w, m.t.h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.t.tex); gl.generateMipmap(gl.TEXTURE_2D); };
    if (front.key !== key || Math.abs(front.time - f.time) > 6 || (f.still && front.time !== f.time)) {
      start(front, f.time); strip(front, 0, front.t.h); mips(front); back.key = ''; return front;
    }
    if (f.still) return front;
    if (back.key !== key) start(back, f.time + (f.dt || 0) * strips);
    const y1 = Math.min(back.t.h, back.row + Math.ceil(back.t.h / strips));
    strip(back, back.row, y1); back.row = y1;
    if (y1 >= back.t.h) { mips(back); this.maps = [back, front]; front.key = ''; return back; }
    return front;
  }

  // ---------- Кадр ----------
  /*
    f: { cam, p, time, dt, still }
      cam   r, th, phi, yaw, pitch, roll, fov (вертикальный, рад), fall
      p     параметры сцены
      time  время в единицах M, dt — шаг этого времени с прошлого кадра
      still время остановлено: копим кадры без ограничения
  */
  frame(f) {
    const gl = this.gl, { cam, p } = f, [W, H] = this.out, [w, h] = this.res, a = p.spin;
    const rh = Kerr.horizon(a), ri = Kerr.isco(a), orb = Kerr.orbit(a, ri), Pref = Kerr.period(a, ri), omH = a / (2 * rh);
    const lr0 = Math.log(rh * 1.004), lr1 = Math.log(p.rOut * 1.16), map = [lr0, 1 / (lr1 - lr0), lr1 - lr0, 0];
    const rnd = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

    const M = this.bake(f, { ri, Pref, omH, map, a, rnd });

    // Камера
    const ob = Kerr.observer(a, cam.r, cam.th, cam.fall || 0), c = ob.u, s = ob.s, cp = Math.cos(cam.phi), sp = Math.sin(cam.phi);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), ci = Math.cos(cam.pitch), si = Math.sin(cam.pitch), cr = Math.cos(cam.roll || 0), sr = Math.sin(cam.roll || 0);
    // базис (r, θ, φ): вперёд −r, вверх −θ, вправо +φ
    let fw = [-ci * cy, -si, ci * sy], rt = [sy, 0, cy], up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
    const R2 = rt.map((x, i) => x * cr + up[i] * sr), U2 = up.map((x, i) => x * cr - rt[i] * sr); rt = R2; up = U2;
    const ty = Math.tan(cam.fov / 2), tan = [ty * W / H, ty], pix = 2 * ty / H;
    const camM = [...rt, ...up, ...fw], ob1 = [ob.eT, ob.v, ob.om, ob.cL], ob2 = [ob.sqS, ob.sqAS, ob.wS, ob.w];

    const key = JSON.stringify([{ ...cam, phi: 0 }, { ...p, exposure: 0, bloom: 0, grain: 0, sharp: 0, autoExp: 0, speed: 0, eht: 0 }, W, H]);
    // Облёт вокруг оси не меняет карту линзирования, поэтому накопленный кадр остаётся верным
    const moved = key !== this.key, spun = moved || cam.phi !== this.phi, still = f.still && !spun; this.key = key; this.phi = cam.phi;
    if (spun) this.accum = 0; else this.accum++;

    const jn = (this.n % 512) + 1, hal = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
    const jit = [hal(jn, 2) - .5, hal(jn, 3) - .5]; this.n++;
    const cur = this.cur, prv = 1 - cur, jets = p.jets > 0 && this.wantJets();
    const q = this.timer && !this.pend && this.n % 4 === 0 ? gl.createQuery() : null;
    if (q) gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);

    this.use(jets ? 'geojet' : 'geo', {
      uRes: [w, h], uJit: jit, uTan: tan, uCam: camM, uN: [s * cp, s * sp, c], uETh: [c * cp, c * sp, -s], uEPh: [-sp, cp, 0],
      uOb1: ob1, uOb2: ob2, uBH: [a, 1 / rh, p.step, pix], uD: [ri, p.rOut, p.thick, p.disk ? p.opacity : 0], uI: [orb.E, orb.L, p.temp, p.glow],
      uF: [p.doppler, p.tpow, 0, p.jets], uE: [p.heat, p.relief, p.thin, 0], uMap: map, uJet: [f.time, .93, p.jets * 1.5, 0], uLay: this.layers(f.time, p.life, Pref, rnd), uMapDT: f.time - M.time, uPref: Pref, uOmH: omH, uSeed: (this.n * .61803398875) % 1,
      uQ: p.samples, uSteps: p.steps, uMarch: 48, uOct: Math.round(p.detail), uMapT: M.t, uBB: this.tBB, uBN: this.tBN, uN3: this.tN3
    });
    if (f.tiles) { // большой снимок считается плитками, чтобы не занять видеокарту надолго одним вызовом
      gl.enable(gl.SCISSOR_TEST); const t = f.tiles;
      for (let i = 0; i < t * t; i++) { const x0 = Math.floor(w * (i % t) / t), y0 = Math.floor(h * Math.floor(i / t) / t); gl.scissor(x0, y0, Math.ceil(w / t) + 1, Math.ceil(h / t) + 1); this.draw(this.fG[cur], w, h); gl.flush(); }
      gl.disable(gl.SCISSOR_TEST);
    } else this.draw(this.fG[cur], w, h);

    const ratio = (w * h) / (W * H), G = this.G[cur], P = this.gFresh ? G : this.G[prv];
    this.use('taa', {
      uG0: G[0], uG1: G[1], uG2: G[2], uP1: P[1], uP2: P[2], uH0: this.H[prv * 2], uH1: this.H[prv * 2 + 1], uRes: [w, h], uOut: [W, H], uJit: jit, uJitP: this.jitP || jit,
      uR: [still ? 1e5 : moved ? 7 * ratio + 1 : 11 * ratio + 2, this.reset > 0 ? 1 : 0, moved ? 1 : 0, f.still ? 0 : f.dt], uD: [ri, a, spun ? 1 : 0, 0]
    });
    this.draw(this.fH[cur], W, H); this.jitP = jit; this.gFresh = false; if (this.reset > 0) this.reset--;

    if (spun || this.accum < 2) {
      this.use('sky', {
        uG1: G[1], uCells: this.tCells, uStars: this.tStars, uBB: this.tBB, uMW: this.tMW, uRes: [w, h], uOut: [W, H], uJit: jit, uTan: tan, uCam: camM, uW2G: p.sky,
        uOb1: ob1, uS: [p.stars * 60, p.milky * .13, p.grid, this.cellsN], uZ: [.00085, pix, p.doppler, 0]
      });
      this.draw(this.fSky, W, H);
    }

    // Свечение
    const h0 = this.H[cur * 2], nb = this.bl.length;
    for (let i = 0; i < nb; i++) {
      const t = this.bl[i], src = i ? this.bl[i - 1] : { w: W, h: H };
      this.use('down', { uH0: h0, uSky: this.tSky, uT: i ? src : h0, uPx: [1 / src.w, 1 / src.h], uFirst: i ? 0 : 1 }); this.draw(this.fbl[i], t.w, t.h);
    }
    for (let i = nb - 2; i >= 0; i--) {
      const t = this.up[i], b = i === nb - 2 ? this.bl[nb - 1] : this.up[i + 1];
      this.use('up', { uT: b, uB: this.bl[i], uPx: [1 / t.w, 1 / t.h], uTPx: [1 / b.w, 1 / b.h], uMixK: .60 }); this.draw(this.fup[i], t.w, t.h);
    }
    const e = this.exI = 1 - (this.exI || 0);
    this.use('expo', { uT: this.bl[Math.min(3, nb - 1)], uPrev: this.ex[1 - e], uK: [f.adapt ?? .05, this.expoReset > 0 ? 1 : 0, 0, 0] }); this.draw(this.fex[e], 1, 1);
    if (this.expoReset > 0) this.expoReset--;

    const ringPx = 10.4 / cam.r / pix, sg = Math.max(ringPx * .125, 2), lv = Math.max(1, Math.min(nb - 1, Math.floor(Math.log2(sg / .62)))), eb = this.bl[lv - 1], ew = Math.sqrt(2 * Math.max(sg * sg - (.62 * 2 ** lv) ** 2, 0));
    this.use('final', { uBl2: eb, uEh: [eb.w, eb.h, p.eht || 0, ew], uH0: h0, uSky: this.tSky, uBl: this.up[0], uEx: this.ex[e], uOut: [W, H], uK: [p.exposure, p.bloom, p.autoExp, p.grain], uM: [f.still ? 0 : (this.n * .137) % 1, 0, p.sharp, p.vignette] });
    this.draw(null, W, H);
    if (q) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.pend = q; }
    this.poll();
    this.cur = prv;
  }
  poll() {
    const gl = this.gl, q = this.pend; if (!q) return;
    if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.gpuMs = this.gpuMs ? this.gpuMs * .8 + ms * .2 : ms; }
      gl.deleteQuery(q); this.pend = null;
    }
  }
}

/* Небо: система координат, каталог звёзд, разбиение на ячейки. */
const Sky = (() => {
  // Экваториальные J2000 -> галактические
  const E2G = [[-.0548755604, -.8734370902, -.4838350155], [.4941094279, -.4448296300, .7469822445], [-.8676661490, -.1980763734, .4559837762]];
  const N = 96, cell = Math.PI / 2 / N, margin = .28 * cell;
  function faceCell(x, y, z) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z); let f, u, v;
    if (ax >= ay && ax >= az) { f = x > 0 ? 0 : 1; u = (x > 0 ? -z : z) / ax; v = -y / ax; }
    else if (ay >= az) { f = y > 0 ? 2 : 3; u = x / ay; v = (y > 0 ? z : -z) / ay; }
    else { f = z > 0 ? 4 : 5; u = (z > 0 ? x : -x) / az; v = -y / az; }
    const i = Math.min(N - 1, Math.max(0, Math.floor((u * .5 + .5) * N))), j = Math.min(N - 1, Math.max(0, Math.floor((v * .5 + .5) * N)));
    return j * N * 6 + f * N + i;
  }
  function build(list) {
    const lists = Array.from({ length: N * N * 6 }, () => []);
    for (const s of list) {
      const [x, y, z] = s, h = Math.abs(z) < .9 ? [y, -x, 0] : [0, z, -y], l = Math.hypot(...h), e1 = h.map(t => t / l);
      const e2 = [y * e1[2] - z * e1[1], z * e1[0] - x * e1[2], x * e1[1] - y * e1[0]], set = new Set();
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) set.add(faceCell(x + margin * (a * e1[0] + b * e2[0]), y + margin * (a * e1[1] + b * e2[1]), z + margin * (a * e1[2] + b * e2[2])));
      for (const c of set) lists[c].push(s);
    }
    let n = 0; for (const l of lists) { if (l.length > 96) l.length = 96; n += l.length; }
    const rows = Math.ceil(n / 1024), data = new Float32Array(rows * 4096), cells = new Uint32Array(N * N * 6); let k = 0;
    lists.forEach((l, c) => { cells[c] = k << 8 | l.length; for (const s of l) { data.set(s, k * 4); k++; } });
    return { N, rows, data, cells, total: n };
  }
  // Показатель цвета B−V -> температура (Баллестерос, 2012)
  const temp = bv => 4600 * (1 / (.92 * bv + 1.7) + 1 / (.92 * bv + .62));
  function unpack(b64, count) {
    const bin = atob(b64), out = [];
    for (let i = 0; i < count; i++) {
      const o = i * 7, B = k => bin.charCodeAt(o + k);
      const ra = (B(0) | B(1) << 8 | (B(2) & 15) << 16) / 1048576 * 2 * Math.PI, de = (B(2) >> 4 | B(3) << 4 | B(4) << 12) / 1048576 * Math.PI - Math.PI / 2;
      const mag = B(5) / 18 - 2, T = Math.min(35000, Math.max(1600, temp(B(6) / 100 - .45)));
      const x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
      const g = E2G.map(r => r[0] * x + r[1] * y + r[2] * z);
      out.push([...g, Math.round((mag + 10) * 100) + Math.min(.995, Math.max(.001, Math.log2(T / 1500) / 4.6))]);
    }
    return out;
  }
  // Запасное небо, если каталог не загрузился
  function random(count) {
    const out = []; let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const z = (r() < .55 ? (r() + r() + r() - 1.5) * .35 : r() * 2 - 1), a = r() * 2 * Math.PI, q = Math.sqrt(1 - z * z);
      const mag = Math.max(-1, 9.5 + Math.log10(r() + 1e-9) / .48), T = 2800 + 9000 * r() ** 3;
      out.push([q * Math.cos(a), q * Math.sin(a), z, Math.round((mag + 10) * 100) + Math.log2(T / 1500) / 4.6]);
    }
    return out.sort((a, b) => a[3] - b[3]);
  }
  /* Ориентация неба: какое место Галактики видно за чёрной дырой.
     l, b — галактические координаты точки за дырой, tilt — наклон Млечного Пути. */
  function orient(l, b, tilt) {
    const L = l * Math.PI / 180, B = b * Math.PI / 180, t = tilt * Math.PI / 180;
    const f = [Math.cos(B) * Math.cos(L), Math.cos(B) * Math.sin(L), Math.sin(B)], e = [-Math.sin(L), Math.cos(L), 0];
    const n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]];
    const z = n.map((x, i) => x * Math.cos(t) + e[i] * Math.sin(t)), y = [z[1] * -f[2] - z[2] * -f[1], z[2] * -f[0] - z[0] * -f[2], z[0] * -f[1] - z[1] * -f[0]];
    // столбцы: образы мировых осей x, y, z; точка за дырой — направление −x
    return [-f[0], -f[1], -f[2], ...y, ...z];
  }
  // Шесть граней карты Млечного Пути в галактических координатах, уменьшенные до n точек
  function load(n) {
    const o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }, s = n < 2048 ? { ...o, resizeWidth: n, resizeHeight: n, resizeQuality: 'high' } : o;
    return Promise.all([0, 1, 2, 3, 4, 5].map(async i => { const r = await fetch(`img/sky${i}.jpg`); if (!r.ok) throw new Error('sky ' + r.status); const b = await r.blob(); return createImageBitmap(b, s).catch(() => createImageBitmap(b)); }));
  }
  return { build, unpack, random, orient, load, gain: [8.6, 8.8, 9.1, 1.3] };
})();

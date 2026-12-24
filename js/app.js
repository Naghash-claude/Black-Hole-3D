/* Страница: камера, ракурсы, настройки, приборы, подписи, падение, снимок, звук. */
'use strict';
{
  const $ = id => document.getElementById(id), body = document.body;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
  const DEG = Math.PI / 180, CALM = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const num = (x, d = 0) => x.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: 0 });

  // ---------- Состояние ----------
  const BASE = {
    spin: .7, temp: 7000, rOut: 18, thick: .032, opacity: 18, contrast: 1.15, disk: 1, jets: 0,
    doppler: .55, exposure: 1, bloom: .1, autoExp: 1, stars: 1, milky: .5, grid: 0, speed: CALM ? 0 : 7,
    // не выводятся в настройки
    glow: 11, tpow: .7, wind: 4, life: .6, heat: 1.4, relief: .8, thin: .04, grain: .012, sharp: .35, vignette: .3, eht: 0
  };
  const p = { ...BASE, sky: Sky.orient(18, 9, -55) };
  const HOME = { r: 32, th: 80 * DEG, phi: 0, yaw: 0, pitch: 0, roll: 0, mag: 1 };
  const cam = { ...HOME, fall: 0 };
  const st = { time: 300, play: !CALM, drift: !CALM, scene: 'main', quality: 'auto', mass: 4.3e6, labels: false, vth: 0, vph: 0, lr: Math.log(cam.r), lm: 0, fly: null, fall: null, jets: 0, mw: 1, was: null, massWas: 0, touched: false };
  let R = null, ready = false, frameNo = 0;

  /* Ракурсы. Функция нужна там, где положение зависит от спина. */
  const SCENES = [
    { id: 'main', name: 'Общий вид', cam: { r: 32, th: 80 * DEG, phi: 0 } },
    { id: 'edge', name: 'С ребра', cam: { r: 30, th: 89 * DEG } },
    { id: 'top', name: 'Сверху', cam: { r: 40, th: 24 * DEG } },
    { id: 'low', name: 'Над диском', cam: { r: 12.5, th: 80.5 * DEG, yaw: .30, pitch: -.03, mag: .62 } },
    { id: 'ring', name: 'Фотонное кольцо', cam: () => ringView() },
    { id: 'jet', name: 'Джеты', cam: { r: 46, th: 66 * DEG, mag: .72 }, p: { jets: 1 } },
    // Голая дыра точно перед центром Галактики
    { id: 'lens', name: 'Без диска', cam: { r: 60, th: 1.7603, phi: -.2152 }, p: { disk: 0, milky: .6 } },
    { id: 'eht', name: 'Снимок M 87*', cam: { r: 34, th: 163 * DEG, roll: -1.9 }, mass: 6.5e9, p: { eht: 1, doppler: 1, rOut: 9, opacity: 1.2, tpow: 1.5, stars: 0, milky: 0 } }
  ];

  // Направление взгляда -> углы камеры и обратно
  const aim = (rho, chi) => { const f = Math.cos(rho), x = Math.sin(rho) * Math.cos(chi), y = Math.sin(rho) * Math.sin(chi); return { yaw: Math.atan2(x, f), pitch: Math.asin(clamp(y, -1, 1)) }; };
  const ray = (ob, rho, chi) => Kerr.trace(Kerr.launch(ob, [-Math.cos(rho), -Math.sin(rho) * Math.sin(chi), Math.sin(rho) * Math.cos(chi)], cam.phi), .12, 160);
  function shadowEdge(ob, chi) {
    let lo = 0, hi = Math.min(1.5, 9 / ob.r + .25);
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (ray(ob, m, chi).fate === 'sky') hi = m; else lo = m; }
    return hi;
  }
  function ringView() {
    const o = { r: 30, th: 78 * DEG }, chi = 2.5, rho = shadowEdge(Kerr.observer(p.spin, o.r, o.th), chi);
    return { ...o, ...aim(rho * .995, chi), mag: 15 };
  }

  // ---------- Настройки ----------
  const pct = v => num(v * 100) + ' %';
  const GROUPS = [
    ['Чёрная дыра', [
      { k: 'spin', n: 'Вращение', min: 0, max: .998, step: .002, f: v => num(v * 100, 1) + ' % предела' }]],
    ['Диск', [
      { k: 'temp', n: 'Температура', min: 2000, max: 30000, log: 1, f: v => num(Math.round(v / 100) * 100) + ' K' },
      { k: 'rOut', n: 'Размер', min: 8, max: 40, step: .5, f: v => '×' + num(v / Kerr.horizon(p.spin), 1) + ' горизонта' },
      { k: 'thick', n: 'Толщина', min: .015, max: .16, step: .001, f: v => pct(v / .16) },
      { k: 'opacity', n: 'Плотность газа', min: .3, max: 80, log: 1, f: v => pct(Math.log(v / .3) / Math.log(80 / .3)) },
      { k: 'contrast', n: 'Турбулентность', min: .1, max: 2, step: .01, f: v => pct(v / 2) },
      { k: 'disk', n: 'Показывать диск', sw: 1 }, { k: 'jets', n: 'Джеты', sw: 1 }]],
    ['Свет', [
      { k: 'doppler', n: 'Эффект Доплера', min: 0, max: 1, step: .01, f: pct },
      { k: 'exposure', n: 'Яркость', min: .2, max: 5, log: 1, f: v => '×' + num(v, 1) },
      { k: 'bloom', n: 'Свечение', min: 0, max: .35, step: .005, f: v => pct(v / .35) }]],
    ['Небо', [
      { k: 'stars', n: 'Звёзды', min: 0, max: 3, step: .05, f: v => '×' + num(v, 1) },
      { k: 'milky', n: 'Млечный Путь', min: 0, max: 3, step: .05, f: v => '×' + num(v, 1) },
      { k: 'grid', n: 'Сетка на небе', sw: 1 }]],
    ['Камера и время', [
      { k: 'mag', n: 'Телескоп', min: 1, max: 200, log: 1, f: v => '×' + num(v, v < 10 ? 1 : 0) },
      { k: 'speed', n: 'Ход времени', min: 0, max: 30, step: .5, f: v => speedText(v) },
      { k: 'drift', n: 'Плавный облёт', sw: 1 }]]
  ];
  const QUAL = {
    auto: { n: 'Авто', px: 3.4e6, dpr: 2, max: 1, step: .125, steps: 110, samples: 1.25, detail: 4 },
    fast: { n: 'Плавно', px: 1.3e6, dpr: 1.25, max: .6, step: .15, steps: 85, samples: .85, detail: 2 },
    fine: { n: 'Детально', px: 5e6, dpr: 2, max: 1, step: .115, steps: 125, samples: 1.7, detail: 5 },
    max: { n: 'Максимум', px: 9e6, dpr: 3, max: 1, fixed: 1, step: .09, steps: 170, samples: 2.6, detail: 6 }
  };
  const val = k => k === 'mag' ? cam.mag : k === 'drift' ? +st.drift : p[k], rows = {};
  function setVal(k, v) {
    if (k === 'mag') { st.lm = Math.log(v); st.fly = null; if (v <= 1.001) recenter(); }
    else if (k === 'drift') st.drift = !!v; else p[k] = v;
    if (k === 'speed' && v > 0 && !st.play) play(true);
    if (k !== 'mag' && k !== 'drift') label();
  }
  function buildControls() {
    const group = (t, html, open) => `<details name="set"${open ? ' open' : ''}><summary>${t}</summary><div>${html}</div></details>`;
    $('controls').innerHTML = GROUPS.map(([t, list], i) => group(t, list.map(c => c.sw
      ? `<label class="row sw" for="c-${c.k}">${c.n}<input type="checkbox" role="switch" id="c-${c.k}"></label>`
      : `<div class="row"><label for="c-${c.k}">${c.n}</label><output for="c-${c.k}" id="o-${c.k}"></output><input type="range" id="c-${c.k}" min="${c.log ? 0 : c.min}" max="${c.log ? 1 : c.max}" step="${c.log ? .002 : c.step}"></div>`).join(''), !i)).join('')
      + group('Качество', `<div class="seg" role="radiogroup" aria-label="Качество">${Object.entries(QUAL).map(([k, q]) => `<label><input type="radio" name="q" id="q-${k}" value="${k}">${q.n}</label>`).join('')}</div><p class="note" id="qNote"></p>`);
    GROUPS.forEach(([, l]) => l.forEach(c => {
      const e = $('c-' + c.k); rows[c.k] = { c, e, o: $('o-' + c.k) };
      e.addEventListener('input', () => { setVal(c.k, c.sw ? +e.checked : c.log ? c.min * (c.max / c.min) ** +e.value : +e.value); if (!c.sw) paint(c.k); });
    }));
    document.querySelectorAll('[name=q]').forEach(e => e.addEventListener('change', () => { st.quality = e.value; tune.reset(); save(); layout(); }));
    $('bReset').addEventListener('click', () => { Object.assign(p, BASE); st.was = null; st.drift = !CALM; st.jets = 0; play(!CALM); syncAll(); go('main'); });
  }
  function paint(k) {
    const { c, e, o } = rows[k], v = val(k); if (c.sw) { e.checked = !!v; return; }
    const x = c.log ? Math.log(v / c.min) / Math.log(c.max / c.min) : v;
    if (document.activeElement !== e || Math.abs(+e.value - x) > .02 * (c.log ? 1 : c.max - c.min)) e.value = x;
    e.style.setProperty('--f', clamp(c.log ? x : (x - c.min) / (c.max - c.min), 0, 1) * 100 + '%'); o.textContent = c.f(v);
  }
  const syncAll = () => { Object.keys(rows).forEach(paint); const q = $('q-' + st.quality); if (q) q.checked = true; };

  // ---------- Числа ----------
  const MKM = () => 1.476625 * st.mass, MS = () => 4.925491e-6 * st.mass;
  const sig = x => num(x, x < 10 ? 1 : 0);
  function dist(km) {
    if (km < 1e4) return sig(km) + ' км'; if (km < 1e6) return sig(km / 1e3) + ' тыс. км';
    if (km < 1e9) return sig(km / 1e6) + ' млн км'; if (km < 1.5e12) return sig(km / 1.496e8) + ' а. е.';
    return sig(km / 9.461e12) + ' св. года';
  }
  function dur(s) {
    if (s < 1e-3) return sig(s * 1e6) + ' мкс'; if (s < 1) return sig(s * 1e3) + ' мс'; if (s < 90) return sig(s) + ' с';
    if (s < 5400) return sig(s / 60) + ' мин'; if (s < 129600) return sig(s / 3600) + ' ч'; if (s < 6.3e7) return sig(s / 86400) + ' сут';
    return sig(s / 3.156e7) + ' лет';
  }
  function speedText(v) {
    if (v <= 0) return 'стоит'; const k = v * MS();
    return k >= 1 ? 'быстрее в ' + num(k, k < 10 ? 1 : 0) + ' р.' : 'медленнее в ' + num(1 / k, 1 / k < 10 ? 1 : 0) + ' р.';
  }
  function hud() {
    const ob = Kerr.observer(p.spin, cam.r, cam.th, cam.fall), rh = Kerr.horizon(p.spin);
    $('hR').textContent = dist(cam.r * MKM());
    const f = cam.fall ? (ob.al2 > 1e-6 ? cam.fall / ob.al2 : Infinity) : 1 / Math.sqrt(ob.al2);
    $('hTl').textContent = '1 час здесь';
    if (cam.r <= rh) $('hT').textContent = 'сравнить не с чем';
    else { const m = Math.round(f * 60); $('hT').textContent = (m < 600 ? `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, '0')} мин` : dur(f * 3600)) + ' вдали'; }
    $('hP').parentElement.hidden = !p.disk; $('hP').textContent = dur(Kerr.period(p.spin, Kerr.isco(p.spin)) * MS());
  }

  // ---------- Камера ----------
  const aspect = () => R ? R.out[0] / R.out[1] : innerWidth / innerHeight;
  const tanHalf = (mag = cam.mag, a = aspect()) => Math.tan(22 * DEG) * Math.max(1, 1.22 / a) / mag;
  const fov = (mag, a) => 2 * Math.atan(tanHalf(mag, a));
  const recenter = () => { st.home = { yaw: cam.yaw, pitch: cam.pitch, t: 0 }; };
  function fly(to, sec = 2.6, after) {
    const t = { r: 32, th: 80 * DEG, phi: cam.phi, yaw: 0, pitch: 0, roll: 0, mag: 1, ...to };
    t.phi = cam.phi + Math.atan2(Math.sin(t.phi - cam.phi), Math.cos(t.phi - cam.phi));   // кратчайший поворот
    st.fly = { a: { ...cam }, b: t, t: 0, d: CALM ? .01 : sec, after }; st.vth = st.vph = 0; st.home = null;
  }
  function setMass(m) { const o = [...$('mass').options].find(o => +o.value === m); if (!o) return; o.selected = true; st.mass = m; $('whoName').textContent = o.dataset.n; $('whoMass').lastChild.textContent = o.dataset.m; hud(); if (rows.speed) paint('speed'); }
  function mark(id) { st.scene = id; document.querySelectorAll('#scenes button').forEach(b => b.setAttribute('aria-current', b.dataset.id === id)); }
  function go(id) {
    const s = SCENES.find(x => x.id === id);
    // Ракурс может временно менять настройки. Прежние возвращаются, если их не тронули руками
    if (st.was) for (const k in st.was) if (p[k] === st.was[k][1]) p[k] = st.was[k][0];
    st.was = null;
    if (s.p) { st.was = {}; for (const k in s.p) { st.was[k] = [p[k], s.p[k]]; p[k] = s.p[k]; } }
    // Снимок M 87* сделан с настоящей дыры: на это время и масса её
    if (s.mass && !st.massWas) { st.massWas = st.mass; setMass(s.mass); } else if (!s.mass && st.massWas) { setMass(st.massWas); st.massWas = 0; }
    mark(id); syncAll(); fly(typeof s.cam === 'function' ? s.cam() : s.cam); hint(false);
    centre(id, CALM ? 'auto' : 'smooth');
  }
  function centre(id, behavior = 'auto') { const n = $('scenes'), b = n.querySelector(`[data-id="${id}"]`); if (b) n.scrollTo({ left: b.offsetLeft - n.clientWidth / 2 + b.offsetWidth / 2, behavior }); }
  function step(dt) {
    if (st.fly) {
      const f = st.fly; f.t = Math.min(1, f.t + dt / f.d);
      const e = f.t < .5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2, { a, b } = f;
      cam.r = Math.exp(mix(Math.log(a.r), Math.log(b.r), e)); cam.mag = Math.exp(mix(Math.log(a.mag), Math.log(b.mag), e));
      for (const k of ['th', 'phi', 'yaw', 'pitch', 'roll']) cam[k] = mix(a[k], b[k], e);
      st.lr = Math.log(cam.r); st.lm = Math.log(cam.mag);
      if (f.t >= 1) { st.fly = null; f.after && f.after(); }
    } else if (!st.fall) {
      const k = 1 - Math.exp(-9 * dt);
      cam.r = Math.exp(mix(Math.log(cam.r), st.lr, k)); cam.mag = Math.exp(mix(Math.log(cam.mag), st.lm, k));
      if (Math.abs(Math.log(cam.r) - st.lr) < 2e-5) cam.r = Math.exp(st.lr); if (Math.abs(Math.log(cam.mag) - st.lm) < 2e-5) cam.mag = Math.exp(st.lm);
      if (!ptr.size) {
        cam.th = clamp(cam.th + st.vth * dt, .015, Math.PI - .015); cam.phi += st.vph * dt;
        const q = Math.exp(-3.6 * dt); st.vth *= q; st.vph *= q; if (Math.abs(st.vth) < 2e-4) st.vth = 0; if (Math.abs(st.vph) < 2e-4) st.vph = 0;
      }
      if (st.home) { const h = st.home; h.t = Math.min(1, h.t + dt / .5); const e = (1 - h.t) ** 3; cam.yaw = h.yaw * e; cam.pitch = h.pitch * e; if (h.t >= 1) st.home = null; }
    }
    if (st.drift && st.play && !st.fall && !ptr.size && cam.mag < 1.5) cam.phi += .016 * dt;
    st.jets += clamp(p.jets - st.jets, -dt * 1.4, dt * 1.4);
  }

  // ---------- Мышь, пальцы, клавиши ----------
  const ptr = new Map(), cv = $('view'); let pinch = 0, tap = null;
  const zoomBy = d => { // d < 0: ближе
    if (st.fall) return; if (st.fly) st.fly = null;
    if (cam.mag > 1.02 || st.lm > .02) { st.lm = clamp(st.lm - d, 0, Math.log(200)); if (st.lm < .03) { st.lm = 0; recenter(); } }
    else st.lr = clamp(st.lr + d, Math.log(Kerr.horizon(p.spin) * 1.06), Math.log(300));
    mark(''); first();
  };
  function rotate(dx, dy, dt) {
    const s = 1.9 * Math.PI / Math.max(420, Math.min(innerWidth, 1100));
    cam.phi -= dx * s; cam.th = clamp(cam.th - dy * s * .8, .015, Math.PI - .015);
    if (dt > 0) { st.vph = mix(st.vph, -dx * s / dt, .4); st.vth = mix(st.vth, -dy * s * .8 / dt, .4); }
  }
  function pan(dx, dy) {
    const s = 2 * tanHalf() / innerHeight; st.home = null;
    cam.yaw = clamp(cam.yaw - dx * s, -2.9, 2.9); cam.pitch = clamp(cam.pitch + dy * s, -1.45, 1.45);
  }
  if (matchMedia('(pointer:coarse)').matches) $('hint').textContent = 'Тяните, чтобы вращать. Щипок приближает, двойное касание включает телескоп.';
  const first = () => { if (!st.touched) { st.touched = true; hint(false); } };
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, b: e.button }); st.vth = st.vph = 0; cv.classList.add('drag');
    if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); tap = null; }
    else if (tap && e.timeStamp - tap.t < 340 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 26) { tap = null; scope(e.clientX, e.clientY); }
    else tap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  });
  cv.addEventListener('pointermove', e => {
    const o = ptr.get(e.pointerId); if (!o) return;
    const dx = e.clientX - o.x, dy = e.clientY - o.y, dt = (e.timeStamp - o.t) / 1e3; if (!dx && !dy) return;
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) { tap = null; if (st.fly) st.fly = null; }
    o.x = e.clientX; o.y = e.clientY; o.t = e.timeStamp;
    if (ptr.size === 2) {
      const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && d > 0) zoomBy(-Math.log(d / pinch) * 1.25); pinch = d; if (st.fall || cam.mag > 1.5) pan(dx / 2, dy / 2); return;
    }
    if (tap) return; first();
    if (st.fall || cam.mag > 1.5 || o.b === 2 || e.shiftKey) pan(dx, dy); else { rotate(dx, dy, dt); mark(''); }
  });
  const up = e => { const o = ptr.get(e.pointerId); ptr.delete(e.pointerId); if (!ptr.size) cv.classList.remove('drag'); if (o && e.timeStamp - o.t > 70) st.vth = st.vph = 0; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomBy(clamp(e.deltaY * (e.deltaMode ? 24 : 1), -240, 240) * (e.ctrlKey ? .008 : .0013)); }, { passive: false });
  // Телескоп: приблизить оптически точку под курсором, повторно — вернуться
  function scope(x, y) {
    if (st.fall) return; first();
    if (cam.mag > 1.5) return unscope();
    const t = tanHalf(), a = aspect(), b = cv.getBoundingClientRect(), px = ((x - b.left) / b.width * 2 - 1) * t * a, py = (1 - (y - b.top) / b.height * 2) * t;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
    const qx = px * cr - py * sr, qy = px * sr + py * cr;
    // вперёд, вправо, вверх в базисе «на дыру, вправо, вверх»
    const f = [cp * cy - sy * qx - sp * cy * qy, cp * sy + cy * qx - sp * sy * qy, sp + cp * qy], l = Math.hypot(...f);
    fly({ r: cam.r, th: cam.th, roll: cam.roll, yaw: Math.atan2(f[1], f[0]), pitch: Math.asin(f[2] / l), mag: 8 }, 1.3); mark('');
  }
  const unscope = () => fly({ r: cam.r, th: cam.th, roll: cam.roll }, 1.1);
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('shot').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.key !== 'Escape') return;
    const k = e.key.toLowerCase(), s = .055; let hit = true;
    const mv = (x, y) => { st.fly = null; if (st.fall || cam.mag > 1.5) pan(-x * 40, -y * 40); else { cam.phi += x * s; cam.th = clamp(cam.th + y * s, .015, Math.PI - .015); mark(''); } first(); };
    if (k === 'arrowleft') mv(-1, 0); else if (k === 'arrowright') mv(1, 0); else if (k === 'arrowup') mv(0, -1); else if (k === 'arrowdown') mv(0, 1);
    else if (k === '+' || k === '=') zoomBy(-.14); else if (k === '-' || k === '_') zoomBy(.14);
    else if (k === ' ' && !/BUTTON|SUMMARY/.test(e.target.tagName)) play(!st.play);
    else if (k === 'h' || k === 'р') clean(); else if (k === 'l' || k === 'д') labels(!st.labels); else if (k === 'm' || k === 'ь') sound();
    else if (k === 'f' || k === 'а') full(); else if (k === 's' || k === 'ы') shot(); else if (k === 'g' || k === 'п') { p.grid = +!p.grid; syncAll(); }
    else if (k >= '1' && k <= String(SCENES.length)) go(SCENES[k - 1].id);
    else if (k === 'escape') { if (body.classList.contains('clean')) clean(); else if (st.fall) endFall(); else if (!$('panel').hidden) panel(false); else if (cam.mag > 1.02) unscope(); } else hit = false;
    if (hit) e.preventDefault();
  });

  // ---------- Кнопки ----------
  const play = on => { st.play = on; if (on && !p.speed) { p.speed = 7; paint('speed'); } const b = $('bPlay'); b.classList.toggle('paused', !on); b.title = on ? 'Остановить время (пробел)' : 'Пустить время (пробел)'; b.setAttribute('aria-label', on ? 'Остановить время' : 'Пустить время'); };
  const panel = on => {
    if (!on && $('panel').contains(document.activeElement)) $('bPanel').focus({ preventScroll: true });
    const t = on ? 'Закрыть меню' : 'Меню и настройки'; $('panel').hidden = !on; $('bPanel').setAttribute('aria-expanded', on); $('bPanel').title = t; $('bPanel').setAttribute('aria-label', t); if (on) { syncAll(); if (R) note(); hint(false); }
  };
  function clean() { const on = body.classList.toggle('clean'); if (on) { panel(false); say('Нажмите на экран или H, чтобы вернуть кнопки', 2600); setTimeout(() => cv.addEventListener('pointerup', function f() { if (!body.classList.contains('clean')) return cv.removeEventListener('pointerup', f); if (tap) { body.classList.remove('clean'); cv.removeEventListener('pointerup', f); } }), 50); } }
  const fullOn = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen; if (!fullOn) $('bFull').hidden = true;   // iPhone полный экран страницам не даёт
  async function full() {
    const d = document; try { await (d.fullscreenElement || d.webkitFullscreenElement ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : fullOn.call(d.documentElement)); } catch { say('Браузер не разрешил полный экран', 2200); }
  }
  const hint = on => $('hint').classList.toggle('on', on);
  let sayT = 0; function say(t, ms = 3200) { const e = $('say'); e.textContent = t; e.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => e.classList.remove('on'), ms); }

  // ---------- Тишина: когда на дыру просто смотрят, кнопки гаснут, и любое движение их возвращает ----------
  const HOVER = matchMedia('(hover:hover)').matches; let idleT = 0;
  const busy = () => !ready || body.classList.contains('booting') || body.classList.contains('falling') || !$('panel').hidden || $('shot').open || st.labels || ptr.size
    || (HOVER && document.querySelector('#top>:hover,#dock>:hover,#lens:hover')) || document.querySelector('#top :focus-visible,#dock :focus-visible,#lens :focus-visible');
  function wake(ms = 7000) { body.classList.remove('idle'); clearTimeout(idleT); if (!CALM) idleT = setTimeout(() => busy() ? wake() : body.classList.add('idle'), ms); }
  for (const t of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin']) addEventListener(t, () => wake(), { capture: true, passive: true });

  // ---------- Падение ----------
  function startFall() {
    if (st.fall) return endFall();
    hint(false); labels(false); panel(false); const th = clamp(cam.th, 20 * DEG, 160 * DEG), u = Math.abs(Math.cos(th)) < .17 ? (Math.cos(th) < 0 ? 100 : 80) * DEG : th;
    if (p.eht) go('main');
    body.classList.add('falling'); $('bFall').textContent = 'Вернуться'; mark('');
    fly({ r: clamp(cam.r, 14, 34), th: u, mag: .8 }, 1.6, () => {
      const r0 = cam.r, a = p.spin; cam.fall = Math.sqrt(Kerr.observer(a, r0, cam.th).al2);
      st.fall = { t: 0, r0, r1: Math.max(Kerr.innerHorizon(a) * 1.1, .34), d: 27, said: 0 }; say('Вы падаете. Осматривайтесь: тяните в любую сторону', 4200);
    });
  }
  function fallStep(dt) {
    const f = st.fall, rh = Kerr.horizon(p.spin); f.t += dt * (st.play ? 1 : 0);
    // Плавный разгон, затем радиус убывает в геометрической прогрессии: у горизонта есть время смотреть
    const x = clamp(f.t / f.d, 0, 1), e = x < .22 ? x * x / (.44 * .89) : (x - .11) / .89;
    cam.r = f.r0 * Math.exp(Math.log(f.r1 / f.r0) * e);
    const T = [[3.2, 'Фотонная сфера: здесь свет может летать по кругу'], [rh, 'Горизонт событий пройден. Отсюда не вернуться даже свету'], [rh * .55, 'Весь внешний мир сжался в светлую дугу']];
    if (f.said < 3 && cam.r < T[f.said][0]) say(T[f.said++][1], 4300);
    $('fade').style.opacity = clamp((x - .955) / .045, 0, 1);
    if (x >= 1 && !f.end) { f.end = 1; say('Сингулярность. Дальше известные законы физики не работают', 4200); setTimeout(endFall, CALM ? 1500 : 4400); }
  }
  function endFall() {
    if (!st.fall && !body.classList.contains('falling')) return;
    st.fall = null; st.fly = null; cam.fall = 0; body.classList.remove('falling'); $('bFall').textContent = 'Упасть внутрь';
    Object.assign(cam, HOME, { phi: cam.phi, r: 70 }); st.lr = Math.log(70); st.lm = 0; if (R) R.expoReset = 3; go('main');
    const F = $('fade'); F.style.transition = 'opacity 1.4s'; requestAnimationFrame(() => { F.style.opacity = 0; setTimeout(() => F.style.transition = '', 1500); });
  }

  // ---------- Подписи: точки находит тот же трассировщик, что и рендер ----------
  const labels = on => { st.labels = on; $('bLabels').setAttribute('aria-pressed', on); label.at = 0; if (!on) { $('labels').innerHTML = ''; $('lines').innerHTML = ''; } else if (cam.mag > 1.5) unscope(); };
  function label() {
    if (!st.labels || st.fall || !ready) return;
    const ob = Kerr.observer(p.spin, cam.r, cam.th), ri = Kerr.isco(p.spin), W = innerWidth, H = innerHeight, out = [];
    const t = tanHalf(), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
    const scr = (rho, chi) => {
      const f = Math.cos(rho), x = Math.sin(rho) * Math.cos(chi), y = Math.sin(rho) * Math.sin(chi);
      const z = f * cp * cy + x * cp * sy + y * sp, u = -f * sy + x * cy, v = -f * sp * cy - x * sp * sy + y * cp; if (z < .1) return null;
      const a = (u * cr + v * sr) / z / t / (W / H), b = (-u * sr + v * cr) / z / t; return [(a + 1) / 2 * W, (1 - b) / 2 * H];
    };
    const E = c => shadowEdge(ob, c), up = Math.PI / 2, eU = E(up), eL = E(Math.PI), eR = E(0), eD = E(-up), far = Math.min(1.3, 26 / cam.r + .2);
    const seek = (chi, r0, ok) => { let best = null, n = 0, s = 0; for (let i = 1; i <= 44; i++) { const rho = r0 + (far - r0) * (i / 44) ** 1.7, q = ray(ob, rho, chi); if (ok(q)) { s += rho; n++; best = 1; } else if (best) break; } return best ? s / n : null; };
    const inDisk = h => h && h.r > ri * 1.05 && h.r < p.rOut * .72, add = (pt, side, h, txt) => pt && pt[0] > 0 && pt[0] < W && pt[1] > 0 && pt[1] < H && out.push({ pt, side, h, txt });
    add(scr((eR - eL) / 2 * .2, 0), 1, 'Тень', 'Свет отсюда не приходит: он ушёл под горизонт событий');
    add(scr(E(2.5) * 1.012, 2.5), -1, 'Фотонное кольцо', 'Лучи, успевшие обогнуть дыру, прежде чем вырваться');
    if (p.disk) {
      const tilt = Math.abs(cam.th - Math.PI / 2), above = cam.th < Math.PI / 2, v = above ? up : -up, e = above ? eU : eD, e2 = above ? eD : eU;
      if (tilt < 1.05) { const s = seek(v, e * 1.01, q => inDisk(q.hits[0])); if (s) add(scr(s, v), 1, 'Дальняя сторона диска', 'Она за дырой, но её свет огибает тень и приходит к нам'); }
      if (tilt < .6) { const s = seek(-v, e2 * 1.01, q => q.hits[0] && q.hits[0].r > p.rOut && inDisk(q.hits[1])) || seek(-v, e2 * 1.01, q => inDisk(q.hits[1])); if (s) add(scr(s, -v), 1, 'Изнанка диска', 'Нижняя сторона, видимая под дырой'); }
      const sL = seek(Math.PI, eL * 1.01, q => inDisk(q.hits[0])), v0 = Kerr.omega(p.spin, ri) * ri;
      if (sL && tilt < 1.2) add(scr(sL, Math.PI), -1, 'Газ летит к нам', `Почти ${num(Math.round(v0 * 20) * 5)} % скорости света у края, поэтому здесь диск ярче и голубее`);
      const sR = seek(0, eR * 1.01, q => q.hits[0] && q.hits[0].r > ri && q.hits[0].r < ri * 1.5); if (sR) add(scr(sR, 0), 1, 'Внутренний край', 'Ближе устойчивых орбит нет: газ срывается внутрь');
    }
    // Кольцо Эйнштейна: луч приходит точно из-за дыры
    { const back = [-Math.sin(cam.th) * Math.cos(cam.phi), -Math.sin(cam.th) * Math.sin(cam.phi), -Math.cos(cam.th)]; let b = null, m = .06, c = cam.th < Math.PI / 2 ? 2.2 : -2.2;
      for (let i = 0; i < 70; i++) { const rho = E(c) * 1.05 + i * .011, q = ray(ob, rho, c); if (q.fate !== 'sky') continue; const d = Math.hypot(...q.dir.map((x, j) => x - back[j])); if (d < m) { m = d; b = rho; } }
      if (b && cam.r > 12) add(scr(b, c), -1, 'Кольцо Эйнштейна', 'Небо позади дыры, растянутое её притяжением в круг'); }
    place(out, W, H);
  }
  // Верх видимой части нижнего ряда
  const dockTop = () => Math.min(...['hud', 'scenes', 'bFall'].map(id => $(id).getBoundingClientRect()).filter(b => b.height).map(b => b.top), innerHeight);
  const dockVar = () => body.style.setProperty('--dock', innerHeight - dockTop() + 'px');   // над ним стоят подсказка и телескоп
  function place(list, W, H) {
    let back = '', svg = '';
    if (W < 600) { // узкий экран: номера на картинке, расшифровка под ней
      list.sort((a, b) => a.pt[1] - b.pt[1] || a.pt[0] - b.pt[0]);
      list.forEach((l, i) => svg += `<circle class="no" cx="${l.pt[0]}" cy="${l.pt[1]}" r="10"/><text x="${l.pt[0]}" y="${l.pt[1] + 4.5}">${i + 1}</text>`);
      $('labels').innerHTML = `<ol style="bottom:${H - dockTop() + 8}px">${list.map(l => `<li>${l.h}</li>`).join('')}</ol>`; $('lines').innerHTML = svg; return;
    }
    // Широкий экран: подписи по краям на тёмных плашках, к точкам тянутся выноски
    const low = H < 640, w = 236, g = Math.max(20, W * .02), gap = low ? 6 : 12, bot = dockTop() - 8;
    $('labels').innerHTML = list.map(l => `<div class="lb" style="${low ? 'max-' : ''}width:${w}px"><b>${l.h}</b>${low ? '' : l.txt}</div>`).join('');
    const el = [...$('labels').children], name = $('name').getBoundingClientRect(), tools = $('tools').getBoundingClientRect();
    for (const s of [-1, 1]) {
      const c = list.map((l, i) => ({ ...l, e: el[i], h: el[i].offsetHeight, w: el[i].offsetWidth })).filter(l => l.side === s).sort((a, b) => a.pt[1] - b.pt[1]);
      let y = (s < 0 ? name.bottom : tools.bottom) + 10;
      const ys = c.map(l => { y = Math.max(y, l.pt[1] - l.h / 2); const v = y; y += l.h + gap; return v; });
      for (let i = c.length - 1, lim = bot; i >= 0; i--) { ys[i] = Math.min(ys[i], lim - c[i].h); lim = ys[i] - gap; }
      c.forEach((l, i) => {
        const x = s > 0 ? Math.min(W - l.w - g, W / 2 + 700) : Math.max(g, W / 2 - 700 - l.w), ax = s > 0 ? x : x + l.w, ay = ys[i] + 19, q = `x1="${ax}" y1="${ay}" x2="${l.pt[0]}" y2="${l.pt[1]}"`;
        l.e.style.left = x + 'px'; l.e.style.top = ys[i] + 'px';
        back += `<line class="bg" ${q}/>`; svg += `<line ${q}/><circle cx="${l.pt[0]}" cy="${l.pt[1]}" r="4"/>`;
      });
    }
    $('lines').innerHTML = back + svg;
  }

  // ---------- Звук: низкий гул, высота и яркость зависят от расстояния ----------
  let au = null;
  function sound() {
    const b = $('bSound');
    if (au) { const a = au; au = null; a.g.gain.linearRampToValueAtTime(0, a.c.currentTime + .6); setTimeout(() => a.c.close(), 800); b.setAttribute('aria-pressed', false); return; }
    try {
      const c = new (window.AudioContext || window.webkitAudioContext)(), g = c.createGain(), f = c.createBiquadFilter(), N = c.sampleRate * 6, buf = c.createBuffer(2, N, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let v = 0; for (let i = 0; i < N; i++) { v = (v + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3.2; } for (let i = 0; i < 4000; i++) { const k = i / 4000; d[i] = d[i] * k + d[N - 4000 + i] * (1 - k); } }
      const n = c.createBufferSource(); n.buffer = buf; n.loop = true; n.loopEnd = 6 - 4000 / c.sampleRate; f.type = 'lowpass'; f.frequency.value = 160; f.Q.value = 1.2; n.connect(f).connect(g); n.start();
      const os = [36.7, 55.2, 73.1, 110.6].map((h, i) => { const o = c.createOscillator(), q = c.createGain(), l = c.createOscillator(), lg = c.createGain(); o.frequency.value = h; q.gain.value = .11 / (i + 1); l.frequency.value = .05 + i * .037; lg.gain.value = .05 / (i + 1); l.connect(lg).connect(q.gain); o.connect(q).connect(g); o.start(); l.start(); return o; });
      g.gain.value = 0; g.gain.linearRampToValueAtTime(.5, c.currentTime + 2); g.connect(c.destination); au = { c, g, f, os, h: [36.7, 55.2, 73.1, 110.6] }; b.setAttribute('aria-pressed', true);
    } catch { say('Звук недоступен в этом браузере', 2200); }
  }
  function hum() { if (!au) return; const n = clamp(8 / cam.r, .08, 4), t = au.c.currentTime; au.f.frequency.setTargetAtTime(110 + 420 * n, t, .3); au.os.forEach((o, i) => o.frequency.setTargetAtTime(au.h[i] * (1 + .12 * Math.min(n, 2)), t, .3)); }

  // ---------- Снимок ----------
  let shotting = null;
  function shot() {
    if (!ready || shotting) return; const D = $('shot'), a = aspect(), big = Math.min(navigator.maxTouchPoints > 1 && innerWidth < 1100 ? 2560 : 3840, R.gl.getParameter(R.gl.MAX_TEXTURE_SIZE));
    const W = a >= 1 ? big : Math.round(big * a), H = a >= 1 ? Math.round(big / a) : big;
    $('shotImg').hidden = $('bSave').hidden = true; $('shotBar').parentElement.hidden = false; $('shotText').textContent = `Считаю снимок ${W} × ${H}`; D.showModal(); shotting = { W, H, n: 0, N: 88 };
  }
  function shotStep() {
    const s = shotting, q = QUAL.max; if (!s.n) R.resize(s.W, s.H, .5);
    R.frame({ cam: view(), p: params(q), time: st.time, dt: 0, still: true, tiles: 4, adapt: s.n < 4 ? 0 : .02 }); s.n++; $('shotBar').style.width = s.n / s.N * 100 + '%';
    if (s.n < s.N) return;
    shotting = null;
    cv.toBlob(b => {
      layout(); if (!b) { $('shotText').textContent = 'Не удалось: видеокарте не хватило памяти'; return; }
      const i = $('shotImg'); URL.revokeObjectURL(i.src); i.src = URL.createObjectURL(b); i.hidden = false; $('shotBar').parentElement.hidden = true; $('bSave').hidden = false;
      $('shotText').textContent = `Снимок ${s.W} × ${s.H}`;
    }, 'image/png');
  }
  $('bSave').addEventListener('click', () => { const a = document.createElement('a'); a.href = $('shotImg').src; a.download = 'chernaya-dyra.png'; a.click(); });
  $('bShotClose').addEventListener('click', () => $('shot').close());
  $('shot').addEventListener('close', () => { if (shotting) { shotting = null; layout(); } });

  // ---------- Размер и адаптивное качество ----------
  const tune = {
    s: .5, dpr: 1, ema: 0, t: 0, ceil: 9, hold: 0, slow: false,
    reset() { this.ema = 0; this.t = 0; this.ceil = 9; this.dpr = 1; this.hold = 0; },
    tick(ms) {
      if (document.hidden || ms > 1500) return; const q = QUAL[st.quality];
      this.ema = this.ema ? this.ema * .9 + ms * .1 : ms; this.t += ms; this.hold -= ms; if (this.t < 650) return; this.t = 0;
      if (q.fixed) { if (this.s !== 1) { this.s = 1; layout(); } return; }
      let s = this.s; const e = this.ema, g = R.gpuMs;
      if (e > 25) { if (this.up) { this.ceil = s * .97; this.hold = 25e3; } s *= clamp(Math.sqrt(19 / e), .6, .94); this.up = false; }
      else if (e < 18.2 && s < q.max && (!g || g < 11.5)) { const n = Math.min(s * 1.1, q.max); if (n < this.ceil || this.hold < 0) { s = n; this.up = true; this.ceil = this.hold < 0 ? 9 : this.ceil; } }
      else this.up = false;
      if (s < .34) { if (this.dpr > .55 && e > 30) { this.dpr *= .82; s = .5; } else s = .34; }
      s = clamp(s, .34, q.max); if (Math.abs(s - this.s) > .015 || this.dpr !== this.last) { this.s = s; this.last = this.dpr; layout(); }
    }
  };
  function layout() {
    if (!R || shotting) return; const q = QUAL[st.quality], w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, q.dpr, Math.sqrt(q.px / (w * h))) * tune.dpr;
    R.resize(Math.round(w * d), Math.round(h * d), q.fixed ? 1 : Math.min(tune.s, q.max)); label.at = 0; dockVar();
    if (!$('panel').hidden) note();
  }
  const note = () => $('qNote').textContent = `Экран ${R.out[0]} × ${R.out[1]}, лучей за кадр ${num(R.res[0] * R.res[1])}`;
  const view = () => ({ r: cam.r, th: cam.th, phi: cam.phi, yaw: cam.yaw, pitch: cam.pitch, roll: cam.roll, fov: fov(), fall: cam.fall });
  const params = q => ({ ...p, jets: st.jets, milky: p.milky * st.mw, step: q.step, steps: q.steps, samples: q.samples * (cam.mag > 4 ? 1.5 : 1), detail: q.detail });

  // ---------- Главный цикл ----------
  let last = 0, seen = '', shown = '';
  function loop(now) {
    requestAnimationFrame(loop); if (!R || !ready || R.lost) return;
    const ms = now - (last || now); last = now; if (shotting) return shotStep();
    const dt = clamp(ms / 1e3, 0, .1); tune.tick(ms);
    if (st.fall) fallStep(dt); step(dt);
    // Если кадров мало, время идёт медленнее: иначе газ за кадр улетал бы слишком далеко
    const tdt = st.play ? Math.min(p.speed * dt, .3) : 0; st.time += tdt;
    const q = QUAL[st.quality], c = view(), P = params(q), key = JSON.stringify([c, P, R.out, R.res]);
    // Время стоит, камера тоже, картинка уже сошлась: незачем греть видеокарту
    if (tdt || key !== shown || R.accum < 260) R.frame({ cam: c, p: P, time: st.time, dt: tdt, still: !tdt, tiles: q.fixed ? 3 : 0, adapt: 1 - Math.exp(-2.2 * dt) });
    shown = key;
    frameNo++;
    const lx = cam.mag > 1.05 && !st.fall; if ($('lens').hidden === lx) { $('lens').hidden = !lx; } if (lx) $('lensX').textContent = '×' + num(cam.mag, cam.mag < 10 ? 1 : 0);
    if (frameNo % 12 === 0) { hud(); hum(); if (!$('panel').hidden) { paint('mag'); note(); } }
    if (st.labels && (now - (label.at || 0) > 160)) { const k = [cam.r, cam.th, cam.yaw, cam.pitch, cam.roll, cam.mag, p.spin, p.rOut, innerWidth, innerHeight].map(x => +(+x).toFixed(4)).join(); if (k !== seen || !label.at) { seen = k; label(); } label.at = now; }
  }

  // ---------- Запуск ----------
  const store = { get: k => { try { return localStorage.getItem('bh-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('bh-' + k, v); } catch { } } };
  const save = () => { store.set('quality', st.quality); store.set('mass', st.mass); };
  const wait = ms => new Promise(r => setTimeout(r, ms)), prog = (t, x) => { $('loadText').textContent = t; $('loadBar').style.width = x * 100 + '%'; };
  function fail(t) { body.classList.add('booting'); $('loadText').textContent = t; $('loadBar').parentElement.hidden = true; }

  /* Настоящий Млечный Путь. Если сеть медленная, картина запускается со звёздами, а он проявляется позже. */
  async function sky(R, n, faces) {
    const put = async im => { for (let i = 0; i < 6; i++) { const t = im && R.image(im[i]); R.skyFace(i, im ? n : 768, t); if (t) { R.free(t); im[i].close(); } R.gl.flush(); await wait(16); } };
    const im = await Promise.race([faces, wait(5000)]);
    if (im) return put(im);
    st.mw = 0; R.skyFace(0, 8); for (let i = 1; i < 6; i++) R.skyFace(i, 8);
    faces.then(async im => { if (!im) $('mwCredit').textContent = 'Млечный Путь вычислен.'; await put(im); for (const t0 = performance.now(); st.mw < 1; await wait(30)) st.mw = Math.min((performance.now() - t0) / 1800, 1); }).catch(console.error);
  }
  async function start() {
    body.classList.add('booting');
    if (QUAL[store.get('quality')]) st.quality = store.get('quality');
    setMass(+store.get('mass') || st.mass);
    buildControls();
    $('scenes').innerHTML = SCENES.map((s, i) => `<button type="button" data-id="${s.id}" title="Клавиша ${i + 1}">${s.name}</button>`).join('');
    $('scenes').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.id); });
    $('bFall').onclick = () => body.classList.contains('falling') ? endFall() : startFall();
    mark(st.scene); centre(st.scene || 'main'); document.fonts?.ready.then(() => { centre(st.scene || 'main'); dockVar(); }); if (!document.fullscreenEnabled) $('bFull').hidden = true;
    $('bPlay').onclick = () => play(!st.play); $('bLabels').onclick = () => { panel(false); labels(!st.labels); }; $('bSound').onclick = sound; $('bShot').onclick = () => { panel(false); shot(); }; $('bFull').onclick = full; $('bHide').onclick = clean;
    $('bPanel').onclick = () => panel($('panel').hidden); $('bClose').onclick = () => panel(false); $('bLens').onclick = unscope;
    $('mass').addEventListener('change', e => { st.massWas = 0; setMass(+e.target.value); save(); });
    play(st.play);

    const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900), N = phone ? 1024 : 2048;
    const stars = fetch('data/stars.json').then(r => r.ok ? r.json() : null).catch(() => null), faces = Sky.load(N).catch(() => null);
    try { R = new Renderer(cv); } catch (e) { return fail('Этому браузеру не хватает WebGL 2, поэтому показана неподвижная картинка. Откройте страницу в свежем Chrome, Safari, Firefox или Edge.'); }
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); R.lost = true; $('view').classList.remove('on'); body.classList.add('booting'); $('load').classList.remove('off'); fail('Видеокарта прервала работу. Обновите страницу и выберите качество «Плавно».'); store.set('quality', 'fast'); });
    try {
      prog('Собираю шейдеры', .08); await wait(20);
      const names = R.compileAll(), t0 = performance.now();
      for (;;) { const n = names.filter(k => R.ready(k)).length; prog('Собираю шейдеры', .08 + .5 * n / names.length); if (n === names.length || performance.now() - t0 > 9e4) break; await wait(60); }
      for (const n of names) { R.finish(n); }
      prog('Готовлю турбулентность газа', .62); await wait(16);
      const info = R.gl.getExtension('WEBGL_debug_renderer_info'), gpu = info ? String(R.gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '', soft = /swiftshader|llvmpipe|basic render|software/i.test(gpu);
      R.blackbody(); R.makeNoise(!phone && !soft, phone || soft ? 4 : 8); R.makeMap(...(soft ? [1024, 512] : phone ? [1536, 768] : [2048, 1024]));
      if (soft) { tune.dpr = .6; tune.s = .5; }
      prog('Строю Млечный Путь', .72); await sky(R, N, faces);
      prog('Расставляю звёзды', .88); const s = await stars; await wait(16);
      R.setStars(Sky.build(s ? Sky.unpack(s.data, s.count) : Sky.random(30000))); prog('Готово', 1);
      layout(); ready = true; hud(); syncAll(); requestAnimationFrame(loop);
      while (frameNo < 3) await wait(40);
      cv.classList.add('on'); $('load').classList.add('off'); body.classList.remove('booting'); dockVar(); wake(14000);
      if (soft) say('Страница работает без видеокарты, поэтому медленно. Включите аппаратное ускорение в браузере', 7000);
      setTimeout(() => $('poster').remove(), 1500); setTimeout(() => { if (!st.touched && !st.fall) hint(true); setTimeout(() => hint(false), 9000); }, 1400);
      setTimeout(() => R.wantJets(), 2500);
    } catch (e) { console.error(e); fail('Не получилось запустить рендер на этой видеокарте, показана неподвижная картинка.'); }
  }
  addEventListener('resize', () => { layout(); centre(st.scene); });
  document.addEventListener('visibilitychange', () => { last = 0; tune.t = 0; });
  // Доступ для проверок и любопытных
  window.BH = { st, cam, p, go, fly, label, labels, panel, scope, startFall, tune, layout, get R() { return R; }, get ready() { return ready; } };
  start();
}

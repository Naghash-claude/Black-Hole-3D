/*
  Физика керровской чёрной дыры (единицы G = c = M = 1).

  Нулевые геодезические записаны во «времени Мино», где радиальное и угловое
  движения разделяются. Вместо r берём w = 1/r, вместо углов — единичный вектор n:

    w'' = (a²E² − C) w + 3K w² − 2a²Q w³
    n'' = −(C + 2a²E² n_z²) n + a²E² n_z ẑ

  Все правые части — многочлены: нет особенностей ни на бесконечности (w = 0),
  ни на оси вращения, ни на горизонте. Увлечение пространства даёт отдельный
  поворот ψ вокруг оси; он взят во входящих координатах Керра, поэтому камера
  может пересечь горизонт событий.

  Тот же код в одинарной точности работает в шейдере (js/shaders.js).
*/
const Kerr = (() => {
  const horizon = a => 1 + Math.sqrt(1 - a * a);
  const innerHorizon = a => 1 - Math.sqrt(1 - a * a);

  // Последняя устойчивая круговая орбита (по вращению)
  function isco(a) {
    const z1 = 1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
    const z2 = Math.sqrt(3 * a * a + z1 * z1);
    return 3 + z2 - Math.sqrt((3 - z1) * (3 + z1 + 2 * z2));
  }
  const omega = (a, r) => 1 / (r * Math.sqrt(r) + a);
  const period = (a, r) => 2 * Math.PI / omega(a, r);

  // Удельные энергия и момент круговой орбиты радиуса r
  function orbit(a, r) {
    const s = Math.sqrt(r), d = Math.sqrt(r * r * r - 3 * r * r + 2 * a * r * s);
    return {
      ut: (r * s + a) / d,
      E: (r * r - 2 * r + a * s) / (r * Math.sqrt(r * r - 3 * r + 2 * a * s)),
      L: s * (r * r - 2 * a * s + a * a) / (r * Math.sqrt(r * r - 3 * r + 2 * a * s))
    };
  }

  /*
    Система отсчёта наблюдателя в точке (r, θ).
    fall = 0: зависший наблюдатель (нулевой момент импульса).
    fall = E0 > 0: падает из состояния покоя с энергией E0; формулы гладкие на горизонте.
  */
  function observer(a, r, th, fall = 0) {
    const c = Math.cos(th), s = Math.max(Math.sin(th), 1e-6);
    const S = r * r + a * a * c * c, D = r * r - 2 * r + a * a;
    const A = (r * r + a * a) ** 2 - a * a * D * s * s;
    const al2 = S * D / A;
    let eT, v, rS;
    if (fall > 0) {
      v = Math.sqrt(Math.max(0, 1 - al2 / (fall * fall)));
      eT = fall; rS = fall * Math.sqrt(A);
    } else {
      v = 0; eT = Math.sqrt(Math.max(al2, 0)); rS = Math.sqrt(Math.max(S * D, 0));
    }
    return {
      a, r, th, w: 1 / r, u: c, s,
      eT, v, om: 2 * a * r / A,
      cL: s * Math.sqrt(A / S), sqS: Math.sqrt(S), sqAS: Math.sqrt(A / S),
      wS: rS / (r * r), al2, A, S, D
    };
  }

  // Начальные данные луча, пущенного из камеры назад во времени.
  // V — направление взгляда в местном базисе (r, θ, φ), phi — азимут камеры.
  function launch(ob, V, phi) {
    const { a, u, s } = ob, cp = Math.cos(phi), sp = Math.sin(phi);
    const n = [s * cp, s * sp, u];
    const eth = [u * cp, u * sp, -s], eph = [-sp, cp, 0];
    const L = -V[2] * ob.cL;
    const E = ob.eT * (1 + ob.v * V[0]) + ob.om * L;
    const m = [0, 1, 2].map(i => ob.sqS * V[1] * eth[i] + ob.sqAS * V[2] * eph[i]);
    const C = m[0] ** 2 + m[1] ** 2 + m[2] ** 2 - a * a * E * E * u * u;
    const k = 1 / Math.sqrt(Math.max(C, 0) + 3 * E * E + 1e-9);
    return { a, E, L, C, Q: C - L * L, K: C - 2 * a * E * L + a * a * E * E, k, w: ob.w, wp: -ob.wS * (V[0] + ob.v) * k, n, m: m.map(x => x * k), psi: 0 };
  }

  // Скорость увлечения ψ (входящие координаты Керра), параметр — обратный
  function psiRate(q, w, wp) {
    const { a, E, L, K, k } = q, wf = -wp / k;
    const Pw = E * (1 + a * a * w * w) - a * L * w * w;
    const f = wf > 0 ? K * w * w / (Pw + wf) : (Pw - wf) / (1 - 2 * w + a * a * w * w);
    return -a * (f - E) * k;
  }

  /*
    Трассировка одного луча. Возвращает судьбу луча, направление на небо
    и список пересечений плоскости диска.
  */
  function trace(q, step = 0.05, maxSteps = 4000) {
    const { a, E, C, Q, K, k } = q, k2 = k * k, ae = a * a * E * E * k2;
    const c1 = ae - C * k2, c2 = 3 * K * k2, c3 = -2 * a * a * Q * k2, e1 = C * k2;
    const fw = w => w * (c1 + w * (c2 + w * c3));
    const fn = n => { const g = -(e1 + 2 * ae * n[2] * n[2]); return [g * n[0], g * n[1], g * n[2] + ae * n[2]]; };
    const wH = 1 / horizon(a), hits = [];
    let { w, wp, n, m, psi } = q, h = step, r0 = psiRate(q, w, wp), wMax = w;
    const mix = (A, B, C2, f, g) => A.map((x, i) => x + f * B[i] + g * C2[i]);
    for (let i = 0; i < maxSteps; i++) {
      const a0 = fw(w), b0 = fn(n);
      const w1 = w + .5 * h * wp + .125 * h * h * a0, n1 = mix(n, m, b0, .5 * h, .125 * h * h);
      const a1 = fw(w1), b1 = fn(n1);
      const w2 = w + h * wp + .5 * h * h * a1, n2 = mix(n, m, b1, h, .5 * h * h);
      const a2 = fw(w2), b2 = fn(n2);
      const wN = w + h * wp + h * h / 6 * (a0 + 2 * a1), pN = wp + h / 6 * (a0 + 4 * a1 + a2);
      const nN = n.map((x, j) => x + h * m[j] + h * h / 6 * (b0[j] + 2 * b1[j]));
      const mN = m.map((x, j) => x + h / 6 * (b0[j] + 4 * b1[j] + b2[j]));
      const wm = .5 * (w + wN) + h * (wp - pN) / 8, pm = 1.5 * (wN - w) / h - .25 * (wp + pN);
      const r1 = psiRate(q, wm, pm);
      const captured = wN >= wH * .9995 && pN > 0;
      const r2 = captured ? r1 : psiRate(q, Math.max(wN, 0), pN);
      const dpsi = h / 6 * (r0 + 4 * r1 + r2);
      const H = (p0, d0, p1, d1, t) => {
        const t2 = t * t, t3 = t2 * t;
        return p0 * (2 * t3 - 3 * t2 + 1) + d0 * h * (t3 - 2 * t2 + t) + p1 * (3 * t2 - 2 * t3) + d1 * h * (t3 - t2);
      };
      if (n[2] * nN[2] < 0) {
        let t = n[2] / (n[2] - nN[2]);
        for (let j = 0; j < 4; j++) {
          const e = 1e-5, f = H(n[2], m[2], nN[2], mN[2], t);
          t -= f / ((H(n[2], m[2], nN[2], mN[2], t + e) - f) / e);
        }
        const wc = H(w, wp, wN, pN, t);
        if (wc > 0 && !(captured && wc > wH))
          hits.push({ r: 1 / wc, phi: Math.atan2(H(n[1], m[1], nN[1], mN[1], t), H(n[0], m[0], nN[0], mN[0], t)) + psi + t * dpsi, down: n[2] > 0 });
      }
      if (captured) return { fate: 'hole', hits, wMax: wH, steps: i + 1 };
      if (wN <= 0) {
        let t = w / (w - wN);
        for (let j = 0; j < 4; j++) {
          const e = 1e-5, f = H(w, wp, wN, pN, t);
          t -= f / ((H(w, wp, wN, pN, t + e) - f) / e);
        }
        const x = H(n[0], m[0], nN[0], mN[0], t), y = H(n[1], m[1], nN[1], mN[1], t), z = H(n[2], m[2], nN[2], mN[2], t);
        const p = psi + dpsi * t, c = Math.cos(p), s = Math.sin(p), l = Math.hypot(x, y, z);
        return { fate: 'sky', hits, wMax, dir: [(x * c - y * s) / l, (x * s + y * c) / l, z / l], steps: i + 1 };
      }
      w = wN; wp = pN; n = nN; m = mN; psi += dpsi; r0 = r2; wMax = Math.max(wMax, w);
    }
    return { fate: 'lost', hits, wMax, steps: maxSteps };
  }

  return { horizon, innerHorizon, isco, omega, period, orbit, observer, launch, psiRate, trace };
})();
if (typeof module !== 'undefined') module.exports = Kerr;

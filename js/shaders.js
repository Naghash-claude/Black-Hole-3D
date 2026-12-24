/*
  Шейдеры (WebGL 2). Кадр собирается так:

    NOISE2 / NOISE3 / SKYGEN   один раз при старте: шум и диффузное небо
    BAKE    карта турбулентности диска в координатах (азимут, ln r), каждый кадр
    GEO     трассировка света в метрике Керра + объёмный диск и джеты
    TAA     накопление кадров со сдвигом луча внутри пикселя, повышение разрешения
    SKY     звёзды и Млечный Путь по направлениям лучей, пришедших с неба
    DOWN/UP свечение, EXPO — автоэкспозиция, FINAL — цвет и вывод
*/
const Shaders = (() => {
  const head = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp samplerCube;
precision highp usampler2D;
#define PI 3.14159265359
#define TAU 6.28318530718
`;

  const VERT = `#version 300 es
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

  // Целочисленный хеш PCG: одинаковый результат на всех видеокартах
  const hash = `
uvec3 pcg3(uvec3 v){
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 h33(ivec3 p){ return vec3(pcg3(uvec3(p))) * (1. / 4294967295.); }
`;

  // Градиентный шум с периодом per по каждой оси
  const gnoise = `
vec3 grad3(ivec3 c, ivec3 per, int seed){
  c = ((c % per) + per) % per;
  vec3 g = h33(c + ivec3(seed * 101, seed * 57, seed * 31)) * 2. - 1.;
  return g / max(length(g), 1e-3);
}
float gn(vec3 p, ivec3 per, int seed){
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  float r = 0.;
  vec4 a, b;
  #define G(x,y,z) dot(grad3(i + ivec3(x,y,z), per, seed), f - vec3(x,y,z))
  a = vec4(G(0,0,0), G(1,0,0), G(0,1,0), G(1,1,0));
  b = vec4(G(0,0,1), G(1,0,1), G(0,1,1), G(1,1,1));
  a = mix(a, b, u.z);
  a.xy = mix(a.xy, a.zw, u.y);
  return mix(a.x, a.y, u.x) * 1.5;
}
`;

  const NOISE2 = head + hash + gnoise + `
uniform float uSize;
out vec4 o;
float fbm(vec2 p, int f, int oct, int seed, float gain){
  float s = 0., a = 1., n = 0.;
  for (int i = 0; i < oct; i++) {
    s += a * gn(vec3(p * float(f), .37 + float(i) * .61), ivec3(f, f, 64), seed + i);
    n += a * a; a *= gain; f *= 2;
  }
  return s / sqrt(n);
}
float ridge(vec2 p, int f, int oct, int seed){
  float s = 0., a = 1., n = 0., w = 1.;
  for (int i = 0; i < oct; i++) {
    float v = 1. - abs(gn(vec3(p * float(f), .73 + float(i) * .37), ivec3(f, f, 64), seed + i)) * 1.7;
    v = max(v, 0.); v *= v * w; w = clamp(v * 1.6, 0., 1.);
    s += a * v; n += a; a *= .6; f *= 2;
  }
  return s / n;
}
void main(){
  vec2 p = gl_FragCoord.xy / uSize;
  o = vec4(
    fbm(p, 6, 6, 1, .62) * .5 + .5,
    fbm(p, 9, 6, 11, .72) * .5 + .5,
    ridge(p, 7, 6, 23),
    fbm(p, 32, 4, 41, .8) * .5 + .5);
}`;

  const NOISE3 = head + hash + gnoise + `
uniform float uSize, uZ;
out vec4 o;
float fbm(vec3 p, int f, int oct, int seed, float gain){
  float s = 0., a = 1., n = 0.;
  for (int i = 0; i < oct; i++) {
    s += a * gn(p * float(f), ivec3(f), seed + i);
    n += a * a; a *= gain; f *= 2;
  }
  return s / sqrt(n);
}
float cells(vec3 p, int f, int seed){
  p *= float(f); ivec3 i = ivec3(floor(p)); vec3 q = fract(p); float d = 1e3;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 c = ivec3(x, y, z), k = ((i + c) % f + f) % f;
    vec3 v = vec3(c) + h33(k + seed) - q; d = min(d, dot(v, v));
  }
  return sqrt(d);
}
void main(){
  vec3 p = vec3(gl_FragCoord.xy, uZ + .5) / uSize;
  int oc = uSize > 100. ? 3 : 2;                      // не мельче 6 точек на волну, иначе проступает сетка
  float n = fbm(p, 4, oc, 3, .6), m = fbm(p, 5, oc, 17, .75);
  float c = 1. - (cells(p, 6, 5) * .65 + cells(p, 12, 9) * .35) * 1.25;
  o = vec4(n * .5 + .5, m * .5 + .5, clamp(c, 0., 1.), 1. - min(abs(n) * 1.9, 1.));
}`;

  /*
    Карта диска: x — азимут, y — ln r. Газ на каждом радиусе вращается со своей
    угловой скоростью, поэтому сгустки растягиваются в закрученные нити.
    Узор складывается из «поколений»: каждое рождается, растягивается сдвигом
    по точной формуле φ₀ = φ − Ω(r)·возраст и гаснет, уступая место следующему.
    Время жизни пропорционально местному периоду обращения (полосы по октавам).
  */
  const BAKE = head + `
#define BANDS 9
uniform sampler2D uNz;
uniform vec2 uSize;
uniform vec4 uMap;            // ln r0, 1/длина, длина
uniform vec4 uLay[BANDS * 3]; // возраст, сдвиг x, сдвиг y, вес
uniform vec4 uD;              // r внутр. края, r внешн. края, спин, опорный период
uniform vec4 uP;              // Ω на горизонте, контраст, извилистость, время
out vec4 o;

float Omega(float r){
  float s = r * sqrt(r), k = 1. / (s + uD.z);
  if (r < uD.x) { float t = (uD.x - r) / (uD.x - exp(uMap.x)); float ki = 1. / (uD.x * sqrt(uD.x) + uD.z); k = mix(ki, uP.x, t * t * .6); }
  return k;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uSize;
  float phi = uv.x * TAU, lr = uMap.x + uv.y * uMap.z, r = exp(lr);
  float dphi = TAU / uSize.x, dlr = uMap.z / uSize.y;
  float om = Omega(r), sh = (Omega(r * 1.01) - om) / .00995;
  float beta = clamp(log2(TAU / om / uD.w) + 1.5, 0., float(BANDS) - 1.01);
  int k = int(beta); float f = beta - float(k);
  vec2 wb = vec2(cos(f * PI * .5), sin(f * PI * .5));
  vec4 S = vec4(0.); vec4 R = vec4(0.); float W = 0., Wl = 0.;
  for (int b = 0; b < 2; b++) for (int l = 0; l < 3; l++) {
    vec4 q = uLay[(k + b) * 3 + l];
    float w = q.w * (b == 0 ? wb.x : wb.y);
    if (w < .004) continue;
    float wind = uP.z - sh * q.x;                    // закрутка: dφ₀/dln r
    float a = (phi - om * q.x + uP.z * lr) / TAU;
    vec2 gx = vec2(dphi / TAU, 0.), gy = vec2(wind / TAU, 0.) * dlr;
    #define N(kx, ky, sd) textureGrad(uNz, vec2(a * kx, lr * ky) + q.yz + sd, gx * kx, gy * kx + vec2(0., ky * dlr))
    vec4 n0 = N(1., .36, vec2(.13, .71));
    vec4 n1 = N(2., .85, vec2(0.));
    vec4 n2 = N(4., 1.9, vec2(.37, .19));
    vec4 n3 = N(9., 4.3, vec2(.59, .43));
    S += w * vec4(n0.r - .5, n1.g - .5, n2.g - .5, n3.a - .5);
    float ag = w * smoothstep(3., 10., wind);        // нити вытягивает сдвиг: у молодых сгустков их ещё нет
    R += ag * vec4(n0.b, n1.b, n2.b, n3.b);
    W += w * w; Wl += ag;
  }
  W = 1. / sqrt(W + 1e-4);
  S *= W * 2.; R = (R - .47 * Wl) * W * 1.5;          // нулевое среднее, единый разброс
  // Плотность логнормальна, как в расчётах магнитной турбулентности
  float big = S.x, mid = S.y, fine = S.z + .6 * S.w;
  float fil = R.x * .8 + R.y + R.z * .75 + R.w * .5;  // гребни: тонкие яркие нити
  float n = big * .80 + mid * .75 + fine * .45 + fil * .62;
  float d = exp(uP.y * (n * 1.35 - .30 * uP.y)) * .86 + .14;
  // Кольцевые волны плотности
  float ring = texture(uNz, vec2(.31 + uP.w * 2e-5, lr * .9)).g + texture(uNz, vec2(.77, lr * 2.7)).r - 1.;
  d *= exp(ring * .55);
  float sp = phi * 2. + 7.5 * lr - uP.w * .035 + big * 1.6 + ring * 1.5;
  float sq = phi * 3. + 11. * lr - uP.w * .052 + mid * 1.2 + 1.7;
  d *= exp(.42 * cos(sp) + .22 * cos(sq));
  // Внешний край рваный, внутренний обрывается за последней устойчивой орбитой
  float e = (lr - log(uD.y)) + (big * .22 + mid * .14) * 1.3;
  d *= 1. - smoothstep(-.50, .06, e);
  float x = log(r / uD.x);
  float inner = smoothstep(-.02, .035, x + (mid + fine) * .012);
  float fall = exp(min(x, 0.) * 15.) * .20 * smoothstep(-1.1, 1.3, mid + fil * .7);
  d *= mix(fall, 1., inner);
  float heat = .13 * fil + .10 * mid + .06 * big + .05 * fine;
  float puff = clamp(.60 + big * .30 + mid * .24 + fil * .10 + fine * .06, .22, 1.);
  o = vec4(d, heat, puff, fine + fil * .5);
}`;

  /*
    Рельеф: внешние слои диска освещены раскалённым центром. Склон, обращённый
    к центру, светлее; за гребнем лежит тень. Считается по карте высот.
  */
  const RELIEF = head + `
uniform sampler2D uT; uniform vec2 uSize; uniform float uDlr;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uSize, px = 1. / uSize;
  vec4 c = textureLod(uT, uv, 0.);
  float h = c.z * min(c.x, 1.), sh = 0., ao = 0.;
  for (int i = 1; i <= 7; i++) {
    // Тень дальнего гребня размыта вбок: иначе мелкие бугры чертили бы радиальные волоски
    float t = float(i * i) * .9 + 1., b = t * .30; vec4 q = textureLod(uT, uv - vec2(b * px.x, t * px.y), 0.), q2 = textureLod(uT, uv - vec2(-b * px.x, t * px.y), 0.);
    float g = .5 * (q.z * min(q.x, 1.) + q2.z * min(q2.x, 1.));
    sh = max(sh, (g - h) / (1. + t * .16));
    ao += (g - h) / (1. + t * .5);
  }
  float lit = clamp(1. - sh * 1.9 - ao * .28, .12, 1.75);
  o = vec4(c.x, c.y, c.z, lit);
}`;

  /*
    Главный проход. Для каждого пикселя луч выпускается из камеры назад во времени
    и интегрируется методом Рунге — Кутты — Нюстрёма 4-го порядка.
  */
  const GEO = head + `
layout(location = 0) out vec4 o0;   // свечение, прозрачность к небу
layout(location = 1) out uvec4 o1;  // направление на небо (биты float), вес диска и флаг
layout(location = 2) out uvec2 o2;  // точка диска, которую видит пиксель
uniform vec2 uRes, uJit, uTan;
uniform mat3 uCam;                  // вправо, вверх, вперёд в базисе (r, θ, φ)
uniform vec3 uN, uETh, uEPh;
uniform vec4 uOb1;                  // eT, скорость падения, ω, cL
uniform vec4 uOb2;                  // √Σ, √(A/Σ), w²·rS, w камеры
uniform vec4 uBH;                   // спин, 1/r горизонта, шаг, угловой размер пикселя
uniform vec4 uD;                    // r внутр., r внешн., полутолщина, непрозрачность
uniform vec4 uI;                    // E, L на внутренней орбите, температура, яркость
uniform vec4 uF;                    // доля Доплера, показатель T(r), —, джеты
uniform vec4 uMap;                  // ln r0, 1/длина, длина
uniform vec4 uE;                    // разброс температуры, рельеф, свечение разреженного газа
uniform vec4 uJet;                  // время, скорость, яркость, —
uniform vec4 uLay[27];
uniform float uPref, uOmH, uSeed, uQ, uMapDT;
uniform int uSteps, uMarch, uOct;      // границы циклов заданы снаружи: так компилятор Direct3D не разворачивает их
uniform sampler2D uMapT, uBB, uBN;
uniform sampler3D uN3;

vec3 bb(float T){ return textureLod(uBB, vec2(log2(T / 500.) / 6.643856, .5), 0.).rgb; }

float Omega(float r){
  float s = r * sqrt(r), k = 1. / (s + uBH.x);
  if (r < uD.x) { float rh = 1. / uBH.y, t = (uD.x - r) / (uD.x - rh * 1.004); float ki = 1. / (uD.x * sqrt(uD.x) + uBH.x); k = mix(ki, uOmH, t * t * .6); }
  return k;
}

// Энергия фотона в системе газа (при единичной энергии у наблюдателя), т. е. 1/g
float gasEnergy(float r, float E, float L, float pr){
  float a = uBH.x;
  if (r >= uD.x) {
    float s = r * sqrt(r);
    return (s + a) / sqrt(max(s * s - 3. * r * r + 2. * a * s, 1e-4)) * (E - L / (s + a));
  }
  // За последней устойчивой орбитой газ падает по спирали с её энергией и моментом
  float D = max(r * r - 2. * r + a * a, 1e-3);
  float ut = ((r * r * r + a * a * r + 2. * a * a) * uI.x - 2. * a * uI.y) / (r * D);
  float up = (2. * a * uI.x + (r - 2.) * uI.y) / (r * D);
  float ur = -sqrt(2. / (3. * uD.x)) * pow(max(uD.x / r - 1., 0.), 1.5);
  return ut * E - up * L - pr * ur / D;
}

// Мелкая структура газа: объёмный шум, который сносится и растягивается вместе с потоком.
// fr, fp — размер пикселя на диске по ln r и по азимуту
float detail(float phi, float lr, float z, float om, float fr, float fp, float rnd){
  float beta = clamp(log2(TAU / om / uPref) + 1.5, 0., 7.99);
  int k = int(beta); if (fract(beta) > rnd) k++;
  float s = 0., W = 0.;
  if (max(fr * 5., fp) > .16) return 0.;
  for (int l = 0; l < 3; l++) {
    vec4 q = uLay[k * 3 + l];
    if (q.w < .12) continue;
    // Сдвиг сжимает узор по радиусу: чем старше слой, тем раньше гаснут мелкие октавы, иначе пошла бы рябь
    float wd = 4. + 1.5 * om * q.x, dp = max(fr * sqrt(25. + .91 * wd * wd), fp * .95);
    float a = (phi - om * q.x + 4. * lr) / TAU;
    vec3 p = vec3(a * 6., lr * 5., z * .20) + q.yzy;
    vec4 t = textureLod(uN3, p, log2(dp * 64.));
    float v = ((t.r - .5) * 1.1 + (t.a - .55) * .7) * clamp(2.2 - log2(dp * 52.) * .9, 0., 1.);
    // Чем ближе камера, тем больше октав: деталь не кончается при увеличении.
    // Частоты по азимуту целые (3, 8, 21, 55…), иначе на φ = ±π остался бы шов
    float f = 3., f0 = 1., g = .75; vec2 wv = t.rg - .5;
    for (int j = 0; j < uOct; j++) {
      float vis = clamp(2.2 - log2(dp * 52. * f) * .9, 0., 1.);
      if (vis <= 0.) break;
      // Решётка шума поворачивается от октавы к октаве и искривляется предыдущей: завитки вместо сетки
      vec2 e = ((j & 1) == 0 ? vec2(p.x + p.y, p.y - p.x) : p.xy) * f + wv * .55;
      vec4 u = textureLod(uN3, vec3(e, p.z * (1.6 + float(j))) + float(j) * .37, log2(dp * f * 64.)); wv = u.rg - .5;
      v += g * vis * ((u.g - .5) * 1.1 + (u.a - .55) * .8);
      float fn = 3. * f - f0; f0 = f; f = fn; g *= .80;
    }
    s += q.w * v; W += q.w * q.w;
  }
  return s / sqrt(W + 1e-4);
}

#define JETR(z) (.30 + .40 * pow(z, .6))
// Участок луча внутри одного шага интегратора: кубическая интерполяция по концам
float sW, sP, sWN, sPN, sH, sPsi, sDps; vec3 sN, sM, sNN, sMN;
#define HM(P0, D0, P1, D1, t) ((P0) * ((2. * t - 3.) * t * t + 1.) + (P1) * ((3. - 2. * t) * t * t) + sH * ((D0) * (((t - 2.) * t + 1.) * t) + (D1) * ((t - 1.) * t * t)))
void along(float t, out float ww, out float u, out float ph){
  vec3 e = HM(sN, sM, sNN, sMN, t); ww = HM(sW, sP, sWN, sPN, t); u = e.z; ph = atan(e.y, e.x) + sPsi + sDps * t;
}
void main(){
  float a = uBH.x, a2 = a * a, H = uD.z;
  vec2 fc = gl_FragCoord.xy + uJit;
  vec2 p = fc / uRes * 2. - 1.;
  vec3 V = normalize(uCam * vec3(p * uTan, 1.));
  float rnd = fract(texelFetch(uBN, ivec2(gl_FragCoord.xy) & 63, 0).r + uSeed);

  // Сохраняющиеся величины луча: энергия, момент импульса, постоянная Картера
  float L = -V.z * uOb1.w, E = uOb1.x * (1. + uOb1.y * V.x) + uOb1.z * L;
  vec3 n = uN, m = uOb2.x * V.y * uETh + uOb2.y * V.z * uEPh;
  float ae = a2 * E * E, C = dot(m, m) - ae * n.z * n.z;
  float Q = C - L * L, K = C - 2. * a * E * L + ae;
  float k = 1. / sqrt(max(C, 0.) + 3. * E * E + 1e-9), k2 = k * k;
  float w = uOb2.w, wp = -uOb2.z * (V.x + uOb1.y) * k;
  m *= k;
  float c1 = (ae - C) * k2, c2 = 3. * K * k2, c3 = -2. * a2 * Q * k2, e1 = C * k2, e2 = ae * k2;
  float psi = 0., wf = -wp / k, wH = uBH.y;
  #define PSIRATE(res, W, WP) { float wf_ = -(WP) / k, W2 = (W) * (W), Pw = E * (1. + a2 * W2) - a * L * W2; \\
    res = -a * k * ((wf_ > 0. ? K * W2 / (Pw + wf_) : (Pw - wf_) / max(1. - 2. * (W) + a2 * W2, 1e-5)) - E); }
  float q0; PSIRATE(q0, w, wp)

  // Расхождение соседних лучей: размер пикселя на диске с учётом линзирования
  float sa = max(V.y * V.y + V.z * V.z, .004);
  float j0 = 0., jp = w * uBH.w / sa, fphi = uBH.w / sqrt(sa);

  vec3 col = vec3(0.); float T = 1.;
  vec3 dir = vec3(0.); float fate = 0.;
  vec3 best = vec3(0.); vec4 cur = vec4(0.); float layer = 0., bestL = 0.; // точка плоскости, вес, номер пересечения
  float h = uBH.z, ds = 0., carry = 0.; bool run = false, fine = false;  // ход внутри диска продолжается от шага к шагу

  // Под горизонтом: свет, который не вошёл снаружи через горизонт событий, у настоящей
  // дыры, возникшей при коллапсе, не существует — там чернота
  float rp = 1. / wH; bool dark = w > wH && E * (rp * rp + a2) - a * L <= 0.;
  if (dark) { T = 0.; fate = -1.; }

  for (int i = 0; i < uSteps && !dark; i++) {
    float A0 = w * (c1 + w * (c2 + w * c3));
    vec3 B0 = -(e1 + 2. * e2 * n.z * n.z) * n; B0.z += e2 * n.z;
    float w1 = w + .5 * h * wp + .125 * h * h * A0;
    vec3 n1 = n + .5 * h * m + .125 * h * h * B0;
    float A1 = w1 * (c1 + w1 * (c2 + w1 * c3));
    vec3 B1 = -(e1 + 2. * e2 * n1.z * n1.z) * n1; B1.z += e2 * n1.z;
    float w2 = w + h * wp + .5 * h * h * A1;
    vec3 n2 = n + h * m + .5 * h * h * B1;
    float A2 = w2 * (c1 + w2 * (c2 + w2 * c3));
    vec3 B2 = -(e1 + 2. * e2 * n2.z * n2.z) * n2; B2.z += e2 * n2.z;
    float wN = w + h * wp + h * h / 6. * (A0 + 2. * A1), pN = wp + h / 6. * (A0 + 4. * A1 + A2);
    vec3 nN = n + h * m + h * h / 6. * (B0 + 2. * B1), mN = m + h / 6. * (B0 + 4. * B1 + B2);

    float jj = c1 + w1 * (2. * c2 + 3. * c3 * w1);
    float jN = j0 + h * jp + .5 * h * h * jj * (j0 + .5 * h * jp);
    float jpN = jp + h * jj * .5 * (j0 + jN);

    float wm = .5 * (w + wN) + h * (wp - pN) * .125, pm = 1.5 * (wN - w) / h - .25 * (wp + pN);
    bool dead = wN >= wH * .9994 && pN > 0.;
    float q1, q2; PSIRATE(q1, wm, pm)
    if (dead) q2 = q1; else PSIRATE(q2, max(wN, 0.), pN)
    float dps = h / 6. * (q0 + 4. * q1 + q2);

    #define HERM(P0, D0, P1, D1, t) ((P0) * ((2. * t - 3.) * t * t + 1.) + (P1) * ((3. - 2. * t) * t * t) + h * ((D0) * (((t - 2.) * t + 1.) * t) + (D1) * ((t - 1.) * t * t)))

    // Точное пересечение плоскости диска: по нему кадр сносится вслед за газом
    if (n.z * nN.z < 0. && min(w, wN) > 0.) {
      float t = n.z / (n.z - nN.z); layer += 1.;
      t = clamp(t - HERM(n.z, m.z, nN.z, mN.z, t) / (h * mix(m.z, mN.z, t)), 0., 1.);
      float r = 1. / HERM(w, wp, wN, pN, t), f = atan(HERM(n.y, m.y, nN.y, mN.y, t), HERM(n.x, m.x, nN.x, mN.x, t)) + psi + dps * t;
      cur.xyw = vec3(cos(f) * r, sin(f) * r, layer);
    }

    // --- Диск: клин |cos θ| < 1.16 H ---
    float z0 = n.z, dz = nN.z - n.z, ta = 0., tb = 1., Hw = H * 1.16;
    if (abs(dz) > 1e-7) { float t1 = (-Hw - z0) / dz, t2 = (Hw - z0) / dz; ta = clamp(min(t1, t2), 0., 1.); tb = clamp(max(t1, t2), 0., 1.); }
    else if (abs(z0) > Hw) tb = 0.;
    float wOut = 1. / (uD.y * 1.12);
    if (tb > ta && T > .004 && max(w, wN) > wOut) {
      // Дальше внешнего края газа нет: сужаем отрезок
      if (w < wOut) ta = max(ta, (wOut - w) / (wN - w)); else if (wN < wOut) tb = min(tb, (wOut - w) / (wN - w));
      float len = tb - ta;
      if (len > 0.) {
        sW = w; sP = wp; sWN = wN; sPN = pN; sH = h; sPsi = psi; sDps = dps; sN = n; sM = m; sNN = nN; sMN = mN;
        float span = abs(dz) * len / H * 3.2 + abs(log(max(wN, wOut * .5) / max(w, wOut * .5))) * len * 26. + length(nN.xy - n.xy) * len * 9.;
        float base = len / clamp(ceil(span * uQ), 2., 22.), t, tp = ta;
        // Продолжаем с того места, где остановился прошлый шаг, или начинаем заново
        if (ta > 0. || !run) { fine = false; t = ta + base * rnd; } else t = carry;
        for (int j = 0; j < uMarch; j++) {
          if (t >= tb || T < .004) break;
          float ww, u, ph; along(t, ww, u, ph);
          if (ww <= wOut || ww >= wH * .995) { tp = t; t += base; fine = false; continue; }
          float r = 1. / ww, lr = -log(ww), om = Omega(r), flr = abs(mix(j0, jN, t)) / ww + 1e-5;
          // Между обновлениями карты газ точно доворачивается со своей угловой скоростью
          vec4 M = textureGrad(uMapT, vec2((ph - om * uMapDT) / TAU, (lr - uMap.x) * uMap.y), vec2(fphi / TAU, 0.), vec2(0., flr * uMap.y));
          float hz = u / (H * M.z), prof = 1. - hz * hz;
          float soft = max(flr * 5., fphi) > .105 ? 0. : -.35;     // вблизи край облаков взлохмачен и выходит за гладкую границу
          if (prof <= soft || M.x < 1e-3) { tp = t; t += base; fine = false; continue; }
          if (!fine) {
            // Луч вошёл в облако между tp и t: поверхность ищем делением пополам и дальше идём мелко
            float lo = tp, hi = t;
            for (int q = 0; q < 3; q++) {
              float md = .5 * (lo + hi); along(md, ww, u, ph); r = 1. / max(ww, wOut * .5); lr = log(r);
              hz = u / (H * textureLod(uMapT, vec2((ph - Omega(r) * uMapDT) / TAU, (lr - uMap.x) * uMap.y), 1.).z);
              if (1. - hz * hz > soft) hi = md; else lo = md;
            }
            fine = true; ds = base * .16; t = hi + ds * rnd; continue;
          }
          float dt = uOct > 0 ? detail(ph, lr, u / H, om, flr, fphi, rnd) : 0.;
          // Край облаков разъедается сильнее, чем плотная середина
          float ed = clamp(prof * 1.25 + dt * (1.15 - .55 * prof), 0., 1.6), rho = M.x * ed * ed * exp(dt * .9), tau = 0.;
          if (rho > 1e-4) {
            float eg = max(gasEnergy(r, E, L, mix(wp, pN, t) / k * r * r), .05), g = 1. / eg, ge = pow(g, uF.x), x0 = uD.x / r;
            // Профиль температуры тонкого диска, слегка смягчённый у внутреннего края
            float tpr = pow(x0, uF.y) * pow(max(1. - .62 * sqrt(min(x0, 1.)), .05) * 1.75, .25);
            if (x0 > 1.) tpr = pow(1.75 * .38, .25) * mix(1., .82, clamp((x0 - 1.) * 1.4, 0., 1.));
            tpr *= 1. + (M.y + .10 * dt) * uE.x - .10 * min(hz * hz, 1.);
            tau = uD.w / (H * r) * pow(min(x0, 1.), .55) * rho * eg * (r * r + a2 * u * u) * k * h * ds;
            float al = 1. - exp(-tau), rh = min(M.x * exp(dt * .8), 5.);
            // Излучение растёт с плотностью; ближе к центру рельеф менее заметен
            float lit = mix(1., M.w, uE.y * (1. - .55 * min(x0 * x0, 1.)) * (.55 + .45 * min(abs(hz), 1.)));
            float lum = pow(tpr, 3.4) * pow(ge, 4.) * uI.w * (uE.z + (1. - uE.z) * rh) * lit;
            vec3 em = bb(clamp(uI.z * tpr * ge, 520., 48000.)) * lum;
            if (T * (1. - al) < .025) al = 1.;               // глубже газ уже не виден
            col += T * al * em; cur.z += T * al * (lum + .02); T *= 1. - al;
          }
          // Следующий шаг: оптическая толщина не больше единицы и не намного длиннее этого
          float nd = min(clamp(.9 * ds / max(tau, 1e-5), ds * .5, ds * 1.7), base);
          t += (1. - rnd) * ds + rnd * nd; ds = nd;
        }
        run = tb >= 1.; carry = max(t - tb, 0.);
      }
    } else {
      if (cur.w > 0. && cur.z > best.z) { best = cur.xyz; bestL = cur.w; }
      cur.zw = vec2(0.); run = false; fine = false;
    }

#ifdef JET
    // --- Джеты: две узкие струи плазмы вдоль оси вращения ---
    if (T > .01 && max(w, wN) > .006 && n.z * nN.z > 0.) {
      // Отрезок луча внутри конуса струи
      float rn = 1. / max(w, wN), sm = min(1.4 * JETR(rn) / rn, .85);
      vec2 j0_ = n.xy, jd = nN.xy - n.xy; float qa = dot(jd, jd) + 1e-12, qb = dot(j0_, jd), qd = qb * qb - qa * (dot(j0_, j0_) - sm * sm);
      if (qd > 0.) {
        qd = sqrt(qd); float ja = clamp((-qb - qd) / qa, 0., 1.), je = (clamp((-qb + qd) / qa, 0., 1.) - ja) / 8.;
        for (int j = 0; j < 8 && je > 0.; j++) {
          float t = ja + (float(j) + rnd) * je, ww = HERM(w, wp, wN, pN, t);
          if (ww < .006 || ww > wH * .98) continue;
          float r = 1. / ww, u = HERM(n.z, m.z, nN.z, mN.z, t), z = r * abs(u), sg = sign(u);
          float Rj = JETR(z), q = r * sqrt(max(1. - u * u, 0.)) / Rj;
          if (q > 1.4 || z < 1.) continue;
          float ph = atan(HERM(n.y, m.y, nN.y, mN.y, t), HERM(n.x, m.x, nN.x, mN.x, t)) + psi + dps * t;
          float lz = log(z), be = clamp(.35 + .2 * lz, .3, uJet.y), ga = 1. / sqrt(1. - be * be);
          // Волокна закручены вокруг оси и уносятся наружу
          float zz = lz * 1.9 - uJet.x * .018, hx = ph * sg - 3.1 * lz + uJet.x * .05;
          vec2 cq = vec2(cos(hx), sin(hx)) * q;
          vec4 a1 = textureLod(uN3, vec3(cq * .16 + .5, zz * .16 + sg * .21), 0.), a2_ = textureLod(uN3, vec3(cq * .42 + .3, zz * .36 + sg * .37), 0.), a3 = textureLod(uN3, vec3(cq * 1.1, zz * .9), 0.);
          float n3 = a1.r - .5, n4 = a2_.g - .5, fil = a2_.a * .6 + a3.a * .4;
          float wall = exp(-pow((q - .74 - n3 * .30) / .20, 2.)), core = exp(-pow(q / (.20 + .10 * n4), 2.));
          float str = pow(.5 + .5 * cos(hx * 2. + n3 * 5.), 3.) + .6 * pow(.5 + .5 * cos(hx * 3. + 1.3 * lz + n4 * 6.), 5.);
          float knot = exp(-pow(fract(zz * .85 + n3 * .35) - .5, 2.) * 26.);
          float dn = wall * (.16 + .95 * str) * (.35 + 1.5 * fil * fil) + core * (.30 + 1.9 * knot) * exp(n4 * 1.6);
          dn *= smoothstep(1.4, .95, q) * smoothstep(1., 6.5, z) * exp(-z / 60.) / (Rj * sqrt(Rj));
          // Струя, бьющая к наблюдателю, ярче
          float vr = clamp(pmix(wp, pN, t) / k, -1., 1.), ge = pow(clamp(1. / (ga * (1. - be * vr)), .15, 4.), uF.x);
          vec3 jc = mix(vec3(.20, .36, 1.), vec3(.72, .86, 1.), clamp(core * 1.1 + str * wall * .35 + ge * .25 - .2, 0., 1.));
          col += T * dn * r * r * k * h * je * uJet.z * pow(ge, 2.6) * jc;
        }
      }
    }
#endif

    if (dead) { fate = -1.; T = 0.; break; }
    if (wN <= 0.) {
      float t = w / max(w - wN, 1e-9);
      for (int j = 0; j < 3; j++) {
        float f = HERM(w, wp, wN, pN, t);
        float d = mix(mix(wp, 1.5 * (wN - w) / h - .25 * (wp + pN), min(t * 2., 1.)), pN, max(t * 2. - 1., 0.)) * h;
        t = clamp(t - f / min(d, -1e-7), 0., 1.);
      }
      vec3 e = HERM(n, m, nN, mN, t);
      float P = psi + dps * t, c = cos(P), sn = sin(P);
      dir = normalize(vec3(e.x * c - e.y * sn, e.x * sn + e.y * c, e.z));
      fate = 1.;
      break;
    }
    if (T < .004 && fate == 0. && i > 2) { T = 0.; fate = -2.; break; }
    w = wN; wp = pN; n = nN; m = mN; psi += dps; q0 = q2; j0 = jN; jp = jpN;
  }
  if (fate == 0.) T = 0.;
  if (cur.w > 0. && cur.z > best.z) { best = cur.xyz; bestL = cur.w; }
  o0 = vec4(min(col, vec3(6e4)), T);
  o1 = uvec4(floatBitsToUint(dir), packHalf2x16(vec2(bestL, fate)));
  o2 = floatBitsToUint(best.xy);
}`.replace(/pmix\(/g, 'mix(');

  // Восстановление кадра: взвешенное накопление со сносом вслед за газом диска
  const TAA = head + `
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
uniform sampler2D uG0, uH0, uH1;
uniform usampler2D uG1, uG2, uP2, uP1;
uniform vec2 uRes, uOut, uJit, uJitP;
uniform vec4 uR;       // предел веса, сброс, камера движется, сдвиг времени
uniform vec4 uD;       // r внутр. края, спин, камера сместилась, —
vec2 diskAt(usampler2D g2, usampler2D g1, vec2 c, out float ok, out mat2 J){
  // Билинейная выборка координат диска и их производные по экрану
  ivec2 hi = ivec2(uRes) - 1, i = ivec2(floor(c - .5)); vec2 f = c - .5 - vec2(i);
  ivec2 A = clamp(i, ivec2(0), hi), B = clamp(i + 1, ivec2(0), hi);
  vec2 a = uintBitsToFloat(texelFetch(g2, A, 0).xy), b = uintBitsToFloat(texelFetch(g2, ivec2(B.x, A.y), 0).xy);
  vec2 d = uintBitsToFloat(texelFetch(g2, ivec2(A.x, B.y), 0).xy), e = uintBitsToFloat(texelFetch(g2, B, 0).xy);
  vec4 w = vec4(unpackHalf2x16(texelFetch(g1, A, 0).w).x, unpackHalf2x16(texelFetch(g1, ivec2(B.x, A.y), 0).w).x,
                unpackHalf2x16(texelFetch(g1, ivec2(A.x, B.y), 0).w).x, unpackHalf2x16(texelFetch(g1, B, 0).w).x);
  ok = w.x > .5 && w.x == w.y && w.x == w.z && w.x == w.w ? w.x : 0.;
  vec2 dx = mix(b - a, e - d, f.y), dy = mix(d - a, e - b, f.x);
  J = mat2(dx, dy);
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
vec4 cubic(sampler2D t, vec2 uv, vec2 sz){
  vec2 p = uv * sz, c = floor(p - .5) + .5, f = p - c;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.) / sz, t3 = (c + 2.) / sz, t12 = (c + w2 / w12) / sz;
  vec4 r = textureLod(t, vec2(t12.x, t0.y), 0.) * w12.x * w0.y + textureLod(t, vec2(t0.x, t12.y), 0.) * w0.x * w12.y
         + textureLod(t, t12, 0.) * w12.x * w12.y + textureLod(t, vec2(t3.x, t12.y), 0.) * w3.x * w12.y
         + textureLod(t, vec2(t12.x, t3.y), 0.) * w12.x * w3.y;
  float k = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(r / k, 0.);
}
void main(){
  vec2 P = gl_FragCoord.xy, sc = uOut / uRes, q = P / sc, c = q - uJit;
  ivec2 ic = ivec2(floor(c)), hi = ivec2(uRes) - 1;
  vec4 s = vec4(0.), mn = vec4(1e9), mx = vec4(-1e9), m1 = vec4(0.), m2 = vec4(0.), ml = vec4(0.); float W = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 i = ic + ivec2(x, y);
    vec2 dl = vec2(i) + .5 - c, d = dl * sc;
    vec4 v = texelFetch(uG0, clamp(i, ivec2(0), hi), 0);
    float w = exp(-dot(d, d) * 2.1) + 1e-7;
    w /= 1. + .12 * dot(v.rgb, vec3(.33));
    s += v * w; W += w; mn = min(mn, v); mx = max(mx, v); m1 += v; m2 += v * v;
    ml += vec4(v.rgb, 1.) * exp(-dot(dl, dl) * 1.4);
  }
  vec4 cur = s / W;
  float hist = 0.; vec4 old = cur;
  if (uR.y < .5) {
    vec2 mv = vec2(0.); float trust = 1.;
    if (uR.z > .5 || uR.w != 0. || uD.z > .5) {
      float ok, okp; mat2 J, Jp;
      vec2 X = diskAt(uG2, uG1, c, ok, J);
      if (ok > 0.) {
        float r = max(length(X), uD.x), an = -uR.w / (r * sqrt(r) + uD.y);
        vec2 want = mat2(cos(an), sin(an), -sin(an), cos(an)) * X;
        vec2 X0 = diskAt(uP2, uP1, q - uJitP, okp, Jp);
        if (okp == ok) {
          float det = Jp[0][0] * Jp[1][1] - Jp[1][0] * Jp[0][1];
          vec2 e = want - X0;
          if (abs(det) > 1e-12) mv = vec2(Jp[1][1] * e.x - Jp[1][0] * e.y, -Jp[0][1] * e.x + Jp[0][0] * e.y) / det;
          if (dot(mv, mv) > 400.) { mv = vec2(0.); trust = 0.; }
        } else trust = .5;
      } else if (uD.z > .5) trust = .3;                // камера движется, а слой газа не опознан
      // Снос не определён, а газ успел уйти далеко: история годится меньше
      trust = mix(1., trust, clamp(abs(uR.w) * 4. + uD.z, 0., 1.));
    }
    vec2 u = (P + mv * sc) / uOut;
    if (all(greaterThan(u, vec2(0.))) && all(lessThan(u, vec2(1.)))) {
      old = dot(mv, mv) > 1e-6 ? cubic(uH0, u, uOut) : texelFetch(uH0, ivec2(P), 0);
      hist = textureLod(uH1, u, 0.).r;
      m1 /= 9.; vec4 sd = sqrt(max(m2 / 9. - m1 * m1, 0.));
      if (uR.w != 0.) {
        // Газ на орбите сам меняет яркость (летит то к нам, то от нас), и накопленный кадр
        // отстаёт. Среднюю яркость истории подтягиваем к новому кадру, детали остаются
        vec2 e = .6 * sc / uOut, g = vec2(e.x, -e.y);
        vec3 mo = .25 * (textureLod(uH0, u + e, 0.) + textureLod(uH0, u - e, 0.) + textureLod(uH0, u + g, 0.) + textureLod(uH0, u - g, 0.)).rgb;
        float cv = (sd.r + sd.g + sd.b) / (m1.r + m1.g + m1.b + .03);
        old.rgb *= mix(vec3(1.), clamp((ml.rgb / ml.a + .01) / (mo + .01), .4, 2.5), .4 / (1. + 5. * cv * cv));
      }
      if (uR.z > .5 || trust < .99) {
        sd *= 1.4;
        vec4 lo = max(mn, m1 - sd), hi4 = min(mx, m1 + sd);
        vec4 cl = clamp(old, lo, hi4);
        hist *= 1. - .75 * clamp(length(cl - old) / (length(old) + .05), 0., 1.);
        old = cl;
      }
      hist = min(hist, uR.x) * mix(.35, 1., trust);
    }
  }
  float N = hist + W;
  o0 = (old * hist + cur * W) / N;
  o1 = vec4(N, 0., 0., 1.);
}`;

  return { VERT, NOISE2, NOISE3, BAKE, RELIEF, GEO, TAA, head, hash, gnoise };
})();
if (typeof module !== 'undefined') module.exports = Shaders;

/* Шейдеры неба, свечения и вывода. Дополняют объект Shaders из shaders.js. */
(() => {
  const { head, hash, gnoise } = Shaders;

  /*
    Диффузное небо в галактических координатах: полоса Млечного Пути с балджем,
    пылевыми рукавами и крупными туманностями на их настоящих местах.
    Служит запасным вариантом, если карта неба не загрузилась.
  */
  Shaders.SKYGEN = head + hash + gnoise + `
uniform int uFace; uniform float uSize;
out vec4 o;
vec3 faceDir(int f, vec2 u){
  if (f == 0) return vec3(1., -u.y, -u.x);
  if (f == 1) return vec3(-1., -u.y, u.x);
  if (f == 2) return vec3(u.x, 1., u.y);
  if (f == 3) return vec3(u.x, -1., -u.y);
  if (f == 4) return vec3(u.x, -u.y, 1.);
  return vec3(-u.x, -u.y, -1.);
}
float fb(vec3 p, int oct, int seed, float gain){
  float s = 0., a = 1., n = 0.;
  for (int i = 0; i < oct; i++) { s += a * gn(p + 40., ivec3(4096), seed + i); n += a * a; a *= gain; p = p * 2.03 + 3.1; }
  return s / sqrt(n);
}
vec3 gal(float l, float b){ l = radians(l); b = radians(b); return vec3(cos(b) * cos(l), cos(b) * sin(l), sin(b)); }
float blob(vec3 d, float l, float b, float r){ float a = acos(clamp(dot(d, gal(l, b)), -1., 1.)) / radians(r); return exp(-a * a); }
void main(){
  vec3 d = normalize(faceDir(uFace, gl_FragCoord.xy / uSize * 2. - 1.));
  float b = asin(d.z), l = atan(d.y, d.x);
  float n0 = fb(d * 2.2, 4, 3, .55), n1 = fb(d * 7., 6, 11, .6), n2 = fb(d * 26., 6, 23, .68);
  float ct = exp(-l * l / .55);
  float wd = mix(.085, .15, ct) * (1. + .35 * n0);
  float y = b + .018 * n0 + .012 * n1;
  float band = exp(-pow(abs(y) / wd, 1.25));
  float lon = .30 + .80 * ct + .22 * exp(-pow((l - 1.36) / .28, 2.)) + .24 * exp(-pow((l + 1.27) / .25, 2.)) + .10 * exp(-pow((l + .62) / .2, 2.));
  float bulge = exp(-pow(length(vec2(l * .82, b * 1.45)) / .21, 1.3)) * 1.35;
  float cloud = exp(n1 * .55 + n2 * .42 - .15);
  // Пыль: тонкий слой с волокнами и Большим Провалом над плоскостью Галактики
  float rn = 1. - abs(fb(d * 5.5 + n1 * .35, 7, 37, .62));
  float rm = 1. - abs(fb(d * 15. + n1 * .6, 6, 53, .66));
  float rift = exp(-pow((b - .035 - .025 * sin(l * 2.6)) / .05, 2.)) * smoothstep(-.35, .1, l) * smoothstep(1.7, 1.1, l);
  float lane = exp(-pow((b + .008 + .03 * n0) / .055, 2.)) * .85 + rift * .9;
  float ds = lane * smoothstep(.42, 1.02, rn * .72 + rm * .36 + n2 * .06) * 3.6 + exp(-pow(b / .22, 2.)) * smoothstep(.7, 1.05, rm) * .8;
  vec3 ext = exp(-ds * vec3(.80, 1.05, 1.42));
  vec3 arm = mix(vec3(.86, .92, 1.10), vec3(1.10, .97, .80), clamp(ct * 1.1 + .1 * n0, 0., 1.));
  vec3 c = band * lon * cloud * arm * ext + bulge * mix(1., cloud, .5) * vec3(1.18, .95, .70) * ext;
  // Туманности и спутники Галактики
  float e = exp(n2 * 1.1 + n1 * .5);
  vec3 hii = vec3(1., .34, .42);
  c += hii * e * (blob(d, 287.6, -.7, 1.7) * .95 + blob(d, 209., -19.3, 1.1) * .8 + blob(d, 6., -1.4, 1.) * .8 + blob(d, 17., .8, .8) * .5
     + blob(d, 85.3, -.6, 1.7) * .55 + blob(d, 206.3, -2.1, 1.) * .4 + blob(d, 160.6, -12., 1.4) * .25 + blob(d, 353.2, .8, 1.) * .5);
  c += vec3(.86, .9, 1.) * e * (blob(d, 280.5, -32.9, 2.9) * .55 + blob(d, 302.8, -44.3, 1.5) * .32);
  vec3 q = d - gal(121.2, -21.6); float m31 = length(vec3(q.x * 1.1 + q.y * .5, q.y, q.z * 1.6));
  c += vec3(1., .93, .84) * exp(-m31 / .014) * .5;
  c += vec3(.010, .011, .014) * (1. + .5 * n0) + exp(-pow(abs(b) / .5, 1.5)) * vec3(.020, .021, .024);
  o = vec4(sqrt(max(c, 0.) * .125), 1.);
}`;

  // Готовая грань настоящего неба (в файле корень из яркости) -> грань кубической карты
  Shaders.SKYMAP = head + `
uniform float uSize; uniform sampler2D uImg; uniform vec4 uGain;   // множители цвета, контраст
out vec4 o;
void main(){
  vec3 t = textureLod(uImg, gl_FragCoord.xy / uSize, 0.).rgb;
  o = vec4(sqrt(pow(t, vec3(2. * uGain.w)) * uGain.rgb * .125), 1.);
}`;

  /*
    Вид неба. Для каждого пикселя известно, откуда на небе пришёл свет, и матрица
    производных этого отображения. Звезда — точка: её свет собирается в пятно
    размером с пиксель, а яркость растёт с линзовым усилением 1/|det J|.
  */
  Shaders.SKY = head + hash + `
layout(location = 0) out vec4 o;
uniform usampler2D uG1, uCells;
uniform sampler2D uStars, uBB;
uniform samplerCube uMW;
uniform vec2 uRes, uOut, uJit, uTan;
uniform mat3 uCam, uW2G;            // камера; мир -> галактические координаты
uniform vec4 uOb1;
uniform vec4 uS;                    // яркость звёзд, яркость Млечного Пути, сетка, ячеек на грань
uniform vec4 uZ;                    // эталонный размер пикселя, размер пикселя, доля Доплера, —
vec3 bb(float T){ return textureLod(uBB, vec2(log2(T / 500.) / 6.643856, .5), 0.).rgb; }
vec4 at(ivec2 i){
  uvec4 v = texelFetch(uG1, clamp(i, ivec2(0), ivec2(uRes) - 1), 0);
  return vec4(uintBitsToFloat(v.xyz), unpackHalf2x16(v.w).y);
}
void face(vec3 d, out int f, out vec2 u){
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z) { f = d.x > 0. ? 0 : 1; u = vec2(d.x > 0. ? -d.z : d.z, -d.y) / a.x; }
  else if (a.y >= a.z) { f = d.y > 0. ? 2 : 3; u = vec2(d.x, d.y > 0. ? d.z : -d.z) / a.y; }
  else { f = d.z > 0. ? 4 : 5; u = vec2(d.z > 0. ? d.x : -d.x, -d.y) / a.z; }
}
void main(){
  vec2 P = gl_FragCoord.xy, sc = uOut / uRes, c = P / sc - uJit - .5;
  ivec2 i = ivec2(floor(c)); vec2 f = c - vec2(i);
  vec4 A = at(i), B = at(i + ivec2(1, 0)), C = at(i + ivec2(0, 1)), D = at(i + ivec2(1, 1));
  vec4 k = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y) * step(.5, vec4(A.w, B.w, C.w, D.w));
  float ks = k.x + k.y + k.z + k.w;
  if (ks < 1e-4) { o = vec4(0.); return; }
  vec3 d = (A.xyz * k.x + B.xyz * k.y + C.xyz * k.z + D.xyz * k.w) / ks;
  d = normalize(d);
  // Производные: берём меньшую из двух односторонних разностей, чтобы не резать по краю тени
  vec3 x1 = B.xyz - A.xyz, x2 = D.xyz - C.xyz, y1 = C.xyz - A.xyz, y2 = D.xyz - B.xyz;
  bool vx1 = A.w * B.w > .5 && A.w > 0., vx2 = C.w * D.w > .5 && C.w > 0., vy1 = A.w * C.w > .5 && A.w > 0., vy2 = B.w * D.w > .5 && B.w > 0.;
  vec3 dx = vx1 && vx2 ? mix(x1, x2, f.y) : vx1 ? x1 : vx2 ? x2 : vec3(0.);
  vec3 dy = vy1 && vy2 ? mix(y1, y2, f.x) : vy1 ? y1 : vy2 ? y2 : vec3(0.);
  dx /= sc.x; dy /= sc.y;
  float edge = (vx1 || vx2) && (vy1 || vy2) ? 1. : 0.;

  vec3 V = normalize(uCam * vec3((P / uOut * 2. - 1.) * uTan, 1.));
  float E = uOb1.x * (1. + uOb1.y * V.x) - uOb1.z * V.z * uOb1.w;
  float g = pow(clamp(1. / max(E, .02), .02, 40.), uZ.z);     // сдвиг частоты фона

  vec3 G = uW2G * d, gx = uW2G * dx, gy = uW2G * dy;
  float fx = length(gx), fy = length(gy), foot = max(fx, fy);
  vec3 e1 = normalize(abs(G.z) < .9 ? cross(G, vec3(0., 0., 1.)) : cross(G, vec3(1., 0., 0.))), e2 = cross(G, e1);
  float tx = 1.5707963 / float(textureSize(uMW, 0).x);        // угловой размер точки карты
  vec3 mw;
  if (foot > tx) { mw = textureGrad(uMW, G, gx, gy).rgb; mw *= mw * 8.; }
  else {                                                       // сильное увеличение: сглаживаем, чтобы не проступала сетка карты
    float k = tx * .6 * smoothstep(1., .5, foot / tx); vec3 a = (e1 + e2) * k, b = (e1 - e2) * k, q;
    q = textureLod(uMW, G + a, 0.).rgb; mw = q * q; q = textureLod(uMW, G - a, 0.).rgb; mw += q * q;
    q = textureLod(uMW, G + b, 0.).rgb; mw += q * q; q = textureLod(uMW, G - b, 0.).rgb; mw += q * q;
    mw *= 2.;                                                  // 8·q², среднее по четырём
  }
  vec3 col = mw * uS.y * pow(g, 3.) * mix(vec3(1.), bb(clamp(6500. * g, 900., 40000.)), .8);

  // --- Звёзды ---
  mat2 J = mat2(dot(gx, e1), dot(gx, e2), dot(gy, e1), dot(gy, e2));
  float det = J[0][0] * J[1][1] - J[1][0] * J[0][1], ad = abs(det);
  float cell = 1.5707963 / uS.w, lim = .28 * cell;
  float vis = edge * (1. - smoothstep(lim * .30, lim * .42, foot));
  float mu = min(uZ.y * uZ.y / max(ad, 1e-20), 60.) * pow(uZ.x / uZ.y, uZ.x > uZ.y ? 1.65 : 1.);   // телескоп собирает больше света от точек
  if (vis > 0. && ad > 1e-16) {
    mat2 Ji = mat2(J[1][1], -J[0][1], -J[1][0], J[0][0]) / det;
    int fc; vec2 u; face(G, fc, u);
    vec2 gc = (u * .5 + .5) * uS.w; ivec2 ci = clamp(ivec2(gc), ivec2(0), ivec2(int(uS.w) - 1));
    uint cd = texelFetch(uCells, ivec2(ci.x + fc * int(uS.w), ci.y), 0).r;
    int st = int(cd >> 8u), n = min(int(cd & 255u), 96);
    vec3 sum = vec3(0.);
    for (int j = 0; j < n; j++) {
      int q = st + j;
      vec4 s = texelFetch(uStars, ivec2(q & 1023, q >> 10), 0);
      vec3 v = s.xyz - G;
      vec2 px = Ji * vec2(dot(v, e1), dot(v, e2));
      float r2 = dot(px, px);
      if (r2 > 7.) continue;
      float mag = floor(s.w) * .01 - 10., T = 1500. * exp2(fract(s.w) * 4.6);
      float fl = pow(10., -.4 * mag);
      sum += bb(clamp(T * g, 700., 45000.)) * fl * exp(-r2 * 1.55);
    }
    // Слабые звёзды за пределами каталога: проявляются по мере увеличения
    float dens = clamp(dot(mw, vec3(.5)) * 2.2 + .10, 0., 2.2);
    for (int lv = 0; lv < 3; lv++) {
      float zb = log2(max(1.2 / (uZ.y * 900.), 1.)) ;
      float L = floor(zb) + float(lv);
      float nn = uS.w * 1.5 * exp2(L); vec2 gp = (u * .5 + .5) * nn; ivec2 b = ivec2(floor(gp - .5));
      float m0 = 8.8 + L * 1.05;
      for (int yy = 0; yy < 2; yy++) for (int xx = 0; xx < 2; xx++) {
        ivec2 ce = b + ivec2(xx, yy);
        vec3 r = h33(ivec3(ce, fc * 64 + int(L) + 7)), r3 = h33(ivec3(ce, fc * 64 + int(L) + 4007));
        if (r3.x > dens * .62) continue;
        vec2 sp = (vec2(ce) + r.xy) / nn * 2. - 1.;
        vec3 sd;
        if (fc == 0) sd = vec3(1., -sp.y, -sp.x); else if (fc == 1) sd = vec3(-1., -sp.y, sp.x);
        else if (fc == 2) sd = vec3(sp.x, 1., sp.y); else if (fc == 3) sd = vec3(sp.x, -1., -sp.y);
        else if (fc == 4) sd = vec3(sp.x, -sp.y, 1.); else sd = vec3(-sp.x, -sp.y, -1.);
        vec3 v = normalize(sd) - G;
        vec2 px = Ji * vec2(dot(v, e1), dot(v, e2)); float r2 = dot(px, px);
        if (r2 > 12.) continue;
        float mag = m0 + r.z * 1.15;
        sum += bb(clamp((2800. + 7500. * r3.y * r3.y) * g, 700., 45000.)) * pow(10., -.4 * mag) * exp(-r2 * 1.7);
      }
    }
    col += sum * uS.x * vis * mu * pow(g, 3.);
  }

  // --- Координатная сетка на небесной сфере: показывает искривление лучей ---
  if (uS.z > 0.) {
    float la = asin(clamp(d.z, -1., 1.)), lo = atan(d.y, d.x), cl = max(sqrt(1. - d.z * d.z), .02);
    float st = PI / 12.;
    vec2 gq = vec2(lo, la) / st, t = abs(fract(gq + .5) - .5) * st;
    float wl = foot * 1.25;
    float ln = max(1. - smoothstep(0., wl, t.x * cl) , 1. - smoothstep(0., wl, t.y)) * edge;
    if (abs(la) > 1.315) ln = (1. - smoothstep(0., wl, t.y)) * edge;
    float th = clamp(.012 / max(foot, 1e-5) , .12, 1.);
    vec3 gcl = abs(la) < st * .5 && t.y < wl * 1.4 ? vec3(1., .50, .30) : vec3(.36, .66, 1.);
    col = mix(col * (1. - .5 * uS.z), gcl * .75, ln * uS.z * th);
  }
  o = vec4(min(col, vec3(4e4)), 1.);
}`;

  const comp = `
uniform sampler2D uH0, uSky;
vec3 hdr(vec2 uv){ vec4 h = textureLod(uH0, uv, 0.); return h.rgb + textureLod(uSky, uv, 0.).rgb * h.a; }
`;
  // Пирамида свечения: 13 выборок вниз, шатёр 3x3 вверх
  Shaders.DOWN = head + comp + `
uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst;
out vec4 o;
vec3 S(vec2 uv){ vec3 c = uFirst > .5 ? hdr(uv) : textureLod(uT, uv, 0.).rgb; return min(c, vec3(3e3)); }
void main(){
  vec2 uv = gl_FragCoord.xy * uPx * 2., d = uPx;
  vec3 a = S(uv + d * vec2(-1.,-1.)), b = S(uv + d * vec2(1.,-1.)), c = S(uv + d * vec2(-1.,1.)), e = S(uv + d * vec2(1.,1.));
  vec3 m = S(uv), l = S(uv + d * vec2(-2.,0.)), r = S(uv + d * vec2(2.,0.)), t = S(uv + d * vec2(0.,2.)), n = S(uv + d * vec2(0.,-2.));
  vec3 q1 = S(uv + d * vec2(-2.,-2.)), q2 = S(uv + d * vec2(2.,-2.)), q3 = S(uv + d * vec2(-2.,2.)), q4 = S(uv + d * vec2(2.,2.));
  vec3 g0 = (a + b + c + e) * .25, g1 = (q1 + l + n + m) * .25, g2 = (q2 + r + n + m) * .25, g3 = (q3 + l + t + m) * .25, g4 = (q4 + r + t + m) * .25;
  if (uFirst > .5) {
    #define KW(q_) (1. / (1. + .08 * max(q_.x, max(q_.y, q_.z))))
    float w0 = KW(g0) * .5, w1 = KW(g1) * .125, w2 = KW(g2) * .125, w3 = KW(g3) * .125, w4 = KW(g4) * .125;
    o = vec4((g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.);
  } else o = vec4(g0 * .5 + (g1 + g2 + g3 + g4) * .125, 1.);
}`;
  Shaders.UP = head + `
uniform sampler2D uT, uB; uniform vec2 uPx, uTPx; uniform float uMixK;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy * uPx, d = uTPx; vec3 s = vec3(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
    s += textureLod(uT, uv + d * vec2(x, y), 0.).rgb * w;
  }
  o = vec4(mix(textureLod(uB, uv, 0.).rgb, s / 16., uMixK), 1.);
}`;
  // Автоэкспозиция: средняя яркость светлых участков, с плавной адаптацией
  Shaders.EXPO = head + `
uniform sampler2D uT, uPrev; uniform vec4 uK; // шаг адаптации, сброс
out vec4 o;
void main(){
  float a = 0., b = 0.;
  for (int y = 0; y < 14; y++) for (int x = 0; x < 24; x++) {
    vec2 u = (vec2(x, y) + .5) / vec2(24., 14.);
    float l = dot(textureLod(uT, u, 0.).rgb, vec3(.2126, .7152, .0722));
    float w = 1. - .55 * length((u - .5) * vec2(1.2, 1.3));
    l = min(l, 60.); a += l * l * w; b += l * w;
  }
  float cur = (a + 2e-3) / (b + 2e-2), old = texelFetch(uPrev, ivec2(0), 0).r;
  o = vec4(uK.y > .5 ? cur : exp(mix(log(max(old, 1e-4)), log(cur), uK.x)), 0., 0., 1.);
}`;

  Shaders.FINAL = head + comp + `
uniform sampler2D uBl, uEx; uniform vec2 uOut; uniform vec4 uK; // экспозиция, свечение, автоэкспозиция, зерно
uniform vec4 uM;                                              // время, блик, резкость, виньетка
uniform sampler2D uBl2; uniform vec4 uEh;                      // размытый кадр; размер, доля вида радиотелескопа
out vec4 o;
// Плёночная кривая (аппроксимация ACES, С. Хилл) — цвет светлых участков уходит в белый
vec3 film(vec3 c){
  c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c;
  c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
}
// Гладкая выборка (кубический B-сплайн): размытие, как у радиотелескопа размером с Землю
vec3 soft(vec2 uv, vec2 sz){
  vec2 p = uv * sz - .5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - .5 + w1 / g0) / sz + .0, b = (i + 1.5 + w3 / g1) / sz;
  return (textureLod(uBl2, a, 0.).rgb * g0.x + textureLod(uBl2, vec2(b.x, a.y), 0.).rgb * g1.x) * g0.y + (textureLod(uBl2, vec2(a.x, b.y), 0.).rgb * g0.x + textureLod(uBl2, b, 0.).rgb * g1.x) * g1.y;
}
// Плавно меняемая ширина луча телескопа: девять выборок вокруг точки
vec3 beam(vec2 uv){
  vec3 s = vec3(0.); vec2 d = uEh.w / uOut;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += soft(uv + vec2(x, y) * d, uEh.xy) * (x == 0 ? .5 : .25) * (y == 0 ? .5 : .25);
  return s;
}
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 uv = gl_FragCoord.xy / uOut, px = 1. / uOut;
  vec3 c = hdr(uv);
  if (uM.z > 0.) {
    vec3 n = hdr(uv + vec2(px.x, 0.)) + hdr(uv - vec2(px.x, 0.)) + hdr(uv + vec2(0., px.y)) + hdr(uv - vec2(0., px.y));
    vec3 lc = c / (1. + c), ln = n * .25 / (1. + n * .25);
    vec3 s = clamp(lc + (lc - ln) * uM.z, 0., .9995);
    c = s / (1. - s);
  }
  vec3 bl = textureLod(uBl, uv, 0.).rgb;
  c = mix(c, bl, uK.y);
  // Автоэкспозиция: тёмные сцены чуть светлее, а ослепительные (у горизонта) не выгорают
  float lum = max(texelFetch(uEx, ivec2(0), 0).r, 1e-3);
  float ex = uK.x * mix(1., 1.12 * (1. - exp(-1.35 * pow(lum, .8))) / lum, uK.z);
  c *= ex;
  vec2 q = uv - .5; c *= 1. - uM.w * dot(q, q) * 1.15;
  c = film(c * 1.05);
  if (uEh.z > 0.) {
    // Яркость нормируется по самому источнику, как в опубликованных снимках
    float v = dot(beam(uv), vec3(.2126, .7152, .0722)) * uK.x / max(texelFetch(uEx, ivec2(0), 0).r, 1e-4); v = pow(v * .60, 1.35); v /= pow(1. + v * v * v * v, .25);
    vec3 r = clamp(vec3(v * 2., v * 2. - .5, v * 2. - 1.), 0., 1.); c = mix(c, r * r * (1.8 - .8 * r), uEh.z);
  }
  c = mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-6)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  float gr = h12(gl_FragCoord.xy + fract(uM.x) * 311.) + h12(gl_FragCoord.yx + fract(uM.x) * 173. + 7.) - 1.;
  c += gr * (1.1 / 255. + uK.w * (.25 + .75 * sqrt(clamp(dot(c, vec3(.33)), 0., 1.)) * (1. - dot(c, vec3(.33)))));
  o = vec4(c, 1.);
}`;
})();

/* Игры «собери ряд»: крестики-нолики, они же без ничьих, пять в ряд и четыре в ряд. */
import { BLANK, BLUE, GREEN, RED, cell, chunk } from './kit.js';

/* Ряд из k одинаковых фишек через клетку at */
function streak(b, w, h, k, at) {
  const x0 = at % w, y0 = Math.floor(at / w);
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const line = [at];
    for (const d of [1, -1])
      for (let x = x0 + dx * d, y = y0 + dy * d; x >= 0 && x < w && y >= 0 && y < h && b[y * w + x] === b[at]; x += dx * d, y += dy * d)
        line.push(y * w + x);
    if (line.length >= k) return line;
  }
  return null;
}

/* falls — фишка падает на дно колонки; keep — на поле живут только последние keep фишек каждого */
const lines = ({ w, h, k, badges, faint, falls, keep, ...about }) => ({
  ...about, players: [2, 2], badges,
  start: () => ({ b: Array(w * h).fill(0), t: 0, last: -1, win: null, q: [[], []] }),
  turn: s => [s.t],
  press(s, i, a) {
    let at = cell(a, w * h);
    if (at < 0) return { no: 'Нажмите на клетку поля' };
    if (falls) {
      at = at % w + w * (h - 1);
      while (at >= 0 && s.b[at]) at -= w;
      if (at < 0) return { no: 'Колонка заполнена, выберите другую' };
    } else if (s.b[at]) return { no: 'Клетка занята' };
    if (keep) {
      if (s.q[i].length === keep) s.b[s.q[i].shift()] = 0;
      s.q[i].push(at);
    }
    s.b[at] = i + 1; s.last = at; s.t = 1 - i;
    s.win = streak(s.b, w, h, k, at);
  },
  view(s) {
    const fading = keep && !s.win && s.q[s.t].length === keep ? s.q[s.t][0] : -1;
    return {
      ask: fading < 0 ? '' : 'бледный знак сейчас исчезнет',
      rows: chunk(s.b.map((v, at) => [
        !v ? BLANK : at === fading ? faint[v - 1] : badges[v - 1], `${at}`,
        s.win ? s.win.includes(at) && GREEN : at === fading ? RED : at === s.last && BLUE
      ]), w)
    };
  },
  over: s => s.win ? { win: [s.b[s.win[0]] - 1] } : s.b.every(Boolean) ? { win: [] } : null
});

const XO = ['❌', '⭕'];

export const ttt = lines({
  w: 3, h: 3, k: 3, badges: XO, emoji: '❌', title: 'Крестики-нолики',
  hint: 'Соберите три своих знака в ряд: по прямой или по диагонали.',
  rules: 'Ставьте знаки по очереди. Кто первым соберёт <b>три в ряд</b> по горизонтали, вертикали или диагонали, тот победил.'
});
export const ttt2 = lines({
  w: 3, h: 3, k: 3, keep: 3, badges: XO, faint: ['✕', '○'], emoji: '♾', title: 'Без ничьих',
  hint: 'Три в ряд, но на поле живут только три ваших последних знака. Бледный исчезнет после вашего хода.',
  rules: 'Крестики-нолики, в которых не бывает ничьей. У каждого на поле только <b>три последних знака</b>: когда ставите четвёртый, самый старый исчезает. Он заранее бледнеет. Побеждают три в ряд.'
});
export const five = lines({
  w: 8, h: 10, k: 5, badges: XO, emoji: '🎯', title: 'Пять в ряд',
  hint: 'Большое поле 8×10. Соберите пять своих знаков подряд: по прямой или по диагонали.',
  rules: 'Крестики-нолики на большом поле 8×10. Побеждает тот, кто первым соберёт <b>пять своих знаков подряд</b> по горизонтали, вертикали или диагонали.'
});
export const four = lines({
  w: 7, h: 6, k: 4, falls: true, badges: ['🔴', '🟡'], emoji: '🟡', title: 'Четыре в ряд',
  hint: 'Нажмите на колонку, и фишка упадёт вниз. Соберите четыре подряд: по прямой или по диагонали.',
  rules: 'Нажмите на любую клетку колонки, и фишка упадёт на самое нижнее свободное место. Побеждает тот, кто первым соберёт <b>четыре своих фишки подряд</b> по горизонтали, вертикали или диагонали.'
});

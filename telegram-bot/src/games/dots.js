/* Точки и квадраты: замкнул квадратик — забрал его и ходишь ещё. */
import { BLANK, BLUE, CHIPS, GREEN, byScore, cell, chunk, drop, next, range } from './kit.js';

/* Сетка 7×11: чётная строка и чётный столбец — точка, обе нечётные — квадратик, остальное — линии */
const W = 7, H = 11;
const row = at => Math.floor(at / W), col = at => at % W;
const isBox = at => row(at) % 2 && col(at) % 2, isDot = at => !(row(at) % 2) && !(col(at) % 2);
/* Квадратики по обе стороны линии */
const boxes = at => (row(at) % 2
  ? [col(at) > 0 ? at - 1 : -1, col(at) < W - 1 ? at + 1 : -1]
  : [row(at) > 0 ? at - W : -1, row(at) < H - 1 ? at + W : -1]).filter(x => x >= 0);

export const dots = {
  emoji: '🟦', title: 'Квадратики', players: [2, 4], badges: CHIPS,
  hint: 'Нажимайте между точками, чтобы провести линию. Замкнули квадратик — он ваш, ходите ещё.',
  rules: 'По очереди проводите линии: нажимайте <b>между двумя точками</b>. Кто поставил четвёртую сторону, забирает квадратик и ходит ещё раз. Когда все 15 квадратиков заняты, побеждает тот, у кого их больше. Можно играть вдвоём, втроём и вчетвером.',
  start: n => ({ g: Array(W * H).fill(0), on: Array(n).fill(true), score: Array(n).fill(0), t: 0, last: -1 }),
  turn: s => [s.t],
  score: s => s.score,
  press(s, i, a) {
    const at = cell(a, W * H);
    if (at < 0 || isBox(at) || isDot(at)) return { no: 'Нажмите между двумя точками' };
    if (s.g[at]) return { no: 'Эта линия уже есть' };
    s.g[at] = 1; s.last = at;
    const mine = boxes(at).filter(x => [x - 1, x + 1, x - W, x + W].every(e => s.g[e]));
    for (const x of mine) { s.g[x] = i + 1; s.score[i]++; }
    if (!mine.length) next(s);
  },
  view: s => ({
    rows: chunk(range(W * H).map(at => [
      isDot(at) ? '•' : isBox(at) ? s.g[at] ? CHIPS[s.g[at] - 1] : BLANK : s.g[at] ? row(at) % 2 ? '┃' : '━' : BLANK, `${at}`,
      !isDot(at) && !isBox(at) && s.g[at] && (at === s.last ? GREEN : BLUE)
    ]), W)
  }),
  over: s => range(W * H).some(at => isBox(at) && !s.g[at]) ? null : byScore(s),
  drop
};

/* Охота на мины: сапёр наоборот, мины здесь — добыча */
import { BLANK, BLUE, CHIPS, cell, chunk, drop, inside, next, byScore, range, shuffle } from './kit.js';

const MINES = 15;
const near = at => range(9).filter(k => k !== 4).map(k => [(at >> 3) + Math.floor(k / 3) - 1, (at & 7) + k % 3 - 1])
  .filter(([r, c]) => inside(r, c)).map(([r, c]) => r * 8 + c);
const count = (s, at) => near(at).filter(x => s.mines.includes(x)).length;

export const mines = {
  emoji: '💣', title: 'Охота на мины', players: [2, 4], badges: CHIPS,
  hint: 'Ищите мины! Нашли — очко и ещё ход. Цифра показывает, сколько мин вокруг клетки.',
  rules: 'Сапёр наоборот: мины нужно <b>находить</b>. На поле их 15. Попали на мину — получаете очко и ходите ещё раз. Открылась цифра — столько мин в соседних клетках, ход переходит дальше. Побеждает тот, кто нашёл больше мин. Можно играть вдвоём, втроём и вчетвером.',
  start: (n, rnd) => ({ mines: shuffle(range(64), rnd).slice(0, MINES), open: Array(64).fill(0), on: Array(n).fill(true), score: Array(n).fill(0), t: 0, last: -1 }),
  turn: s => [s.t],
  score: s => s.score,
  press(s, i, a) {
    const at = cell(a, 64);
    if (at < 0) return { no: 'Нажмите на клетку поля' };
    if (s.open[at]) return { no: 'Эта клетка уже открыта' };
    s.last = at;
    if (s.mines.includes(at)) { s.open[at] = i + 1; s.score[i]++; return { say: '💣 Есть! Ходите ещё' }; }
    const todo = [at];                         // пустые клетки открываются сразу целым пятном
    while (todo.length) {
      const x = todo.pop();
      if (s.open[x]) continue;
      s.open[x] = -1;
      if (!count(s, x)) todo.push(...near(x));
    }
    next(s);
  },
  view: (s, name, done) => ({
    text: `Осталось мин: ${MINES - s.score.reduce((a, b) => a + b, 0)}`,
    rows: chunk(s.open.map((v, at) => [
      v > 0 ? CHIPS[v - 1] : v < 0 ? `${count(s, at) || BLANK}` : done && s.mines.includes(at) ? '💣' : '▫️', `${at}`, at === s.last && BLUE
    ]), 8)
  }),
  /* Дальше можно не играть, если лидера уже не догнать */
  over(s) {
    const rest = MINES - s.score.reduce((a, b) => a + b, 0), [a, b] = s.score.filter((x, i) => s.on[i]).sort((x, y) => y - x);
    return !rest || a - b > rest ? byScore(s) : null;
  },
  drop
};

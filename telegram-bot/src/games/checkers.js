/* Русские шашки: бить обязательно, простая бьёт и назад, дамка ходит через всё поле,
   побитые шашки снимаются после всей серии. */
import { BLANK, BLUE, GREEN, RED, cell, chunk, inside, range, square } from './kit.js';

const MAN = 1, KING = 2;                      // белые 1 и 2, красные 3 и 4, пусто 0
const LOOK = [BLANK, '⚪', '🤍', '🔴', '❤️'];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const side = p => p ? p > 2 ? 1 : 0 : -1;
const isKing = p => p === KING || p === KING + 2;
/* Дошла до последнего ряда — дамка */
const crown = (p, at) => p === MAN && at < 8 || p === MAN + 2 && at > 55 ? p + 1 : p;

/* Все взятия фигурой p с поля from; сама фигура с доски снята. gone — уже побитые в этой серии:
   они ещё стоят на доске, но второй раз через них прыгать нельзя. */
export function hits(b, from, p, gone = []) {
  const res = [];
  for (const [dr, dc] of DIAG) {
    let r = (from >> 3) + dr, c = (from & 7) + dc;
    if (isKing(p)) while (inside(r, c) && !b[r * 8 + c]) { r += dr; c += dc; }
    if (!inside(r, c)) continue;
    const over = r * 8 + c;
    if (side(b[over]) !== 1 - side(p) || gone.includes(over)) continue;
    const land = [];
    for (r += dr, c += dc; inside(r, c) && !b[r * 8 + c]; r += dr, c += dc) { land.push(r * 8 + c); if (!isKing(p)) break; }
    // дамка обязана остановиться там, откуда можно бить дальше
    const on = land.filter(to => hits(b, to, crown(p, to), [...gone, over]).length);
    for (const to of on.length ? on : land) res.push({ to, over });
  }
  return res;
}

function slides(b, from, p) {
  const res = [];
  for (const [dr, dc] of DIAG) {
    if (!isKing(p) && dr !== (side(p) ? 1 : -1)) continue;
    for (let r = (from >> 3) + dr, c = (from & 7) + dc; inside(r, c) && !b[r * 8 + c]; r += dr, c += dc) {
      res.push({ to: r * 8 + c });
      if (!isKing(p)) break;
    }
  }
  return res;
}

const lifted = (b, at) => { const x = b.slice(); x[at] = 0; return x; };

/* Ходы стороны t: { must — обязана бить, from: { поле: [ходы] } } */
export function options(s) {
  if (s.go) return { must: true, from: { [s.go.at]: hits(lifted(s.b, s.go.at), s.go.at, s.b[s.go.at], s.go.gone) } };
  for (const must of [true, false]) {
    const from = {};
    for (const at of range(64).filter(at => side(s.b[at]) === s.t)) {
      const m = must ? hits(lifted(s.b, at), at, s.b[at]) : slides(s.b, at, s.b[at]);
      if (m.length) from[at] = m;
    }
    if (Object.keys(from).length) return { must, from };
  }
  return { must: false, from: {} };
}

/* Один ход или один прыжок. Если дальше бить можно только одним способом, серия продолжается сама. */
export function step(s, from, m) {
  const start = s.go ? s.go.start : from, gone = s.go ? s.go.gone : [];
  let p = s.b[from], at = from, more = [];
  const quiet = isKing(p) && m.over === undefined;
  s.b[from] = 0;
  do {
    at = m.to;
    if (m.over === undefined) { p = crown(p, at); break; }
    gone.push(m.over);
    p = crown(p, at);
    more = hits(s.b, at, p, gone);
    m = more[0];
  } while (more.length === 1);
  s.b[at] = p; s.sel = -1; s.last = [start, at];
  if (more.length) { s.go = { start, at, gone }; return; }
  for (const x of gone) s.b[x] = 0;
  s.go = null; s.t = 1 - s.t;
  // ничьи: троекратное повторение или 15 ходов подряд одними дамками без взятий
  if (!quiet) { s.still = 0; s.seen = {}; } else s.still++;
  const key = s.b.join('') + s.t;
  s.seen[key] = (s.seen[key] || 0) + 1;
  s.draw = s.still >= 30 ? '15 ходов одними дамками' : s.seen[key] >= 3 ? 'позиция повторилась трижды' : '';
}

export const checkers = {
  emoji: '⚪', title: 'Шашки', players: [2, 2], badges: ['⚪', '🔴'], canDraw: true,
  hint: 'Нажмите на шашку, потом на клетку. Бить обязательно. Дамки: 🤍 и ❤️.',
  rules: 'Русские шашки. Нажмите на свою шашку, потом на клетку, куда ходить. Бить <b>обязательно</b>, простая бьёт и назад. На последнем ряду шашка становится дамкой (🤍 или ❤️) и ходит через всё поле. Если бить можно несколькими путями, выбирайте любой, но до конца. Кому нечем ходить, тот проиграл.',
  start: () => ({
    b: range(64).map(at => ((at >> 3) + at) % 2 === 0 ? 0 : at < 24 ? 3 : at > 39 ? 1 : 0),
    t: 0, sel: -1, go: null, last: [], still: 0, seen: {}, draw: ''
  }),
  turn: s => [s.t],
  press(s, i, a) {
    const at = cell(a, 64), can = options(s);
    if (at < 0) return { no: 'Нажмите на шашку' };
    if (!s.go && side(s.b[at]) === i) {
      if (!can.from[at]) return { no: can.must ? 'Нужно бить! Такие шашки подсвечены' : 'Этой шашке некуда ходить' };
      s.sel = at;
      return { soft: `Выбрано ${square(at)}. Куда ходим?` };
    }
    const from = s.go ? s.go.at : s.sel;
    if (from < 0) return { no: 'Сначала нажмите на свою шашку' };
    const m = can.from[from]?.find(m => m.to === at);
    if (!m) return { no: s.go ? 'Нужно бить дальше: выберите подсвеченную клетку' : 'Сюда эта шашка не ходит' };
    step(s, from, m);
  },
  view(s, name, done) {
    const can = done ? { from: {} } : options(s), from = s.go ? s.go.at : s.sel;
    const to = (can.from[from] || []).map(m => m.to);
    return {
      ask: done ? '' : s.go ? 'бейте дальше' : can.must ? 'нужно бить' : '',
      rows: chunk(s.b.map((p, at) => [
        p ? LOOK[p] : to.includes(at) ? '•' : ((at >> 3) + at) % 2 ? '·' : BLANK, `${at}`,
        to.includes(at) ? GREEN : at === from ? BLUE : s.go?.gone.includes(at) ? RED
          : from < 0 && can.must && can.from[at] ? GREEN : from < 0 && s.last.includes(at) && BLUE
      ]), 8)
    };
  },
  over: s => s.draw ? { win: [], why: s.draw }
    : !s.go && !Object.keys(options(s).from).length ? { win: [1 - s.t], why: s.b.some(p => side(p) === s.t) ? 'ходить некуда' : '' } : null
};

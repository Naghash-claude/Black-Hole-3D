/* Шахматы по полным правилам: рокировка, взятие на проходе, превращение, пат и прочие ничьи. */
import { BLANK, BLUE, GREEN, RED, cell, chunk, inside, range, square } from './kit.js';

/* Доска — строка из 64 знаков сверху вниз: PNBRQK белые, pnbrqk чёрные, точка — пусто */
const START = 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR';
/* \uFE0E просит рисовать пешку обычным знаком, а не картинкой, как остальные фигуры */
const LOOK = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟\uFE0E' };
const LINES = [[0, 1], [0, -1], [1, 0], [-1, 0]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const side = p => p === '.' ? -1 : p < 'a' ? 0 : 1;
const put = (b, at, p) => b.slice(0, at) + p + b.slice(at + 1);

/* Бьёт ли сторона who поле at */
function attacked(b, at, who) {
  const r0 = at >> 3, c0 = at & 7, is = (r, c, set) => inside(r, c) && side(b[r * 8 + c]) === who && set.includes(b[r * 8 + c].toLowerCase());
  const pawn = who ? -1 : 1;                  // белые пешки бьют вверх, значит стоят ниже поля
  if (is(r0 + pawn, c0 - 1, 'p') || is(r0 + pawn, c0 + 1, 'p')) return true;
  if (JUMPS.some(([dr, dc]) => is(r0 + dr, c0 + dc, 'n'))) return true;
  for (const [dirs, set] of [[LINES, 'rq'], [DIAG, 'bq']]) for (const [dr, dc] of dirs) {
    if (is(r0 + dr, c0 + dc, 'k')) return true;
    let r = r0 + dr, c = c0 + dc;
    while (inside(r, c) && b[r * 8 + c] === '.') { r += dr; c += dc; }
    if (is(r, c, set)) return true;
  }
  return false;
}
export const inCheck = (s, who = s.t) => attacked(s.b, s.b.indexOf(who ? 'k' : 'K'), 1 - who);

/* Куда может пойти фигура с поля from, без проверки на шах своему королю */
function reach(s, from) {
  const b = s.b, p = b[from], me = side(p), r0 = from >> 3, c0 = from & 7, res = [];
  const go = (r, c) => { if (!inside(r, c) || side(b[r * 8 + c]) === me) return false; res.push(r * 8 + c); return b[r * 8 + c] === '.'; };
  switch (p.toLowerCase()) {
    case 'p': {
      const d = me ? 1 : -1, one = from + 8 * d;
      if (b[one] === '.') { res.push(one); if (r0 === (me ? 1 : 6) && b[one + 8 * d] === '.') res.push(one + 8 * d); }
      for (const dc of [-1, 1]) if (inside(r0 + d, c0 + dc) && (side(b[one + dc]) === 1 - me || one + dc === s.ep)) res.push(one + dc);
      break;
    }
    case 'n': for (const [dr, dc] of JUMPS) go(r0 + dr, c0 + dc); break;
    case 'k': {
      for (const [dr, dc] of [...LINES, ...DIAG]) go(r0 + dr, c0 + dc);
      const home = me ? 4 : 60, free = (...x) => x.every(at => b[at] === '.'), safe = (...x) => x.every(at => !attacked(b, at, 1 - me));
      if (s.castle.includes(me ? 'k' : 'K') && free(home + 1, home + 2) && safe(home, home + 1, home + 2)) res.push(home + 2);
      if (s.castle.includes(me ? 'q' : 'Q') && free(home - 1, home - 2, home - 3) && safe(home, home - 1, home - 2)) res.push(home - 2);
      break;
    }
    default: {
      const dirs = { r: LINES, b: DIAG, q: [...LINES, ...DIAG] }[p.toLowerCase()];
      for (const [dr, dc] of dirs) for (let r = r0 + dr, c = c0 + dc; go(r, c); r += dr, c += dc);
    }
  }
  return res;
}

/* Доска после хода; into — фигура, в которую превращается пешка */
function moved(s, from, to, into = 'q') {
  const p = s.b[from], kind = p.toLowerCase();
  let b = put(put(s.b, from, '.'), to, p);
  if (kind === 'p') {
    if (to === s.ep) b = put(b, to + (side(p) ? -8 : 8), '.');
    if (to < 8 || to > 55) b = put(b, to, side(p) ? into : into.toUpperCase());
  }
  if (kind === 'k' && Math.abs(to - from) === 2) {
    const [a, z] = to > from ? [from + 3, from + 1] : [from - 4, from - 1];
    b = put(put(b, z, b[a]), a, '.');
  }
  return b;
}

export const legal = (s, from) => side(s.b[from]) !== s.t ? []
  : reach(s, from).filter(to => { const b = moved(s, from, to); return !attacked(b, b.indexOf(s.t ? 'k' : 'K'), 1 - s.t); });
const stuck = s => !range(64).some(at => legal(s, at).length);
export const promotes = (s, from, to) => s.b[from].toLowerCase() === 'p' && (to < 8 || to > 55);

/* Мат невозможен: остались одни короли, лёгкая фигура против короля или слоны одного цвета */
function barren(b) {
  const rest = range(64).filter(at => !'.kK'.includes(b[at]));
  if (rest.some(at => 'pqr'.includes(b[at].toLowerCase()))) return false;
  return rest.length < 2 || rest.every(at => b[at].toLowerCase() === 'b' && ((at >> 3) + at) % 2 === ((rest[0] >> 3) + rest[0]) % 2);
}

const key = s => [s.b, s.t, s.castle, s.ep].join();

export function play(s, from, to, into) {
  const p = s.b[from], pawn = p.toLowerCase() === 'p', quiet = !pawn && s.b[to] === '.';
  const b = moved(s, from, to, into);
  // король или ладья сошли с места либо ладью побили — рокировки в эту сторону больше нет
  for (const [flags, ...at] of [['KQ', 60], ['K', 63], ['Q', 56], ['kq', 4], ['k', 7], ['q', 0]])
    if (at.includes(from) || at.includes(to)) for (const f of flags) s.castle = s.castle.replace(f, '');
  s.ep = pawn && Math.abs(to - from) === 16 ? (from + to) / 2 : -1;
  // проход важен для повторения, только если им правда можно воспользоваться
  s.b = b; s.t = 1 - s.t; s.sel = -1; s.into = null; s.last = [from, to];
  if (s.ep >= 0 && !range(64).some(at => s.b[at].toLowerCase() === 'p' && legal(s, at).includes(s.ep))) s.ep = -1;
  if (quiet) s.still++; else { s.still = 0; s.seen = {}; }
  s.seen[key(s)] = (s.seen[key(s)] || 0) + 1;
  s.check = inCheck(s);
  s.end = stuck(s) ? s.check ? 'мат' : 'пат'
    : barren(s.b) ? 'мат уже невозможен' : s.still >= 100 ? '50 ходов без взятий и ходов пешками' : s.seen[key(s)] >= 3 ? 'позиция повторилась трижды' : '';
}

export const chess = {
  emoji: '♟', title: 'Шахматы', players: [2, 2], badges: ['♔', '♚'], canDraw: true,
  hint: 'Нажмите на фигуру, потом на клетку. Белые ♔ на синих кнопках, чёрные ♚ на красных.',
  rules: 'Обычные шахматы по полным правилам. Нажмите на свою фигуру, возможные ходы станут зелёными, потом на клетку. Белые фигуры ♔ на синих кнопках, чёрные ♚ на красных. Рокировка: выберите короля и нажмите через клетку от него. Ничья: пат, троекратное повторение, 50 ходов без взятий или по согласию.',
  start() {
    const s = { b: START, t: 0, castle: 'KQkq', ep: -1, sel: -1, into: null, last: [], still: 0, seen: {}, check: false, end: '' };
    s.seen[key(s)] = 1;
    return s;
  },
  turn: s => [s.t],
  press(s, i, a) {
    if (s.into && /^[qrbn]$/.test(a)) { play(s, s.sel, s.into.to, a); return; }
    const at = cell(a, 64);
    if (at < 0) return { no: 'Нажмите на фигуру' };
    if (side(s.b[at]) === i) {
      if (!legal(s, at).length) return { no: s.check ? 'Вам шах, эта фигура не поможет' : 'Этой фигуре некуда ходить' };
      s.sel = at; s.into = null;
      return { soft: `Выбрано ${square(at)}. Куда ходим?` };
    }
    if (s.sel < 0) return { no: 'Сначала нажмите на свою фигуру' };
    if (!legal(s, s.sel).includes(at)) return { no: s.check ? 'Вам шах, так ходить нельзя' : 'Сюда эта фигура не ходит' };
    if (promotes(s, s.sel, at)) { s.into = { to: at }; return { say: 'Выберите, кем станет пешка' }; }
    play(s, s.sel, at);
  },
  view(s, name, done) {
    const to = done || s.sel < 0 ? [] : s.into ? [s.into.to] : legal(s, s.sel);
    const rows = chunk([...s.b].map((p, at) => [
      p === '.' ? to.includes(at) ? '•' : ((at >> 3) + at) % 2 ? '·' : BLANK : LOOK[p], `${at}`,
      at === s.sel || to.includes(at) ? GREEN : p !== '.' && (side(p) ? RED : BLUE)
    ]), 8);
    if (s.into && !done) rows.push([['♛ Ферзь', 'q', GREEN], ['♜ Ладья', 'r', GREEN]], [['♝ Слон', 'b', GREEN], ['♞ Конь', 'n', GREEN]]);
    return {
      text: s.last.length ? `Последний ход: ${square(s.last[0])} → ${square(s.last[1])}` : '',
      ask: s.into ? 'кем станет пешка?' : s.check && !s.end ? '⚠️ шах!' : '', rows
    };
  },
  over: s => !s.end ? null : { win: s.end === 'мат' ? [1 - s.t] : [], why: s.end }
};

/* Правила игр. Шахматы и реверси сверяем с известными числами: сколько разных партий бывает за n ходов */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../src/games/index.js';
import { legal, play, promotes } from '../src/games/chess.js';
import { flips, moves } from '../src/games/reversi.js';
import { options, step } from '../src/games/checkers.js';
import { place } from '../src/games/battleship.js';
import { range } from '../src/games/kit.js';
import { dice } from './tools.js';

const ctx = { rnd: dice(7), now: 0 };
/* Нажимает кнопки по очереди: [игрок, действие] */
const press = (G, s, ...list) => list.map(([i, a]) => { assert.ok(G.turn(s).includes(i) || G.free?.test(a), `игрок ${i} ходит не в свой ход: ${a}`); return G.press(s, i, `${a}`, ctx) || {}; });
const fresh = (G, n = 2, seed = 3) => G.start(n, dice(seed), 0, {});

// ---------- Шахматы ----------
const at = sq => 'abcdefgh'.indexOf(sq[0]) + 8 * (8 - sq[1]);
function fen(text) {
  const [board, who, castle, ep] = text.split(' ');
  return { ...GAMES.chess.start(), b: board.replaceAll('/', '').replace(/\d/g, n => '.'.repeat(n)), t: who === 'w' ? 0 : 1, castle: castle.replace('-', ''), ep: ep === '-' ? -1 : at(ep), seen: {} };
}
function perft(s, depth) {
  if (!depth) return 1;
  let n = 0;
  for (const from of range(64)) for (const to of legal(s, from)) for (const into of promotes(s, from, to) ? ['q', 'r', 'b', 'n'] : ['q']) {
    const c = { ...s, seen: {} };
    play(c, from, to, into);
    n += perft(c, depth - 1);
  }
  return n;
}
for (const [name, position, ...want] of [
  ['начало партии', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', 20, 400, 8902],
  ['рокировки и связки', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -', 48, 2039],
  ['взятие на проходе', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -', 14, 191, 2812],
  ['превращения', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -', 6, 264, 9467],
  ['шах и взятие ладьи', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -', 44, 1486]
]) test(`шахматы, число вариантов: ${name}`, () => assert.deepEqual(want.map((_, k) => perft(fen(position), k + 1)), want));

const walk = (G, s, text) => text.split(' ').forEach((m, k) => { press(G, s, [k % 2, at(m.slice(0, 2))], [k % 2, at(m.slice(2, 4))]); });
test('шахматы: детский мат', () => {
  const G = GAMES.chess, s = fresh(G);
  walk(G, s, 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6');
  assert.equal(G.over(s), null);
  press(G, s, [0, at('h5')], [0, at('f7')]);
  assert.deepEqual(G.over(s), { win: [0], why: 'мат' });
});
test('шахматы: превращение пешки спрашивает фигуру', () => {
  const G = GAMES.chess, s = fen('8/P6k/8/8/8/8/8/K7 w - -');
  press(G, s, [0, at('a7')], [0, at('a8')]);
  assert.equal(s.b[at('a8')], '.');
  assert.ok(G.view(s, String).rows.length === 10);
  press(G, s, [0, 'n']);
  assert.equal(s.b[at('a8')], 'N');
  assert.deepEqual(G.over(s), { win: [], why: 'мат уже невозможен' });
});
test('шахматы: пат и троекратное повторение — ничья', () => {
  const G = GAMES.chess, s = fen('7k/8/5KQ1/8/8/8/8/8 w - -');
  press(G, s, [0, at('g6')], [0, at('f7')]);
  assert.deepEqual(G.over(s), { win: [], why: 'пат' });
  const r = fresh(G);
  walk(G, r, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  assert.equal(G.over(r), null);
  press(G, r, [1, at('f6')], [1, at('g8')]);
  assert.equal(G.over(r).why, 'позиция повторилась трижды');
});
test('шахматы: под шахом нельзя ходить другой фигурой', () => {
  const G = GAMES.chess, s = fresh(G);
  walk(G, s, 'e2e4 e7e5 d1h5 a7a6 h5f7');
  assert.ok(s.check);
  assert.match(press(G, s, [1, at('a6')])[0].no, /шах/);
});

// ---------- Реверси ----------
test('реверси, число вариантов', () => {
  const count = (b, i, depth) => {
    if (!depth) return 1;
    const list = moves(b, i);
    if (!list.length) return moves(b, 1 - i).length ? count(b, 1 - i, depth - 1) : 1;
    return list.reduce((n, x) => { const c = b.slice(); for (const y of [x, ...flips(b, i, x)]) c[y] = i + 1; return n + count(c, 1 - i, depth - 1); }, 0);
  };
  assert.deepEqual(range(6).map(d => count(fresh(GAMES.reversi).b, 0, d + 1)), [4, 12, 56, 244, 1396, 8200]);
});

// ---------- Шашки ----------
function board(text, t = 0) {
  const s = fresh(GAMES.checkers); s.b.fill(0); s.t = t;
  for (const p of text.split(' ')) s.b[at(p.slice(1))] = 'wWbB'.indexOf(p[0]) + 1;
  return s;
}
test('шашки: бить обязательно, простая бьёт назад и забирает всю серию', () => {
  const G = GAMES.checkers, s = board('wc3 wh2 bd4 bf4');
  assert.match(press(G, s, [0, at('h2')])[0].no, /Нужно бить/);
  press(G, s, [0, at('c3')], [0, at('e5')]);
  assert.deepEqual([s.b[at('d4')], s.b[at('f4')], s.b[at('g3')], s.t], [0, 0, 1, 1]);
});
test('шашки: дамка обязана остановиться там, откуда бьёт дальше', () => {
  const s = board('Wa1 bc3 bf6 bh2');
  // после c3 бить можно только через f6, остановка нужна до неё
  assert.deepEqual(options(s).from[at('a1')].map(m => m.to).sort(), [at('d4'), at('e5')].sort());
});
test('шашки: простая становится дамкой посреди взятия и бьёт дальше', () => {
  const s = board('wf6 be7 bb6 ba1');
  step(s, at('f6'), options(s).from[at('f6')][0]);
  assert.equal(s.b[at('b6')], 0);
  assert.equal(s.b.filter(p => p === 2).length, 1);
});
/* Все позиции, в которых может закончиться ход: [доска, ...] */
function outcomes(s) {
  const res = [], can = options(s).from;
  for (const from in can) for (const m of can[from]) { const c = structuredClone(s); step(c, +from, m); res.push(...c.go ? outcomes(c) : [c]); }
  return res;
}
test('шашки: побитая шашка стоит до конца серии и закрывает дорогу', () => {
  // турецкий удар: с a7 назад хода нет, мешает уже побитая b6, поэтому f2 остаётся
  const ends = outcomes(board('Wh8 be7 bb6 ba5 bf6 bf2 bd8')).map(s => s.b.indexOf(2));
  assert.deepEqual(ends.sort(), [at('a7'), at('g1')].sort());
});
test('шашки, число вариантов с начала партии', () => {
  const count = (s, depth) => depth ? outcomes(s).reduce((n, c) => n + count(c, depth - 1), 0) : 1;
  assert.deepEqual(range(5).map(d => count(fresh(GAMES.checkers), d + 1)), [7, 49, 302, 1469, 7482]);
});
test('шашки: нечем ходить — поражение, 15 ходов одними дамками и повторение — ничья', () => {
  const G = GAMES.checkers;
  assert.deepEqual(G.over(board('wa3 bb4 bc5')), { win: [1], why: 'ходить некуда' });
  const s = board('Wb8 Ba1');
  s.still = 29;
  press(G, s, [0, at('b8')], [0, at('a7')]);
  assert.deepEqual(G.over(s), { win: [], why: '15 ходов одними дамками' });
  const r = board('Wb8 Ba1');
  for (const [a, b] of [['b8', 'a7'], ['a1', 'b2'], ['a7', 'b8'], ['b2', 'a1'], ['b8', 'a7'], ['a1', 'b2'], ['a7', 'b8'], ['b2', 'a1'], ['b8', 'a7']])
    press(G, r, [r.t, at(a)], [r.t, at(b)]);
  assert.equal(G.over(r).why, 'позиция повторилась трижды');
});

// ---------- Ряды ----------
test('крестики-нолики: победа и ничья', () => {
  const G = GAMES.ttt, s = fresh(G);
  press(G, s, [0, 0], [1, 3], [0, 1], [1, 4], [0, 2]);
  assert.deepEqual(G.over(s), { win: [0] });
  const d = fresh(G);
  press(G, d, [0, 0], [1, 1], [0, 2], [1, 4], [0, 7], [1, 6], [0, 3], [1, 5], [0, 8]);
  assert.deepEqual(G.over(d), { win: [] });
});
test('без ничьих: живут только три последних знака', () => {
  const G = GAMES.ttt2, s = fresh(G);
  press(G, s, [0, 0], [1, 1], [0, 2], [1, 4], [0, 7], [1, 6], [0, 3]);
  assert.deepEqual([s.b[0], s.b[2], s.b[7], s.b[3]], [0, 1, 1, 1]);
});
test('четыре в ряд: фишка падает вниз', () => {
  const G = GAMES.four, s = fresh(G);
  press(G, s, [0, 3], [1, 3], [0, 4], [1, 4], [0, 5], [1, 5], [0, 6]);
  assert.deepEqual(G.over(s), { win: [0] });
  const f = fresh(G);
  press(G, f, ...range(6).map(k => [k % 2, 0]));
  assert.match(press(G, f, [0, 0])[0].no, /заполнена/);
});
test('пять в ряд: по диагонали', () => {
  const G = GAMES.five, s = fresh(G);
  range(5).forEach(k => { press(G, s, [0, k * 9]); if (k < 4) press(G, s, [1, 70 + k]); });
  assert.deepEqual(G.over(s), { win: [0] });
});

// ---------- Морской бой ----------
test('морской бой: корабли не касаются друг друга', () => {
  for (const seed of range(300)) {
    const ships = place(dice(seed + 1)), cells = ships.flat();
    assert.deepEqual(ships.map(s => s.length), [4, 3, 3, 2, 2, 1, 1]);
    assert.equal(new Set(cells).size, 16);
    for (const a of ships) for (const b of ships) if (a !== b)
      for (const x of a) for (const y of b) assert.ok(Math.max(Math.abs((x >> 3) - (y >> 3)), Math.abs(x % 8 - y % 8)) > 1);
  }
});
test('морской бой: попал — стреляй ещё, потопил всех — победил', () => {
  const G = GAMES.battleship, s = fresh(G);
  press(G, s, [1, 'ready'], [0, 'ready']);
  const miss = range(64).find(x => !s.ships[1].flat().includes(x));
  press(G, s, [0, s.ships[1][0][0]], [0, miss]);
  assert.deepEqual(G.turn(s), [1]);
  for (const x of s.ships[0].flat()) press(G, s, [1, x]);
  assert.deepEqual(G.over(s), { win: [1] });
});
test('морской бой: чужой флот не виден, пока идёт бой', () => {
  const G = GAMES.battleship, s = fresh(G);
  press(G, s, [0, 'ready'], [1, 'ready']);
  assert.ok(!JSON.stringify(G.view(s, String)).includes('🚢'));
});

// ---------- Остальные ----------
test('квадратики: замкнул — забрал и ходит ещё', () => {
  const G = GAMES.dots, s = fresh(G);
  press(G, s, [0, 1], [1, 7], [0, 9], [1, 15]);
  assert.deepEqual([s.score, G.turn(s)], [[0, 1], [1]]);
});
test('найди пару: неудачная пара закрывается, удачная остаётся', () => {
  const G = GAMES.memory, s = fresh(G), a = 0, b = s.f.indexOf(s.f[0], 1), c = s.f.findIndex(f => f !== s.f[0]);
  press(G, s, [0, a], [0, c]);
  assert.deepEqual(G.turn(s), [1]);
  press(G, s, [1, a], [1, b]);
  assert.deepEqual([s.score, G.turn(s), s.up], [[0, 1], [1], []]);
});
test('найди пару: вышедший не оставляет открытую карточку', () => {
  const G = GAMES.memory, s = fresh(G, 3);
  press(G, s, [0, 0]);
  G.drop(s, 0, ctx);
  assert.deepEqual([s.up, G.turn(s)], [[], [1]]);
});
test('охота на мины: мина — очко и ещё ход, дальше не догнать — конец', () => {
  const G = GAMES.mines, s = fresh(G);
  for (const x of s.mines.slice(0, 7)) press(G, s, [0, x]);
  assert.equal(G.over(s), null);
  press(G, s, [0, s.mines[7]]);
  assert.deepEqual(G.over(s), { win: [0] });
});
test('камень-ножницы: выбор скрыт до конца раунда', () => {
  const G = GAMES.rps, s = fresh(G);
  const before = JSON.stringify(G.view(s, String));
  press(G, s, [1, 'p']);
  assert.equal(JSON.stringify(G.view(s, String)), before);
  press(G, s, [0, 's'], [0, 'r'], [1, 's'], [1, 'r'], [0, 'p']);
  assert.deepEqual(G.over(s), { win: [0] });
});
test('пятиборье: пять раундов, при равенстве решающий бросок', () => {
  const G = GAMES.sports, s = fresh(G, 3);
  const round = (...v) => v.map((x, i) => x && G.rolled(s, i, x)).at(-1);
  assert.equal(G.rolled(s, 0, 6), false);
  G.rolled(s, 1, 6);
  assert.equal(G.rolled(s, 2, 1), true);
  for (const v of [[1, 1, 1], [1, 1, 1], [1, 1, 1], [5, 5, 1]]) round(...v);
  assert.deepEqual([G.over(s), G.turn(s)], [null, [0, 1]]);
  G.rolled(s, 1, 2); G.rolled(s, 0, 5);
  assert.deepEqual(G.over(s), { win: [0] });
});
test('угадай слово: очки за каждую букву, угадал — ходи ещё', () => {
  const G = GAMES.words, memo = {}, s = G.start(2, dice(5), 0, memo), abc = [...'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'];
  assert.equal(memo.used.length, 3);
  const word = s.list[0][1], ch = word[0];
  press(G, s, [0, abc.indexOf(ch)]);
  assert.deepEqual([s.score[0], G.turn(s)], [[...word].filter(x => x === ch).length, [0]]);
  press(G, s, [0, abc.findIndex(x => !word.includes(x))]);
  assert.deepEqual(G.turn(s), [1]);
});
test('викторина: самый быстрый верный ответ — два очка', () => {
  const G = GAMES.quiz, s = fresh(G, 3), good = s.order.indexOf(0), bad = s.order.indexOf(1);
  press(G, s, [2, good], [0, good], [1, bad]);
  assert.deepEqual([s.show, s.score], [true, [1, 0, 2]]);
  press(G, s, [0, 'next']);
  assert.deepEqual([s.k, s.show, s.until], [1, false, 30e3]);
});
test('викторина: два вопроса без ответов — конец', () => {
  const G = GAMES.quiz, s = fresh(G);
  for (const k of range(4)) G.tick(s, { rnd: ctx.rnd, now: k * 40e3 });
  assert.deepEqual(G.over(s), { win: [] });
});
test('быки и коровы: счёт и последняя попытка второго', () => {
  const G = GAMES.bulls, s = fresh(G), type = (i, n) => press(G, s, ...[...n].map(d => [i, d])).at(-1);
  type(1, '5678'); type(0, '1234');
  assert.match(type(0, '5687').say, /🐂 2  🐄 2/);
  type(1, '4321'); type(0, '5678');
  assert.equal(G.over(s), null);
  type(1, '1234');
  assert.deepEqual(G.over(s), { win: [], why: 'угадали оба' });
  assert.ok(!G.view(fresh(G), String).text.includes('1234'));
});
test('дурак: младший козырь ходит первым, у всех по шесть карт', () => {
  const G = GAMES.durak;
  for (const seed of range(50)) {
    const s = fresh(G, 2 + seed % 3, seed + 1), order = '6789TJQKA';
    const low = s.hands.map(h => Math.min(99, ...h.filter(c => c[1] === s.trump).map(c => order.indexOf(c[0]))));
    assert.equal(low[s.a], Math.min(...low));
    assert.ok(s.hands.every(h => h.length === 6) && new Set([...s.deck, ...s.hands.flat()]).size === 36);
  }
});
test('дурак: взял — ходит снова тот же, отбился — ходит отбившийся', () => {
  const G = GAMES.durak, s = { ...fresh(G), trump: 'S', deck: ['6S', '7S'], low: '6S', a: 0, d: 1, cap: 6, hands: [['6H', '9C', 'AC', 'KC', 'QD', 'JD'], ['7H', '9D', '8C', '8D', 'TH', 'TC']] };
  press(G, s, [0, 'c6H']);
  assert.match(press(G, s, [1, 'c8C'])[0].no, /не бьёт/);
  press(G, s, [1, 'c7H']);
  assert.deepEqual([G.turn(s), s.table.length, s.hands.map(h => h.length)], [[1], 0, [6, 6]]);   // подкинуть нечего, кон закрылся сам
  press(G, s, [1, 'c9D'], [0, 'cQD'], [0, 'c9C'], [1, 'take']);
});
test('дурак: подкидывать можно только по достоинству, вышел — проиграл', () => {
  const G = GAMES.durak, s = { ...fresh(G, 3), trump: 'S', deck: [], low: '6S', a: 0, d: 1, cap: 3, hands: [['6H', '6C', 'AC'], ['7H', '9D', '8C'], ['6D', 'KD', 'QD']] };
  press(G, s, [0, 'c6H'], [1, 'c7H']);
  assert.deepEqual(G.turn(s), [0, 2]);
  assert.match(press(G, s, [0, 'cAC'])[0].no, /достоинству/);
  press(G, s, [2, 'c6D'], [1, 'take']);
  assert.deepEqual(G.turn(s), [0]);
  press(G, s, [0, 'pass']);
  assert.deepEqual([s.hands[1].length, G.turn(s)], [5, [2]]);
  G.drop(s, 0, ctx);
  assert.deepEqual(G.over(s).win, [1, 2]);
});

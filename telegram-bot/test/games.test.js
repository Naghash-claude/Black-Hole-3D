/* Случайные партии во все игры: доходят до конца, помещаются в Telegram и не ломаются от поддельных кнопок */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { show } from '../src/abc.js';
import { GAMES } from '../src/games/index.js';
import { secrets } from '../src/lexicon.js';
import { QUESTIONS } from '../src/data/questions.js';
import { WORDS } from '../src/data/words.js';
import { pick, range } from '../src/games/kit.js';
import { dice, fits } from './tools.js';

const name = i => `<b>Игрок ${i}</b>`;
const JUNK = ['', '-1', '999', '0x1', '1e1', ' 1', 'c', 's', 's0', 's99', 'cZZ', 'q', 'constructor', '__proto__', 'toString', 'next', 'take', 'pass', 'go', 'del', 'any', 'code', 'hand', 'mix', 'ready', 'fleet', 'k', 'k99', 'ok', 'tip'];

/* Кнопки в том виде, в каком их отправит движок: с нижним рядом */
function look(G, s, done, v = G.view(s, name, done)) {
  const score = G.score?.(s);
  fits({ text: `x${v.text || ''}${v.ask || ''}`, reply_markup: { inline_keyboard: [...v.rows, [['🏳️', '_flag'], ['🤝', '_tie'], ['🔔', '_bell'], ['❓', '_help']]]
    .map(r => r.map(([text, a, style]) => ({ text, callback_data: a === 'x' ? 'x' : `g:zzzzzz:${a}`, ...(style && { style }) }))) } });
  if (score) assert.equal(score.length, (s.on || s.hands || [0, 0]).length);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'состояние должно переживать запись в базу');
  const keys = v.rows.flat().filter(k => k[1] !== 'x');
  return [keys.map(k => k[1]), keys.filter(k => k[2] === 'success').map(k => k[1])];
}

function playout(kind, n, seed, leave) {
  const G = GAMES[kind], rnd = dice(seed), memo = {}, opt = G.tune && Object.fromEntries(Object.entries(G.tune).map(([k, all]) => [k, pick(all, rnd)]));
  const s = G.start(n, rnd, 0, memo, opt);
  let now = 0, steps = 0, guesses = 0, left = 0;
  while (!G.over(s)) {
    assert.ok(++steps < 20000, 'партия не кончается');
    if (s.past) { look(G, s, false, G.recap(s, name)); s.past = null; }      // законченная доска остаётся в чате
    const wait = G.turn(s), ctx = { rnd, now: now += 1000 };
    let [acts, green] = look(G, s, false);
    if (!wait.length) assert.ok(s.until, 'никто не ходит и таймера нет');
    if (!wait.length || s.until && rnd() < .05) { now = s.until; G.tick(s, { rnd, now }); continue; }
    // поддельные кнопки от случайного игрока, которому сейчас можно ходить
    if (rnd() < .3) {
      const copy = structuredClone(s), r = G.press(copy, pick(wait, rnd), pick(JUNK, rnd), ctx) || {};
      assert.ok(typeof (r.no || r.say || r.pop || '') === 'string');
    }
    if (leave && left < n - 2 && rnd() < .02) {
      const i = pick(range(n).filter(i => s.on ? s.on[i] : true), rnd);
      G.drop(s, i, ctx); left++;
      assert.ok(G.over(s) || !G.turn(s).includes(i), 'вышедшего больше не ждём');
      continue;
    }
    const i = pick(wait, rnd);
    if (G.hand) { const h = G.hand(s, i); acts = [...acts, ...h.rows.flat().map(k => k[1])]; assert.ok(h.plain.length <= 200 || s.hands[i].length > 25); }
    // в этих играх зелёным подсвечены возможные ходы: жмём чаще туда, иначе партия тянется бесконечно
    if (['chess', 'checkers', 'reversi'].includes(kind) && green.length && rnd() < .8) acts = green;
    if (kind === 'bulls' && s.code.every(Boolean) && ++guesses > 200) { const code = s.code[1 - i]; acts = [code.startsWith(s.buf[i]) ? code[s.buf[i].length] : 'del']; }
    if (G.hear && !s.word && rnd() < .3) acts = ['any', 'ok'];
    const word = G.hear && s.word && rnd() < .6 && show(rnd() < .2 ? s.word : pick(secrets(s.opt.lang, s.word.length), rnd));
    const r = (word ? G.hear(s, i, word, ctx) : G.press(s, i, pick(acts, rnd), ctx)) || {};
    assert.ok(!r.skip && !r.early);
    for (const t of [r.no, r.say, r.pop]) assert.ok(!t || t.length <= 200, `подсказка длиннее 200 знаков: ${t}`);
    if (r.dice) G.rolled(s, i, 1 + Math.floor(rnd() * ('🏀⚽'.includes(r.dice) ? 5 : 6)));
  }
  look(G, s, true);
  const { win } = G.over(s);
  assert.ok(win.every(i => i >= 0 && i < n) && win.length < n);
  return steps;
}

for (const [kind, G] of Object.entries(GAMES)) {
  const [min, max] = G.players;
  test(`${G.title}: случайные партии на ${min === max ? min : `${min}–${max}`}`, t => {
    let steps = 0, games = 0;
    for (const n of range(max - min + 1).map(k => k + min)) for (const seed of range(kind === 'chess' ? 8 : 25)) { steps += playout(kind, n, seed * 31 + n + 1, n > 2 && seed % 2); games++; }
    t.diagnostic(`партий ${games}, в среднем ${Math.round(steps / games)} действий`);
  });
}

test('у каждой игры есть всё, что показывает движок', () => {
  for (const [kind, G] of Object.entries(GAMES)) {
    assert.match(kind, /^[a-z0-9_]{1,32}$/, 'ключ игры — это команда');
    assert.ok(G.title && G.emoji && G.rules && G.hint.length <= 120, kind);
    assert.ok(G.players[0] >= 2 && (G.players[1] === 2 || G.drop), `${kind}: играм на компанию нужен drop`);
    assert.ok(!G.badges || G.badges.length >= Math.min(G.players[1], 6), kind);
  }
});
test('вопросы и слова в порядке', () => {
  for (const q of QUESTIONS) {
    assert.equal(q.length, 5, q[0]);
    assert.equal(new Set(q).size, 5, q[0]);
    for (const a of q.slice(1)) assert.ok(a.length <= 40, a);
  }
  assert.equal(new Set(QUESTIONS.map(q => q[0])).size, QUESTIONS.length);
  for (const [theme, w] of WORDS) assert.match(w, /^[А-Я]{4,13}$/, `${theme}: ${w}`);
  assert.equal(new Set(WORDS.map(w => w[1])).size, WORDS.length, 'слова не повторяются');
});

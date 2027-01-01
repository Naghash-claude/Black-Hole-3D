/* Викторина: десять вопросов, отвечают все сразу. Время идёт само. */
import { CHIPS, GREEN, RED, byScore, range, shuffle } from './kit.js';
import { QUESTIONS } from '../data/questions.js';

const ROUNDS = 10, ASK = 30e3, SHOW = 7e3;

function ask(s, rnd, now) {
  s.order = shuffle(range(4), rnd); s.ans = s.on.map(() => -1); s.first = -1; s.show = false; s.until = now + ASK;
}
function reveal(s, now) {
  const good = s.order.indexOf(0);
  s.ans.forEach((a, i) => { if (a === good && s.on[i]) s.score[i] += i === s.first ? 2 : 1; });
  s.silent = s.ans.some(a => a >= 0) ? 0 : s.silent + 1;
  s.show = true; s.until = now + SHOW;
}
function onward(s, rnd, now) {
  // два вопроса подряд без единого ответа — все разошлись
  if (++s.k === ROUNDS || s.silent > 1) { s.end = true; s.until = 0; } else ask(s, rnd, now);
}

export const quiz = {
  emoji: '🧠', title: 'Викторина', players: [2, 10], badges: CHIPS, free: /^next$/, timed: true,
  hint: 'Десять вопросов, 30 секунд на каждый. Верный ответ — очко, самый быстрый верный — два.',
  rules: 'Десять вопросов, на каждый <b>30 секунд</b>. Отвечают все одновременно, выбор других не виден. Верный ответ — одно очко, самый быстрый верный — два. Можно играть вдесятером.',
  start(n, rnd, now, memo) {
    let fresh = range(QUESTIONS.length).filter(q => !(memo.used || []).includes(q));
    if (fresh.length < ROUNDS) { memo.used = []; fresh = range(QUESTIONS.length); }
    const s = { qs: shuffle(fresh, rnd).slice(0, ROUNDS), k: 0, silent: 0, on: Array(n).fill(true), score: Array(n).fill(0), t: -1, end: false };
    memo.used = [...(memo.used || []), ...s.qs];
    ask(s, rnd, now);
    return s;
  },
  turn: s => s.show ? [] : range(s.on.length).filter(i => s.on[i] && s.ans[i] < 0),
  score: s => s.score,
  press(s, i, a, { rnd, now }) {
    if (a === 'next') { if (!s.show) return { no: 'Ответ ещё не открыт' }; onward(s, rnd, now); return; }
    if (s.show || !/^[0-3]$/.test(a)) return { no: 'Время вышло, сейчас будет следующий вопрос' };
    s.ans[i] = +a;
    if (s.first < 0 && s.order[+a] === 0) s.first = i;
    const say = `Ваш ответ: ${QUESTIONS[s.qs[s.k]][1 + s.order[+a]]}`;
    if (!this.turn(s).length) { reveal(s, now); return { say }; }
    return { say, soft: say };
  },
  tick(s, { rnd, now }) { if (s.show) onward(s, rnd, now); else reveal(s, now); },
  view(s, name, done) {
    if (s.end || done && !s.show) return { text: '', rows: [] };
    const [q, ...opts] = QUESTIONS[s.qs[s.k]], seated = range(s.on.length).filter(i => s.on[i]);
    return {
      text: `Вопрос ${s.k + 1} из ${ROUNDS}\n<b>${q}</b>\n\n${s.show
        ? seated.map(i => `${s.ans[i] < 0 ? '⌛' : s.order[s.ans[i]] ? '❌' : i === s.first ? '⚡' : '✅'} ${name(i)}${s.ans[i] >= 0 && s.order[s.ans[i]] ? `: ${opts[s.order[s.ans[i]]]}` : ''}`).join('\n')
        : `⏱ 30 секунд на ответ\n${seated.map(i => `${s.ans[i] < 0 ? '⏳' : '✅'} ${name(i)}`).join('  ')}`}`,
      rows: [
        ...s.order.map((o, k) => [[s.show && !o ? `✅ ${opts[o]}` : opts[o], s.show ? 'x' : `${k}`, s.show && (o ? s.ans.includes(k) && RED : GREEN)]]),
        ...s.show && !done ? [[['Дальше ▶️', 'next']]] : []
      ]
    };
  },
  over: s => s.end ? byScore(s) : null,
  drop(s, i, { now }) { s.on[i] = false; if (!s.show && !this.turn(s).length) reveal(s, now); }
};

/* Быки и коровы: каждый загадывает число, потом по очереди угадывают чужое */
import { GREEN, RED, range, shuffle } from './kit.js';

const LEN = 4;
const typed = buf => [...buf.padEnd(LEN, '_')].join(' ');

export const bulls = {
  emoji: '🐂', title: 'Быки и коровы', players: [2, 2], badges: ['🔴', '🔵'], free: /^code$/,
  hint: '🐂 — цифра на своём месте, 🐄 — есть в числе, но не там. Набранные цифры видите только вы.',
  rules: 'Каждый втайне загадывает <b>число из четырёх разных цифр</b>: набирайте кнопками, соперник его не увидит. Потом по очереди угадываете чужое. 🐂 бык — цифра стоит на своём месте, 🐄 корова — цифра есть, но место другое. Побеждает тот, кто первым соберёт четырёх быков. Если первый угадал, у второго есть последняя попытка.',
  start: () => ({ code: ['', ''], buf: ['', ''], log: [[], []], t: 0, end: false }),
  turn: s => s.code.every(Boolean) ? [s.t] : range(2).filter(i => !s.code[i]),
  press(s, i, a, { rnd }) {
    const setup = !s.code[i];
    if (a === 'code') return { pop: setup ? 'Вы ещё не загадали число. Наберите четыре разные цифры.' : `Ваше число: ${s.code[i]}`, peek: true };
    if (a === 'del') { s.buf[i] = s.buf[i].slice(0, -1); return { say: typed(s.buf[i]), peek: true }; }
    if (a === 'any' && setup) s.buf[i] = shuffle([...'0123456789'], rnd).slice(0, LEN).join('');
    else if (!/^\d$/.test(a)) return { no: 'Набирайте цифры кнопками' };
    else if (s.buf[i].includes(a)) return { no: `Цифра ${a} уже есть, нужны разные` };
    else s.buf[i] += a;
    if (s.buf[i].length < LEN) return { say: typed(s.buf[i]), peek: true };

    const n = s.buf[i];
    s.buf[i] = '';
    if (setup) { s.code[i] = n; return { pop: `Вы загадали ${n}. Соперник этого не видит.` }; }
    const code = s.code[1 - i], bulls = range(LEN).filter(k => n[k] === code[k]).length;
    const cows = [...n].filter(d => code.includes(d)).length - bulls;
    s.log[i].push([n, bulls, cows]); s.t = 1 - i;
    // круг закончен (сходили оба) — можно подводить итог
    s.end = i === 1 && s.log.some(l => l.at(-1)[1] === LEN);
    return { say: `${n}: 🐂 ${bulls}  🐄 ${cows}` };
  },
  view(s, name, done) {
    const play = s.code.every(Boolean), part = i => `${name(i)}${done && s.code[i] ? ` (загадано ${s.code[i]})` : ''}:\n${
      s.log[i].slice(-12).map(([n, b, c]) => `<code>${n}</code>  🐂 ${b}  🐄 ${c}`).join('\n') || 'пока нет попыток'}`;
    return {
      text: play ? `${part(0)}\n\n${part(1)}` : 'Загадайте число из четырёх разных цифр. Соперник увидит только то, что вы готовы.',
      ask: play && s.log[0].at(-1)?.[1] === LEN ? 'последняя попытка!' : 'наберите четыре цифры',
      rows: done ? [] : [
        ...['12345', '67890'].map(row => [...row].map(d => [d, d])),
        [['⌫ Стереть', 'del', RED], play ? ['🔒 Моё число', 'code'] : ['🎲 Любое', 'any', GREEN]]
      ]
    };
  },
  over(s) {
    const win = range(2).filter(i => s.log[i].at(-1)?.[1] === LEN);
    return s.end ? { win: win.length === 2 ? [] : win, why: win.length === 2 ? 'угадали оба' : '' } : null;
  }
};

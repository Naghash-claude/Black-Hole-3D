/* Угадай слово: виселица наперегонки. Три слова, очко за каждую открытую букву. */
import { CHIPS, GREEN, RED, byScore, cell, chunk, drop, next, shuffle } from './kit.js';
import { WORDS } from '../data/words.js';

const ABC = [...'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'];
const ROUNDS = 3;

export const words = {
  emoji: '🔤', title: 'Угадай слово', players: [2, 6], badges: CHIPS,
  hint: 'Называйте буквы по очереди. Есть в слове — очко за каждую и ещё ход. Всего три слова.',
  rules: 'Бот загадывает <b>три слова</b> и называет тему. По очереди выбирайте букву. Если она есть в слове, она откроется везде, вы получите очко за каждую и ходите ещё раз. Если нет, ход переходит дальше. Побеждает тот, кто открыл больше букв. Можно играть вшестером.',
  /* memo помнит, какие слова в этом чате уже были */
  start(n, rnd, now, memo) {
    let fresh = WORDS.filter(([, w]) => !(memo.used || []).includes(w));
    if (fresh.length < ROUNDS) { memo.used = []; fresh = WORDS; }
    const list = shuffle([...fresh], rnd).slice(0, ROUNDS);
    memo.used = [...(memo.used || []), ...list.map(([, w]) => w)];
    return { list, k: 0, used: '', on: Array(n).fill(true), score: Array(n).fill(0), t: 0 };
  },
  turn: s => [s.t],
  score: s => s.score,
  press(s, i, a) {
    const ch = ABC[cell(a, ABC.length)], [, word] = s.list[s.k];
    if (!ch) return { no: 'Выберите букву' };
    if (s.used.includes(ch)) return { no: `Буква ${ch} уже была` };
    s.used += ch;
    const hits = [...word].filter(x => x === ch).length;
    s.score[i] += hits;
    if (!hits) { next(s); return { say: `Буквы ${ch} нет` }; }
    if ([...word].some(x => !s.used.includes(x))) return;
    s.k++; s.used = ''; next(s);
  },
  view(s, name, done) {
    const [theme, word] = s.list[Math.min(s.k, ROUNDS - 1)], open = s.list.slice(0, done ? ROUNDS : s.k).map(([, w]) => w);
    return {
      text: [
        open.length ? `${done ? 'Слова' : 'Уже было'}: ${open.join(', ')}\n` : '',
        done ? '' : `Слово ${s.k + 1} из ${ROUNDS}, тема: <b>${theme}</b>\n\n<code>${[...word].map(x => s.used.includes(x) ? x : '_').join(' ')}</code>`
      ].join('\n').trim(),
      rows: done ? [] : chunk(ABC.map((ch, k) => [ch, `${k}`, s.used.includes(ch) && (word.includes(ch) ? GREEN : RED)]), 8)
    };
  },
  over: s => s.k === ROUNDS ? byScore(s) : null,
  drop
};

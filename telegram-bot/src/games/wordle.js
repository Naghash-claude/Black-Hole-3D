/* Вордли: слово по буквам. Зелёная буква стоит на своём месте, синяя есть в слове, но не там, красной нет.
   Вариант пишут ответом на сообщение с доской или набирают кнопками. Почти всё можно настроить */
import { ABC, read, show } from '../abc.js';
import { SAY } from '../data/wordle.js';
import { known, secrets } from '../lexicon.js';
import { BLANK, BLUE, CHIPS, GREEN, RED, byScore, chunk, pick, range } from './kit.js';

/* Из чего выбирают в настройках. Ноль у длины — каждый раз разная, у времени — без ограничения */
const tune = {
  lang: ['ru', 'hy'], size: [3, 4, 5, 6, 7, 8, 0], tries: [4, 5, 6, 7, 8, 9, 10], rounds: [1, 2, 3, 5, 7, 10], clock: [0, 30, 60, 120, 300],
  who: ['bot', 'us'], race: [0, 1], dict: [0, 1], hint: [0, 1], hard: [0, 1], keys: [0, 1]
};
const usual = { lang: 'ru', size: 5, tries: 6, rounds: 3, clock: 0, who: 'bot', race: 0, dict: 1, hint: 1, hard: 0, keys: 0 };
const ANY = [4, 5, 6, 7, 8];       // из чего берём, когда длина разная
const MEMORY = 300;                // столько последних слов чат помнит, чтобы они не повторялись
const SPACE = 96;                  // Telegram разрешает сто кнопок, четыре из них нужны движку
const LATE = '⏰';                 // строка, которую сжёг таймер
const SETUP = 60;                  // меньше секунд на загадывание не даём: набрать слово кнопками — дело небыстрое

const STYLE = { 0: RED, 1: BLUE, 2: GREEN }, LAMP = { 0: '🟥', 1: '🟦', 2: '🟩' };
const paint = ([word, marks]) => [...word].map((c, p) => [c === ' ' ? BLANK : show(c), 'i', STYLE[marks[p]]]);

/* Цвет каждой буквы. Повторы красим честно: если в слове одна «О», синей или зелёной станет только одна */
export function marks(word, secret) {
  const left = [...secret];
  const exact = [...word].map((c, p) => c === secret[p] && (left[p] = '', true));
  return [...word].map((c, p) => {
    if (exact[p]) return 2;
    const at = left.indexOf(c);
    return at < 0 ? 0 : (left[at] = '', 1);
  }).join('');
}

/* Слова от бота на всю партию. memo помнит, что в этом чате уже было */
function deal({ lang, size }, count, rnd, memo) {
  const used = new Set(memo[lang]), list = [];
  while (list.length < count) {
    const all = secrets(lang, size || pick(ANY, rnd));
    if (all.every(w => used.has(w))) for (const w of all) used.delete(w);
    const word = pick(all.filter(w => !used.has(w)), rnd);
    list.push(word); used.add(word);
  }
  memo[lang] = [...used].slice(-MEMORY);
  return list;
}

const guessers = s => range(s.on.length).filter(i => s.on[i] && i !== s.by);
const clock = (s, now, sec = s.opt.clock) => { s.until = sec && now + sec * 1e3; };
const setup = ({ clock }) => clock && Math.max(clock, SETUP);
/* Отвечает следующий по кругу */
function pass(s, now) {
  const list = guessers(s);
  s.t = list.find(i => i > s.t) ?? list[0];
  clock(s, now);
}
/* Новое слово. by — кто его загадывает, −1 — бот */
function open(s, now) {
  s.by = s.plan[s.k];
  Object.assign(s, { word: s.by < 0 ? s.list[s.k] : '', rows: [], tips: [], buf: s.on.map(() => ''), t: s.by < 0 ? s.k % s.on.length - 1 : s.by });
  if (s.word) pass(s, now); else clock(s, now, setup(s.opt));
}
/* Слово угадал игрок who или, если −1, никто. Доску этого слова движок оставит в чате: он возьмёт её из s.past */
function close(s, who, now) {
  const points = who < 0 ? 0 : s.opt.tries - s.rows.length + 1;
  if (who >= 0) s.score[who] += points;
  s.past = { k: s.k, word: s.word, rows: s.rows, who, points };
  s.said.push(s.word);
  // за всё слово ни одного ответа — значит, все разошлись
  if (++s.k < s.plan.length && s.rows.some(([w]) => w[0] !== LATE)) open(s, now); else stop(s);
}
function stop(s) { s.end = true; s.until = 0; }

/* Сложный режим: найденное обязательно использовать */
function strict(s, word, T) {
  const count = (w, ok) => range(w.length).filter(ok).length;
  for (const [w, m] of s.rows) for (const p of range(w.length)) if (m[p] === '2' && word[p] !== w[p]) return T.keep(p + 1, show(w[p]));
  for (const [w, m] of s.rows) for (const c of new Set(w))
    if (count(w, p => w[p] === c && m[p] > 0) > count(word, p => word[p] === c)) return T.use(show(c));
}

function guess(s, i, word, now) {
  const { opt } = s, T = SAY[opt.lang], n = s.word.length;
  if (word.length !== n) return { no: T.size(show(word), word.length, n) };
  if (s.rows.some(([w]) => w === word)) return { no: T.again(show(word)) };
  if (opt.dict && word !== s.word && !known(opt.lang, word)) return { no: T.unknown(show(word)) };
  const wrong = opt.hard && strict(s, word, T);
  if (wrong) return { no: wrong };
  const m = marks(word, s.word);
  s.rows.push([word, m]); s.buf[i] = '';
  if (word === s.word) close(s, i, now); else if (s.rows.length === opt.tries) close(s, -1, now); else pass(s, now);
  return { say: [...m].map(x => LAMP[x]).join('') };
}

/* Подсказка — строка с одной верной буквой. Она тратит попытку, но ход остаётся */
function tip(s, i, rnd) {
  const T = SAY[s.opt.lang], n = s.word.length, shut = range(n).filter(p => !s.rows.some(([, m]) => m[p] === '2'));
  const no = !s.opt.hint || s.tips.includes(i) ? T.tipOnce : s.rows.length + 1 >= s.opt.tries ? T.tipLast : shut.length < 2 ? T.tipOne : '';
  if (no) return { no };
  const at = pick(shut, rnd), one = (x, blank) => range(n).map(p => p === at ? x : blank).join('');
  s.tips.push(i); s.rows.push([one(s.word[at], ' '), one('2', '-')]);
  return { say: T.letter(at + 1, show(s.word[at])) };
}

/* Игрок загадал слово для остальных. Доску пришлём заново: новое сообщение их позовёт */
function hide(s, i, now) {
  const { opt } = s, T = SAY[opt.lang], word = s.buf[i], least = opt.size || ANY[0];
  if (word.length < least) return { no: T.few(least, word.length, !opt.size) };
  if (opt.dict && !known(opt.lang, word)) return { no: T.unknown(show(word)) };
  s.word = word; s.buf[i] = ''; pass(s, now);
  return { pop: T.mine(show(word)), fresh: true };
}

function verdict(s, name) {
  const T = SAY[s.opt.lang], { who, rows, points, word } = s.past;
  return who < 0 ? T.lost(show(word)) : T.won(name(who), rows.length, points);
}

export const wordle = {
  emoji: '🟩', title: 'Вордли', players: [2, 10], badges: CHIPS, free: /^(i|abc)$/, tune, usual,
  hint: '🟩 на месте, 🟦 есть, но не там, 🟥 такой буквы нет. Слово пишите ответом на доску. Угадали раньше — больше очков.',
  rules: `Угадайте слово. Варианты пишите <b>ответом на сообщение с доской</b>: 🟩 буква на своём месте, 🟦 есть в слове, но не там, 🟥 такой буквы нет. Чем раньше угадаете, тем больше очков. Побеждает тот, у кого их больше после всех слов.

Язык, длину слова, число попыток и остальное меняет кнопка «⚙️ Настроить». Чат запомнит ваш выбор.`,
  hy: {
    title: 'Վորդլի',
    hint: '🟩 իր տեղում է, 🟦 կա, բայց այլ տեղում, 🟥 չկա։ Բառը գրեք՝ պատասխանելով խաղադաշտին։ Շուտ գուշակեք՝ շատ միավոր։',
    rules: `Գուշակեք բառը։ Տարբերակները գրեք՝ <b>պատասխանելով խաղադաշտի հաղորդագրությանը</b>. 🟩 տառն իր տեղում է, 🟦 բառում կա, բայց այլ տեղում, 🟥 այդպիսի տառ չկա։ Որքան շուտ գուշակեք, այնքան շատ միավոր կստանաք։ Հաղթում է նա, ով բոլոր բառերից հետո ավելի շատ միավոր ունի։

ՈՒ-ն և ԵՎ-ը մեկական տառ են, ինչպես այբուբենում։

Լեզուն, բառի երկարությունը, փորձերի քանակը և մնացածը փոխեք «⚙️ Կարգավորել» կոճակով։ Չատը կհիշի ձեր ընտրությունը։`
  },

  start(n, rnd, now, memo, opt = usual) {
    const us = opt.who === 'us', plan = range(opt.rounds * (us ? n : 1)).map(k => us ? k % n : -1);
    const s = { opt: { ...opt }, plan, list: us ? [] : deal(opt, plan.length, rnd, memo), k: 0, said: [], on: Array(n).fill(true), score: Array(n).fill(0), past: null, end: false };
    open(s, now);
    return s;
  },
  turn: s => s.end ? [] : !s.word ? [s.by] : s.opt.race ? guessers(s) : [s.t],
  score: s => s.score,
  over: s => s.end ? byScore(s) : null,

  press(s, i, a, { rnd, now }) {
    const { opt } = s, T = SAY[opt.lang], hiding = !s.word, most = hiding ? opt.size || ANY.at(-1) : s.word.length;
    if (a === 'i') return { pop: i === s.by && !hiding ? T.mine(show(s.word)) : T.legend, peek: true };
    if (a === 'abc') { opt.keys = 1 - opt.keys; return { look: true }; }
    if (a === 'tip' && !hiding) return tip(s, i, rnd);
    if (a === 'ok') return hiding ? hide(s, i, now) : s.buf[i].length < most ? { no: T.few(most, s.buf[i].length) } : guess(s, i, s.buf[i], now);
    if (a === 'any' && hiding) {
      s.buf[i] = pick(secrets(opt.lang, opt.size || pick(ANY, rnd)), rnd);
      return { say: T.maybe(show(s.buf[i])), peek: true };
    }
    if (a === 'del') s.buf[i] = s.buf[i].slice(0, -1);
    else {
      const c = /^k\d{1,2}$/.test(a) && ABC[opt.lang][a.slice(1)];
      if (!c) return { no: T.press };
      if (s.buf[i].length === most) return { no: T.full(most) };
      s.buf[i] += c;
    }
    const say = [...s.buf[i]].map(show).concat(Array(hiding && !opt.size ? 0 : most - s.buf[i].length).fill('_')).join(' ') || '_';
    // загаданное видит только тот, кто набирает; чужую попытку по очереди видно всем
    return hiding || opt.race ? { say, peek: true } : { say, soft: say };
  },

  /* Ответ словом на доску. Всё, что на слово не похоже, — просто разговор */
  hear(s, i, text, { now }) {
    const { lang } = s.opt, T = SAY[lang], said = text.split(/\s+/).filter(x => /\p{L}/u.test(x)), ways = read(lang, said[0] || ''), mine = this.turn(s).includes(i);
    if (said.length !== 1 || i === s.by && s.word) return { skip: true };
    if (!s.word) return i === s.by && ways.length ? { no: T.loud } : { skip: true };
    if (!ways.length) return mine && /^\P{L}*\p{L}+\P{L}*$/u.test(said[0]) ? { no: T.alien } : { skip: true };
    const fit = ways.filter(w => w.length === s.word.length), word = fit.find(w => w === s.word || known(lang, w)) || fit[0] || ways[0];
    if (!mine) return fit.some(w => known(lang, w)) ? { early: true } : { skip: true };
    return guess(s, i, word, now);
  },

  /* Время вышло: попытка сгорает, а за того, кто не загадал, загадывает бот */
  tick(s, { rnd, now }) {
    if (!s.word) { s.word = pick(secrets(s.opt.lang, s.opt.size || pick(ANY, rnd)), rnd); pass(s, now); return { fresh: true }; }
    const n = s.word.length;
    s.rows.push([LATE.padEnd(n), '-'.repeat(n)]);
    if (!s.opt.race) s.buf[s.t] = '';
    if (s.rows.length === s.opt.tries) close(s, -1, now); else pass(s, now);
  },
  drop(s, i, { now }) {
    s.on[i] = false;
    s.plan = s.plan.filter((by, k) => by !== i || k < s.k + !!s.word);     // дальше за него никто не загадывает
    if (!s.word && s.by === i) { if (s.k < s.plan.length) open(s, now); else stop(s); } else if (s.word && s.t === i) pass(s, now);
  },

  view(s, name, done) {
    const { opt, rows } = s, T = SAY[opt.lang], n = s.word.length, all = s.plan.length, list = ws => ws.map(show).join(', ');
    if (done) return {
      text: [s.end && s.past ? verdict(s, name) : s.word && T.was(show(s.word)), s.said.length > 1 && T.words(list(s.said))].filter(Boolean).join('\n'),
      rows: (s.end && s.past ? s.past.rows : rows).map(paint)
    };
    const abc = [...ABC[opt.lang]], best = {};
    for (const [w, m] of rows) for (const p of range(n)) if (STYLE[m[p]]) best[w[p]] = Math.max(best[w[p]] || 0, m[p]);
    const keys = !n || opt.keys ? [...chunk(abc.map((c, k) => [show(c), `k${k}`, STYLE[best[c]]]), 8), [[T.del, 'del'], n ? [T.ok, 'ok', GREEN] : [T.any, 'any']]] : [];
    if (!n) return { text: [T.round(s.k + 1, all), T.from(name(s.by), opt.size), T.hurry(setup(opt))].filter(Boolean).join('\n'), ask: T.askSecret, rows: [...keys, [[T.set, 'ok', GREEN]]] };

    const tools = [[...opt.hint ? [[T.tip, 'tip']] : [], [T.abc(opt.keys), 'abc']]];
    // если все строки не помещаются, показываем последние, а прежние слова пишем текстом
    const fit = Math.min(opt.tries, Math.floor((SPACE - tools[0].length - keys.flat().length) / n)), from = Math.max(0, rows.length + 1 - fit);
    const typing = [(opt.race ? '' : s.buf[s.t]).padEnd(n), ''], none = abc.filter(c => best[c] === 0), earlier = rows.slice(0, from).filter(([, m]) => !m.includes('-'));
    return {
      text: [
        s.by < 0 ? T.made(n) : T.from(name(s.by), n),
        [T.round(s.k + 1, all), T.attempt(rows.length + 1, opt.tries), T.pace(opt.clock)].filter(Boolean).join(' · '),
        none.length && T.none(list(none)), earlier.length && T.above(list(earlier.map(([w]) => w)))
      ].filter(Boolean).join('\n'),
      ask: opt.keys ? T.askKeys(n) : T.ask(n),
      rows: [...range(fit).map(k => paint(rows[from + k] || (from + k === rows.length ? typing : [' '.repeat(n), '']))), ...keys, ...tools]
    };
  },
  /* Доска законченного слова */
  recap: (s, name) => ({ text: [SAY[s.opt.lang].round(s.past.k + 1, s.plan.length), verdict(s, name)].filter(Boolean).join('\n'), rows: s.past.rows.map(paint) }),

  about: opt => SAY[opt.lang].about(opt),
  label: (opt, key) => key === 'lang' ? opt.lang === 'ru' ? '🇷🇺 Русский' : '🇦🇲 Հայերեն' : SAY[opt.lang].opt[key](opt),
  /* Пульт настроек. Действие «номер=ключ» ставит значение, «=ключ» только называет его */
  panel(opt) {
    const T = SAY[opt.lang], line = (icon, key, text = String) => [[icon, `=${key}`], ...tune[key].map((v, k) => [text(v), `${k}=${key}`, v === opt[key] && BLUE])];
    const flip = key => [this.label(opt, key), `${1 - tune[key].indexOf(opt[key])}=${key}`];
    return {
      guide: T.guide,
      rows: [
        tune.lang.map((lang, k) => [this.label({ lang }, 'lang'), `${k}=lang`, lang === opt.lang && BLUE]),
        line('🔤', 'size', v => v ? `${v}` : '🎲'), line('🎯', 'tries'), line('🏁', 'rounds'), line('⏱', 'clock', T.tick),
        ...[['who', 'race'], ['dict', 'hint'], ['hard', 'keys']].map(row => row.map(flip))
      ]
    };
  }
};

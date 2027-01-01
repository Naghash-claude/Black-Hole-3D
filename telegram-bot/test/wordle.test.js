/* Вордли: раскраска, очередь, настройки, таймер и словари */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABC, read, show } from '../src/abc.js';
import { MODERN, SECRETS } from '../src/data/secrets.js';
import { SAY } from '../src/data/wordle.js';
import { marks, wordle as W } from '../src/games/wordle.js';
import { known, secrets } from '../src/lexicon.js';
import { TEXT } from '../src/text.js';
import { dice, fits } from './tools.js';

const name = i => `<b>${'АБВ'[i]}</b>`, LANGS = ['ru', 'hy'], SIZES = [3, 4, 5, 6, 7, 8];
/* Партия, где загаданные ботом слова известны */
function game(n, words, opt = {}) {
  const s = W.start(n, dice(3), 0, {}, { ...W.usual, rounds: words.length || 1, ...opt });
  if (words.length) { s.list = words; s.word = words[0]; }
  return s;
}
const ctx = (now = 0) => ({ now, rnd: dice(7) });
const say = (s, i, text, now) => W.hear(s, i, text, ctx(now)), press = (s, i, a, now) => W.press(s, i, a, ctx(now));
const type = (s, i, word) => { for (const c of word) assert.ok(!press(s, i, `k${ABC[s.opt.lang].indexOf(c)}`).no); };
const text = s => { const v = W.view(s, name, !!W.over(s)); return `${v.text}\n${v.ask || ''}`.replace(/<\/?b>/g, ''); };
const colors = s => W.view(s, name, !!W.over(s)).rows.map(r => r.map(([t, , c]) => t + ({ danger: '-', primary: '?', success: '+' }[c] || '')).join(' '));

test('буквы красятся как на образце, повторы — честно', () => {
  for (const [word, want] of [['шарик', '00200'], ['текст', '00000'], ['город', '12220'], ['порог', '22222'], ['ооооо', '02020'], ['гогот', '12020'], ['опора', '11110']])
    assert.equal(marks(word, 'порог'), want, word);
  const s = game(2, ['порог']);
  for (const [i, w] of ['шарик', 'текст', 'город'].entries()) say(s, i % 2, w);
  assert.deepEqual(colors(s).slice(0, 4), ['Ш- А- Р+ И- К-', 'Т- Е- К- С- Т-', 'Г? О+ Р+ О+ Д-', '         ']);
  assert.match(text(s), /Попытка 4 из 6\nНет в слове: А, Д, Е, И, К, С, Т, Ш\n/);
});

test('ходят по очереди, раньше угадал — больше очков, следующее слово начинает другой', () => {
  const s = game(3, ['порог', 'масло']);
  assert.deepEqual(W.turn(s), [0]);
  assert.equal(say(s, 0, 'шарик').say, '🟥🟥🟩🟥🟥');
  assert.deepEqual(W.turn(s), [1]);
  assert.ok(say(s, 0, 'город').early, 'слово хорошее, но ждём другого');
  assert.ok(say(s, 0, 'пфыва').skip);
  say(s, 1, 'Порог!');
  assert.deepEqual(s.score, [0, 5, 0]);
  const old = W.recap(s, name);
  assert.match(old.text, /Слово 1 из 2\n🎉 <b>Б<\/b> угадывает слово со 2-й попытки! \+5 очков/);
  assert.equal(old.rows.length, 2, 'пустые строки в законченной доске не нужны');
  s.past = null;
  assert.deepEqual(W.turn(s), [1], 'второе слово начинает второй игрок');
  for (const [i, w] of ['шарик', 'текст', 'город', 'порог', 'школа', 'книга'].entries()) { assert.equal(W.over(s), null); say(s, (i + 1) % 3, w); }
  assert.deepEqual(W.over(s), { win: [1] });
  assert.match(text(s), /Никто не угадал. Было загадано: МАСЛО\nСлова: ПОРОГ, МАСЛО/);
  assert.deepEqual(W.turn(s), []);
});

test('слово не подходит — понятно почему, попытка цела', () => {
  const s = game(2, ['порог']);
  for (const [w, why] of [['шар', /из 5 букв, а в слове ШАР их 3/], ['шарык', /Слова ШАРЫК нет в словаре/], ['hello', /русскими буквами/], ['բարեւ', /русскими буквами/]]) assert.match(say(s, 0, w).no, why);
  assert.deepEqual([s.rows.length, W.turn(s)], [0, [0]]);
  say(s, 0, 'шарик');
  assert.match(say(s, 1, 'ШАРИК').no, /уже было/);
  for (const chat of ['ага сейчас подумаю', '👍', '12345', '...', 'ха-ха-ха']) assert.ok(say(s, 1, chat).skip, chat);
  const free = game(2, ['порог'], { dict: 0 });
  assert.ok(say(free, 0, 'ъъъъъ').say, 'без словаря годятся любые буквы');
  // загаданное слово подходит, даже если словарь его не знает
  const odd = game(2, ['ъъъъь']);
  say(odd, 0, 'ъъъъь');
  assert.deepEqual(odd.score, [6, 0]);
});

test('по-армянски «ու» и «և» — по одной букве, писать их можно как привычно', () => {
  const s = game(2, ['uղեվարձ'], { lang: 'hy', size: 7 });
  assert.match(say(s, 0, 'ուղի').no, /ՈՒՂԻ բառում 3 տառ է։ ՈՒ-ն և ԵՎ-ը մեկական տառ են/);
  assert.match(say(s, 0, 'привет').no, /գրեք հայերեն տառերով/);
  assert.equal(say(s, 0, 'Ուղեվարձ').say, '🟩'.repeat(7), '«եվ» здесь две буквы');
  for (const way of ['արև', 'ԱՐԵՎ', 'արեւ', 'Արև։', '«արև»', 'ա՞րև']) {
    const t = game(2, ['արև'], { lang: 'hy', size: 3 });
    say(t, 0, way);
    assert.deepEqual(t.score, [6, 0], way);
  }
  const abc = W.view(game(2, ['uղի'], { lang: 'hy', size: 3, keys: 1 }), name, false).rows.flat().filter(k => /^k\d/.test(k[1])).map(k => k[0]);
  assert.deepEqual([abc.length, abc.filter(c => c.length > 1)], [39, ['ՈՒ', 'ԵՎ']], 'на клавиатуре весь алфавит');
  assert.deepEqual([read('hy', 'ւ'), read('hy', 'hello'), read('ru', 'արև'), read('ru', 'Ёлка'), read('ru', 'кот-кот')], [[], [], [], ['елка'], []]);
});

test('подсказка: одна буква ценой попытки, ход остаётся', () => {
  const s = game(2, ['порог'], { tries: 4 }), [, at, ch] = press(s, 0, 'tip').say.match(/^(\d)-я буква — (.)$/);
  assert.equal(show('порог')[at - 1], ch);
  assert.deepEqual([s.rows.length, W.turn(s)], [1, [0]]);
  assert.equal(colors(s)[0].trim(), `${ch}+`);
  assert.match(press(s, 0, 'tip').no, /уже взяли/);
  say(s, 0, 'школа');
  press(s, 1, 'tip');
  assert.equal(s.rows.length, 3);
  assert.match(press(game(2, ['порог'], { hint: 0 }), 0, 'tip').no, /./);
  const last = game(2, ['порог'], { tries: 4 });
  for (const [i, w] of ['школа', 'книга', 'масло'].entries()) say(last, i % 2, w);
  assert.match(press(last, 1, 'tip').no, /последней попытке/);
  const near = game(2, ['порог'], { dict: 0 });
  say(near, 0, 'пороа');
  assert.match(press(near, 1, 'tip').no, /одна буква/);
});

test('сложный режим: найденные буквы обязательны', () => {
  const s = game(2, ['порог'], { hard: 1 });
  say(s, 0, 'город');
  assert.match(say(s, 1, 'школа').no, /2-я буква — О/);
  assert.match(say(s, 1, 'короб').no, /должна быть буква Г/);
  assert.ok(say(s, 1, 'порог').say);
  assert.deepEqual(s.score, [0, 5]);
});

test('время вышло: попытка сгорает, а если молчат все, партия заканчивается', () => {
  const s = game(2, ['порог', 'масло', 'школа'], { clock: 30 });
  assert.equal(s.until, 30e3);
  W.tick(s, ctx(30e3));
  assert.deepEqual([W.turn(s), s.until, colors(s)[0].trim()], [[1], 60e3, '⏰']);
  say(s, 1, 'порог', 50e3);
  assert.deepEqual(s.score, [0, 5]);
  s.past = null;
  for (let k = 0; k < 6; k++) { assert.equal(W.over(s), null); W.tick(s, ctx(s.until)); }
  assert.deepEqual(W.over(s), { win: [1] }, 'за целое слово ни одного ответа — дальше не ждём');
  assert.equal(s.until, 0);
  assert.match(text(s), /Было загадано: МАСЛО/);
});

test('загадывают игроки: слово видит только хозяин', () => {
  const s = game(3, [], { who: 'us', rounds: 1 });
  assert.deepEqual([W.turn(s), s.plan], [[0], [0, 1, 2]]);
  assert.match(text(s), /Слово 1 из 3\n🤫 Загадывает А: 5 букв\nнаберите слово кнопками/);
  assert.match(say(s, 0, 'порог').no, /увидят все/);
  assert.ok(say(s, 1, 'порог').skip);
  type(s, 0, 'пор');
  assert.match(press(s, 0, 'ok').no, /Нужно 5 букв, а набрано 3/);
  press(s, 0, 'del');
  type(s, 0, 'рзь');
  assert.match(press(s, 0, 'k0').no, /Уже 5 букв/);
  assert.match(press(s, 0, 'ok').no, /Слова ПОРЗЬ нет в словаре/);
  assert.equal(s.word, '');
});

test('загадывают игроки: очередь, очки, вышедший больше не загадывает', () => {
  const s = game(3, [], { who: 'us', rounds: 1 }), secret = () => JSON.stringify(W.view(s, name, false));
  type(s, 0, 'порог');
  assert.ok(!secret().includes('ПОРОГ'));
  const r = press(s, 0, 'ok');
  assert.ok(r.fresh && /Вы загадали ПОРОГ/.test(r.pop));
  assert.ok(!secret().includes('ПОРОГ'), 'на доске слова нет');
  assert.match(press(s, 0, 'i').pop, /ПОРОГ/);
  assert.doesNotMatch(press(s, 1, 'i').pop, /ПОРОГ/);
  assert.deepEqual(W.turn(s), [1]);
  assert.ok(say(s, 0, 'порог').skip, 'хозяин слова не угадывает');
  say(s, 1, 'шарик');
  assert.deepEqual(W.turn(s), [2]);
  say(s, 2, 'город');
  assert.deepEqual(W.turn(s), [1], 'хозяина пропускаем');
  say(s, 1, 'порог');
  assert.deepEqual([s.score, W.turn(s), s.word], [[0, 4, 0], [1], ''], 'теперь загадывает второй');
  s.past = null;
  W.drop(s, 2, ctx());
  assert.deepEqual(s.plan, [0, 1]);
  W.drop(s, 1, ctx());
  assert.ok(W.over(s), 'загадывать больше некому');
});

test('загадывают игроки: любая длина, случайное слово, опоздавшего заменяет бот', () => {
  const s = game(2, [], { who: 'us', rounds: 1, size: 0, clock: 30, dict: 0 });
  assert.match(text(s), /от 4 до 8 букв\n⏱ 1 мин, потом слово загадает бот/);
  assert.equal(s.until, 60e3, 'на загадывание не меньше минуты');
  type(s, 0, 'кот');
  assert.match(press(s, 0, 'ok').no, /хотя бы 4 буквы, а набрано 3/);
  type(s, 0, 'ики');
  press(s, 0, 'ok');
  assert.deepEqual([s.word, W.turn(s)], ['котики', [1]]);
  for (let k = 0; k < 6; k++) say(s, 1, 'аааааа'.slice(k).padEnd(6, 'б'));
  s.past = null;
  assert.deepEqual([W.turn(s), s.score], [[1], [0, 0]]);
  assert.match(press(s, 1, 'any').say, /^[А-Я]{4,8}\. Подходит/);
  assert.ok(W.tick(s, ctx(s.until)).fresh, 'новая доска позовёт тех, кто угадывает');
  assert.deepEqual([W.turn(s), secrets('ru', s.word.length).includes(s.word)], [[0], true]);
});

test('кто быстрее: отвечает любой, набранное кнопками видит только он', () => {
  const s = game(3, ['порог'], { race: 1, keys: 1, clock: 60 });
  assert.deepEqual(W.turn(s), [0, 1, 2]);
  say(s, 2, 'шарик'); say(s, 2, 'текст');
  type(s, 0, 'горо'); type(s, 1, 'поро');
  const r = press(s, 1, `k${ABC.ru.indexOf('г')}`);
  assert.deepEqual([r.peek, r.say], [true, 'П О Р О Г']);
  assert.ok(!JSON.stringify(W.view(s, name, false)).includes('П О'));
  W.tick(s, ctx(60e3));
  assert.deepEqual(s.buf, ['горо', 'порог', ''], 'сгоревшая попытка чужие буквы не стирает');
  press(s, 1, 'ok');
  assert.deepEqual(s.score, [0, 3, 0]);
});

test('набор кнопками: буквы видны на доске и красятся, как в чате', () => {
  const s = game(2, ['порог']);
  assert.ok(!W.view(s, name, false).rows.flat().some(k => k[0] === 'Ё' || k[0] === 'Щ'), 'букв на доске нет, пока не попросят');
  assert.ok(press(s, 1, 'abc').look, 'показать буквы может любой игрок');
  type(s, 0, 'горо');
  assert.equal(colors(s)[0], 'Г О Р О  ');
  assert.match(press(s, 0, 'ok').no, /Нужно 5 букв, а набрано 4/);
  type(s, 0, 'д');
  assert.equal(press(s, 0, 'ok').say, '🟦🟩🟩🟩🟥');
  const abc = colors(s).slice(6).join(' ');
  assert.match(abc, /Г\?/); assert.match(abc, /О\+/); assert.match(abc, /Д-/); assert.match(abc, / Ж /);
  for (const bad of ['k32', 'k-1', 'k', 'k01x', 'any', 'zzz']) assert.ok(press(s, 1, bad).no, bad);
});

test('слова не повторяются, пока не кончатся', () => {
  const memo = {}, rnd = dice(11), seen = new Set(), total = secrets('hy', 3).length, games = Math.floor(total / 10);
  for (let k = 0; k < games; k++) for (const w of W.start(2, rnd, 0, memo, { ...W.usual, lang: 'hy', size: 3, rounds: 10 }).list) { assert.ok(!seen.has(w), w); seen.add(w); }
  for (let k = 0; k < 3; k++) assert.equal(W.start(2, rnd, 0, memo, { ...W.usual, lang: 'hy', size: 3, rounds: 10 }).list.length, 10);
  assert.ok(memo.hy.length <= 300);
  const sizes = new Set(Array.from({ length: 30 }, () => W.start(2, rnd, 0, memo, { ...W.usual, size: 0 }).list).flat().map(w => w.length));
  assert.deepEqual([...sizes].sort(), [4, 5, 6, 7, 8]);
});

test('любые настройки помещаются в сообщение, прежние слова не теряются', () => {
  for (const lang of LANGS) for (const size of SIZES) for (const keys of [0, 1]) for (const who of ['bot', 'us']) {
    const words = secrets(lang, size), s = game(2, who === 'bot' ? [words[0]] : [], { lang, size, keys, who, tries: 10 });
    if (who === 'us') { type(s, 0, words[0]); press(s, 0, 'ok'); }
    for (const w of words.slice(1, 10)) say(s, W.turn(s)[0], show(w));
    assert.equal(s.rows.length, 9);
    const v = W.view(s, name, false), flat = v.rows.flat();
    fits({ text: v.text, reply_markup: { inline_keyboard: v.rows.map(r => r.map(([text, a]) => ({ text, callback_data: `g:zzzzzz:${a}` }))) } });
    assert.ok(flat.length <= 96, `${lang} ${size}: ${flat.length}`);
    for (const w of words.slice(1, 10)) assert.ok(v.text.includes(show(w)) || v.rows.some(r => r.map(k => k[0]).join('') === show(w)), `${w} не видно`);
  }
});

test('пульт: листает и переключает, каждая кнопка понятна движку', () => {
  for (const lang of LANGS) for (const who of ['bot', 'us']) {
    const opt = { ...W.usual, lang, who }, { rows, guide } = W.panel(opt), acts = rows.flat().map(k => k[1]);
    fits({ text: guide, reply_markup: { inline_keyboard: rows.map(r => r.map(([text, a, style]) => ({ text, callback_data: `g:zzzzzz:_o${a}`, ...(style && { style }) }))) } });
    assert.deepEqual(new Set(acts.map(a => a.match(/^\d?=([a-z]+)$/)[1])), new Set(Object.keys(W.tune)), 'до каждой настройки можно дотянуться');
    for (const [key, all] of Object.entries(W.tune)) { assert.ok(all.includes(W.usual[key]) && all.length < 10, key); for (const k of all.keys()) assert.ok(acts.includes(`${k}=${key}`) || all[k] === opt[key], `${k}=${key}`); for (const v of all) fits({ text: `${W.label({ ...opt, [key]: v }, key)} ${W.about({ ...opt, [key]: v })}` }); }
  }
  assert.equal(W.about({ ...W.usual, rounds: 1, size: 4, clock: 120, race: 1, dict: 0, hint: 0, hard: 1, keys: 1 }),
    '🇷🇺 русский · 4 буквы · 6 попыток · 1 слово, загадывает бот · кто быстрее · 2 мин на ход · любые буквы · без подсказок · сложный режим · с клавиатурой');
});

test('тексты на двух языках: ничего не забыто, алфавиты не перемешаны', () => {
  const source = v => typeof v === 'object' ? Object.values(v).map(source).join('\n') : `${v}`;
  assert.deepEqual(Object.keys(SAY.hy), Object.keys(SAY.ru));
  assert.deepEqual(Object.keys(SAY.hy.opt), Object.keys(SAY.ru.opt));
  for (const k of Object.keys(SAY.ru)) assert.equal(typeof SAY.hy[k], typeof SAY.ru[k], k);
  for (const v of [SAY.hy, W.hy]) assert.doesNotMatch(source(v), /[а-яё]/i);
  assert.doesNotMatch(source(SAY.ru), /[ա-և]/);
  for (const lang of LANGS) {
    for (const k of ['tip', 'del', 'ok', 'set', 'any']) assert.ok([...SAY[lang][k]].length <= 16, SAY[lang][k]);
    for (const on of [true, false]) assert.ok([...SAY[lang].abc(on)].length <= 16);
    assert.ok(SAY[lang].legend.length <= 200);
    assert.ok((W[lang] || W).hint.length <= 120, lang);
  }
  // без перевода остались только вызовы и ничьи: в играх на компанию их не бывает
  const same = Object.keys(TEXT.ru).filter(k => TEXT.hy[k] === TEXT.ru[k]);
  assert.deepEqual(same.sort(), ['accept', 'agreed', 'dares', 'declined', 'duel', 'offer', 'offered', 'offers', 'refuse', 'seeks', 'two']);
  for (const [k, v] of Object.entries(TEXT.hy)) if (!same.includes(k)) assert.doesNotMatch(source(v), /[а-яё]/i, k);
});

test('словари: загадываем известное, принимаем все формы, выдуманное — нет', () => {
  for (const lang of LANGS) {
    const groups = SECRETS[lang].trim().split(/\s+/), all = SIZES.flatMap(n => secrets(lang, n));
    assert.equal(all.length, groups.length, 'все слова от 3 до 8 букв');
    assert.equal(new Set(all).size, all.length, 'без повторов');
    for (const n of SIZES) assert.ok(secrets(lang, n).length >= 150, `${lang} ${n}`);
    for (const w of [...all, ...MODERN[lang].trim().split(/\s+/).map(w => read(lang, w)[0])]) assert.ok([...w].every(c => ABC[lang].includes(c)) && known(lang, w), w);
  }
  for (const w of ['шарик', 'текст', 'город', 'порог', 'мушка', 'кошками', 'бежал', 'красивой', 'поем', 'еж']) assert.equal(known('ru', w), w.length > 2, w);
  for (const w of ['арбуу', 'шарык', 'ыыы', 'zzz', '', 'москва']) assert.ok(!known('ru', w), w);
  for (const w of ['տուն', 'տանը', 'տներ', 'գիրք', 'գրքեր', 'խոսում', 'կգնամ', 'չգիտեմ', 'բալ', 'արև', 'երեխաներ']) assert.ok(read('hy', w).some(x => known('hy', x)), w);
  for (const w of ['տոոն', 'գգգգ', 'բժշկ', 'ղխծկ', 'բառառառ']) assert.ok(!read('hy', w).some(x => known('hy', x)), w);
});

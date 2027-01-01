/* Вордли в чате: настройки, ответы словами, законченные доски и армянский язык */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { show } from '../src/abc.js';
import { secrets } from '../src/lexicon.js';
import { ANN, BOB, DAN, KIM, World } from './world.js';

const MIN = 60e3, labels = m => m.reply_markup?.inline_keyboard.flat().map(k => k.text) || [];
const words = (m, n = 5) => m.reply_markup.inline_keyboard.filter(r => r.length === n).map(r => r.map(k => k.text).join('')).filter(x => x.trim());

class Chat extends World {
  /* Ответить на сообщение бота словом */
  reply(from, text, m = this.last(), extra) { return this.say(from, text, { reply_to_message: { message_id: m.message_id, from: { id: 1, is_bot: true } }, ...extra }); }
  /* Начать игру с известными словами */
  async words(list, opt = {}, people = [ANN, BOB]) {
    this.room.set('opt:wordle', { rounds: list.length, size: list[0].length, ...opt });
    const order = await this.play('wordle', ...people), g = this.game();
    Object.assign(g.s, { list, word: list[0] });
    this.room.save(g);
    return order;
  }
}

test('слова пишут ответом на доску, законченная доска остаётся, следующее слово — новым сообщением', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог', 'масло']), first = w.last();
  assert.match(w.text(), new RegExp(`🟩 Вордли[^]*Вам загадали слово: 5 букв\\nСлово 1 из 2 · Попытка 1 из 6\\n\\n👉 Ход: ${a.first_name} — ответьте на это сообщение словом из 5 букв`));
  await w.reply(a, 'шарик');
  assert.deepEqual(words(first), ['ШАРИК']);
  assert.match(w.text(first), new RegExp(`Попытка 2 из 6\\nНет в слове: А, И, К, Ш\\n\\n👉 Ход: ${b.first_name}`));
  await w.reply(b, 'Порог!', first);
  assert.match(w.text(first), new RegExp(`^🟩 Вордли\\n\\nСлово 1 из 2\\n🎉 ${b.first_name} угадывает слово со 2-й попытки! \\+5 очков$`));
  assert.deepEqual(words(first), ['ШАРИК', 'ПОРОГ']);
  assert.ok(!labels(first).includes('🏳️'), 'на законченной доске нет кнопок партии');
  const next = w.last();
  assert.notEqual(next, first);
  assert.match(w.text(next), new RegExp(`${b.first_name} — 5[^]*Слово 2 из 2 · Попытка 1 из 6[^]*Ход: ${b.first_name}`));
  await w.reply(b, 'масло', first);
  assert.match(w.text(next), new RegExp(`🎉 ${b.first_name} угадывает слово с 1-й попытки! \\+6 очков\\nСлова: ПОРОГ, МАСЛО\\n\\n🏆 Победа: ${b.first_name}$`), 'ответ на прежнюю доску тоже считается');
  assert.equal(w.msgs.size, 2);
  await w.say(ANN, '/top');
  assert.match(w.text(), new RegExp(`🥇 ${b.first_name}: 1 победа`));
});

test('слово не подошло: бот отвечает, почему, и убирает за собой', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог']), board = w.last();
  await w.reply(a, 'шарык', board);
  const note = w.last();
  assert.match(w.text(note), /Слова ШАРЫК нет в словаре/);
  assert.deepEqual(note.reply_parameters, { message_id: w.mid - 1, allow_sending_without_reply: true });
  await w.reply(a, 'шар', board);
  assert.ok(!w.msgs.has(note.message_id), 'заметка всегда одна');
  assert.match(w.text(), /а в слове ШАР их 3/);
  await w.reply(b, 'город', board);
  assert.match(w.text(), new RegExp(`Сейчас ждём: ${a.first_name}`));
  await w.reply(a, 'город', w.last());
  assert.deepEqual([w.msgs.size, words(w.game().mid === board.message_id ? board : w.last())], [w.game().stub ? 2 : 1, ['ГОРОД']], 'ответ на заметку — тоже ход, сама она исчезла');
});

test('посторонние, болтовня и ответы другим сообщениям игре не мешают', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог']), board = w.last(), calls = w.calls.length;
  await w.reply(KIM, 'порог', board);
  await w.reply(a, 'сейчас подумаю', board); await w.reply(a, '🤔', board); await w.reply(a, undefined, board);
  await w.reply(b, 'ладно', board, { text: 'ну ок' });
  await w.say(a, 'порог');
  await w.say(a, 'порог', { reply_to_message: { message_id: 5, from: BOB } });
  assert.equal(w.calls.length, calls, 'ни одного лишнего запроса');
  assert.equal(w.game().s.rows.length, 0);
  // анонимный админ: Telegram не говорит, кто это
  await w.reply({ id: 1087968824, first_name: 'Group', is_bot: true }, 'порог', board, { sender_chat: w.chat });
  assert.match(w.text(), /от имени группы/);
  assert.equal(w.game().s.rows.length, 0);
});

test('доска уехала вверх — присылаем вниз, на старом месте одна короткая заметка', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог']), first = w.last();
  await w.say(KIM, 'привет'); await w.say(KIM, 'как дела'); await w.say(KIM, 'что делаете');
  await w.reply(a, 'шарик', first);
  const second = w.last();
  assert.notEqual(second, first);
  assert.equal(w.text(first), 'Партия продолжается ниже ⬇️');
  assert.deepEqual([labels(first), words(second)], [[], ['ШАРИК']]);
  await w.reply(b, 'текст', first);
  assert.deepEqual(words(second), ['ШАРИК', 'ТЕКСТ'], 'ответ на старое место принят');
  for (const _ of 'абв') await w.say(KIM, 'ещё');
  await w.reply(a, 'город', second);
  assert.ok(!w.msgs.has(first.message_id), 'прежняя заметка убрана');
  assert.equal(w.text(second), 'Партия продолжается ниже ⬇️');
  const third = w.last();
  await w.reply(b, 'порог', third);
  assert.deepEqual([w.msgs.size, w.game().status], [1, 'over'], 'после партии остаётся только её доска');
  assert.deepEqual(words(third), ['ШАРИК', 'ТЕКСТ', 'ГОРОД', 'ПОРОГ']);
});

test('настройки: меняют вступившие, чат их помнит, реванш идёт с ними же', async () => {
  const w = new Chat();
  await w.say(ANN, '/wordle');
  assert.match(w.text(), /⚙️ 🇷🇺 русский · 5 букв · 6 попыток · 3 слова, загадывает бот · по очереди/);
  assert.match(await w.press(BOB, '⚙️ Настроить'), /Сначала вступите/);
  assert.match(await w.press(BOB, '🇦🇲 Հայերեն'), /Сначала вступите/);
  await w.press(BOB, '_join');
  await w.press(BOB, '⚙️ Настроить');
  assert.match(w.text(), /Загадываем сами: каждый по кругу/);
  assert.ok(!labels(w.last()).includes('✖️ Отменить'));
  const chosen = () => w.last().reply_markup.inline_keyboard.flat().filter(k => k.style === 'primary').map(k => k.text);
  assert.deepEqual(chosen(), ['🙋 Играть', '🇷🇺 Русский', '5', '6', '3', '∞'], 'выбранное видно сразу');
  const edits = w.last().edits;
  assert.equal(await w.press(KIM, '🔤'), '🔤 Длина слова: 5 букв');
  assert.equal(await w.press(ANN, '_o2=size'), '🔤 Длина слова: 5 букв');
  assert.equal(w.last().edits, edits, 'ничего не поменялось — доску не трогаем');
  assert.match(await w.press(KIM, '_o3=size'), /Сначала вступите/);
  assert.equal(await w.press(BOB, '🎲'), '🔤 Длина слова: каждый раз разная');
  assert.equal(await w.press(ANN, '_o1=tries'), '🎯 Попыток на слово: 5');
  assert.equal(await w.press(ANN, '5м'), '⏱ Время на ход: 5 мин');
  assert.equal(await w.press(ANN, '_o0=rounds'), '🏁 Слов: 1');
  assert.equal(await w.press(ANN, '🔄 По очереди'), '⚡ Кто быстрее');
  assert.equal(await w.press(ANN, '✅ Подсказки'), '⬜️ Подсказки');
  assert.deepEqual(chosen().slice(2), ['🎲', '5', '1', '5м']);
  for (const bad of ['_o', '_o9=size', '_o1=nope', '_o1=constructor', '_o=', '_ox', '_o1=size=1', '_o-1=size']) await w.send(ANN, `g:${w.game().id}:${bad}`);
  await w.press(ANN, '✔️ Готово');
  assert.match(w.text(), /⚙️ 🇷🇺 русский · от 4 до 8 букв · 5 попыток · 1 слово, загадывает бот · кто быстрее · 5 мин на ход · без подсказок\n/);
  const want = { ...w.game().opt };
  await w.press(ANN, '▶️ Начать (2 игрока)');
  assert.ok(!labels(w.last()).some(t => t.includes('Подсказка')));
  assert.match(await w.send(ANN, `g:${w.game().id}:_o3=size`), /уже идёт/);
  await w.press(ANN, '⌨️ Клавиатура');
  const g = w.game();
  await w.reply(BOB, show(g.s.word));
  assert.match(w.text(), /🏆 Победа: Боря/);
  await w.press(ANN, '🔁 Реванш');
  assert.deepEqual(w.game().s.opt, { ...want, keys: 1 }, 'буквы на доске остаются, раз их включили');
  await w.say(KIM, '/wordle');
  assert.deepEqual(w.game().opt, want, 'новая игра — с настройками, которые выбрал чат');
  // негодное значение из базы заменяется обычным
  w.room.set('opt:wordle', { size: 99, lang: 'xx', tries: 8 });
  await w.say(KIM, '/wordle');
  assert.deepEqual([w.game().opt.size, w.game().opt.lang, w.game().opt.tries], [5, 'ru', 8]);
});

test('по-армянски — всё: сбор, настройки, партия, заметки, реванш', async () => {
  const w = new Chat(), armenian = m => assert.doesNotMatch(w.text(m).replace(/Аня|Боря|Ким|ТЕЛЕ/g, ''), /[а-яё]/i), people = { Аня: ANN, Боря: BOB };
  await w.say(ANN, '/wordle');
  await w.press(ANN, '🇦🇲 Հայերեն');
  assert.match(w.text(), /🟩 Վորդլի\n\n1\. Аня[^]*⚙️ 🇦🇲 հայերեն · 5 տառ · 6 փորձ · 3 բառ/);
  armenian();
  assert.deepEqual(labels(w.last()).filter(t => /[а-яё]/i.test(t)), ['🇷🇺 Русский']);
  await w.press(ANN, '⚙️ Կարգավորել'); armenian();
  await w.press(ANN, '✔️ Պատրաստ է');
  await w.press(BOB, '🙋 Խաղալ');
  await w.press(BOB, '▶️ Սկսել (2 խաղացող)');
  armenian();
  const g = w.game(), board = () => w.msgs.get(g.mid), turn = () => people[w.text(board()).match(/Հերթը՝ (\S+)/)[1]];
  await w.reply(turn(), 'привет', board());
  assert.match(w.text(), /գրեք հայերեն տառերով/); armenian();
  await w.reply(turn(), show(secrets('hy', 5).find(x => x !== g.s.word)), board());
  assert.match(w.text(board()), /Բառ 1\/3 · Փորձ 2\/6/); armenian(board());
  const first = board();
  await w.reply(turn(), show(g.s.word), first);
  assert.match(w.text(first), /բառը գուշակված է 2-րդ փորձից։ \+5 միավոր/); armenian(first);
  for (let k = 0; k < 2; k++) await w.reply(turn(), show(g.s.word), board());
  assert.match(w.text(), /Բառերը՝ [^]*(🏆 Հաղթանակ՝ |🤝 Ոչ-ոքի)/); armenian();
  await w.press(ANN, '🔁 Ռևանշ'); armenian();
  assert.match(await w.press(ANN, '❓'), /կանչել մրցակցին$/);
  assert.match(await w.press(KIM, 'i'), /Դուք այս խաղի մեջ չեք/);
});

test('загадывают игроки: слово набрано — новая доска зовёт угадывать, старая исчезает', async () => {
  const w = new Chat();
  w.room.set('opt:wordle', { who: 'us', rounds: 1 });
  const [a, b] = await w.play('wordle', ANN, BOB), setup = w.last();
  assert.match(w.text(), new RegExp(`Загадывает ${a.first_name}: 5 букв\\n\\n👉 Ход: ${a.first_name} — наберите слово кнопками`));
  const edits = setup.edits;
  for (const c of 'ПОРОГ') await w.press(a, c);
  assert.equal(setup.edits, edits, 'набор никому не виден');
  assert.match(await w.press(b, 'П'), new RegExp(`Сейчас ждём: ${a.first_name}`));
  assert.match(await w.press(a, '✅ Загадать'), /Вы загадали ПОРОГ/);
  assert.ok(!w.msgs.has(setup.message_id));
  assert.match(w.last().text, new RegExp(`tg://user\\?id=${b.id}`));
  await w.reply(a, 'порог');
  assert.equal(w.game().s.rows.length, 0);
  await w.reply(b, 'город'); await w.reply(b, 'порог');
  assert.match(w.text(), new RegExp(`Загадывает ${b.first_name}[^]*Ход: ${b.first_name}`));
  await w.press(b, '🎲 Случайное'); await w.press(b, '✅ Загадать');
  await w.reply(a, show(w.game().s.word));
  assert.match(w.text(), new RegExp(`${a.first_name} — 6[^]*Победа: ${a.first_name}`));
});

test('на время: попытка сгорает сама, все молчат — партия закрывается без ничьей победы', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог', 'масло'], { clock: 30 });
  await w.wait(31e3);
  assert.match(w.text(), new RegExp(`Попытка 2 из 6 · ⏱ 30 с на ход[^]*Ход: ${b.first_name}`));
  assert.ok(labels(w.last()).includes('⏰'));
  await w.reply(b, 'порог');
  await w.wait(4 * MIN);
  assert.match(w.text(), new RegExp(`Было загадано: МАСЛО[^]*Победа: ${b.first_name}`));
  assert.equal(w.ring, w.now - (w.now - w.game().overAt) + 7 * 24 * 60 * MIN, 'таймер партии больше не звенит');
  // без лимита времени работает общее правило: через 15 минут можно закончить без соперника
  const [c, d] = await w.words(['порог']);
  await w.reply(c, 'шарик'); await w.reply(d, 'текст'); await w.reply(c, 'город');
  await w.wait(16 * MIN);
  await w.press(c, k => k.text.startsWith('⏰'));
  assert.match(w.text(), /соперник не отвечает/);
  assert.match(w.text(), /Было загадано: ПОРОГ/);
});

test('Telegram просит паузу: слово принято, новая доска придёт сама', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог', 'масло']), first = w.last(), log = console.error;
  console.error = () => {};
  w.fail = method => method !== 'answerCallbackQuery' && { error_code: 429, description: 'Too Many Requests: retry after 9', parameters: { retry_after: 9 } };
  await w.reply(a, 'порог', first);
  assert.equal(w.msgs.size, 1);
  const calls = w.calls.length;
  await w.reply(b, 'масло', first); await w.reply(b, 'маслоо', first);
  assert.equal(w.calls.length, calls, 'пока просят ждать, не стучимся');
  assert.match(await w.press(b, 'tip', first), /сейчас продолжим/);
  w.fail = null;
  await w.wait(10e3);
  console.error = log;
  assert.match(w.text(first), /угадывает слово с 1-й попытки/);
  assert.match(w.text(), /Слово 2 из 2 · Попытка 1 из 6/);
  assert.equal(w.game().s.rows.length, 0, 'поздний ответ на законченное слово не стал попыткой');
});

test('законченную доску удалили или она не правится — игра идёт дальше', async () => {
  const w = new Chat(), [a, b] = await w.words(['порог', 'масло', 'школа']), first = w.last();
  w.msgs.delete(first.message_id);
  await w.reply(a, 'порог', first);
  assert.match(w.text(), /Слово 2 из 3/);
  w.msgs.delete(w.last().message_id);
  await w.reply(b, 'шарик', { message_id: w.game().mid });
  assert.deepEqual(words(w.last()), ['ШАРИК'], 'удалили текущую — прислал новую');
});

test('перезапуск посреди слова и две партии сразу: ответы попадают куда надо', async () => {
  const w = new Chat(), [a] = await w.words(['порог']), one = w.game().id;
  const [c] = await w.words(['текст'], {}, [KIM, DAN]), two = w.game().id, board = id => w.msgs.get(w.room.game(id).mid);
  const at = [one, two].map(board);
  w.start();
  await w.reply(a, 'шарик', at[0]); await w.reply(c, 'город', at[1]);
  w.start();
  assert.deepEqual([one, two].map(id => words(board(id))), [['ШАРИК'], ['ГОРОД']]);
  await w.reply(a, 'школа', board(two));
  assert.deepEqual(words(board(two)), ['ГОРОД'], 'игрок другой партии здесь посторонний');
});

test('группа стала супергруппой: слово, настройки и память о словах переезжают', async () => {
  const w = new Chat({ id: -5, type: 'group' }), [a, b] = await w.words(['порог'], { tries: 8 });
  await w.reply(a, 'шарик');
  const n = new Chat({ id: -100777 });
  await n.room.restore(-100777, structuredClone(w.room.dump()));
  assert.deepEqual(words(n.last()), ['ШАРИК']);
  await n.reply(b, 'порог');
  assert.match(n.text(), new RegExp(`Победа: ${b.first_name}`));
  await n.say(ANN, '/wordle');
  assert.equal(n.game().opt.tries, 8);
  assert.ok(n.room.get('memo:wordle').ru.length);
});

test('на десятерых: вышедшие не мешают, доска и список помещаются', async () => {
  const w = new Chat(), people = Array.from({ length: 10 }, (_, i) => ({ id: 8e9 + i, first_name: `Игрок-${i + 1}` }));
  const order = await w.words(['порог', 'масло'], { race: 1, keys: 1 }, people);
  for (const p of order.slice(3)) for (const _ of [1, 2]) await w.press(p, '🏳️');
  assert.equal(w.game().status, 'play');
  await w.reply(order[2], 'шарик');
  await w.reply(order[1], 'порог');
  assert.match(w.text(), /Слово 2 из 2/);
  await w.reply(order[1], 'масло');
  assert.match(w.text(), new RegExp(`Победа: ${order[1].first_name}$`));
});

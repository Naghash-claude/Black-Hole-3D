/* Движок чата: меню, сбор игроков, ходы, таймеры, рейтинг и сбои Telegram */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../src/games/index.js';
import { range } from '../src/games/kit.js';
import { TIME } from '../src/room.js';
import { ANN, BOB, DAN, KIM, World } from './world.js';

const MIN = 60e3, labels = m => m.reply_markup.inline_keyboard.flat().map(k => k.text);

test('меню → сбор → партия → победа → рейтинг → реванш', async () => {
  const w = new World();
  await w.say(ANN, '/games@DuoTestBot');
  assert.match(w.text(), /Во что играем/);
  const menu = w.last();
  await w.press(ANN, '❌ Крестики-нолики');
  assert.equal(w.last(), menu, 'сбор идёт в том же сообщении');
  assert.match(w.text(), /Аня ищет соперника/);
  assert.match(await w.press(ANN, '🙋 Играть'), /ждём/);
  await w.press(BOB, '🙋 Играть');
  const [a, b] = w.game().players.map(p => [ANN, BOB].find(u => u.id === p.id));
  assert.match(w.text(), new RegExp(`👉 Ход: ${a.first_name}`));
  assert.match(await w.press(b, 0), new RegExp(`ждём: ${a.first_name}`));
  assert.match(await w.press(KIM, 0), /не в этой партии/);
  for (const [who, at] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]]) await w.press(who, at);
  assert.match(w.text(), new RegExp(`🏆 Победа: ${a.first_name}`));
  assert.match(await w.press(a, 5), /окончена/);

  await w.press(b, '🔁 Реванш');
  assert.notEqual(w.last(), menu);
  assert.equal(w.game().players[0].id, b.id, 'в реванше первым ходит другой');
  assert.match(await w.press(a, '🔁 Реванш', menu), /уже идёт/);
  for (const [who, at] of [[b, 0], [a, 3], [b, 1], [a, 4], [b, 2]]) await w.press(who, at);
  assert.match(w.text(), /Личный счёт: .* 1 : 1/);

  await w.say(KIM, '/top');
  assert.match(w.text(), /🥇 (Аня|Боря): 1 победа, 1 поражение/);
  assert.match(w.text(), /Личные встречи\n(Аня 1 : 1 Боря|Боря 1 : 1 Аня)/);
});

test('команда игры ответом на сообщение — личный вызов', async () => {
  const w = new World();
  await w.say(ANN, '/chess', { reply_to_message: { from: BOB } });
  assert.match(w.text(), /Аня вызывает на партию: Боря/);
  assert.match(await w.press(KIM, '⚔️ Принять вызов'), /для игрока Боря/);
  await w.press(BOB, '⚔️ Принять вызов');
  assert.equal(w.game().status, 'play');
  await w.say(ANN, '/chess', { reply_to_message: { from: BOB } });
  await w.press(BOB, '✖️ Отказаться');
  assert.match(w.text(), /Боря не принимает вызов/);
  // ответ боту или самому себе — обычный сбор
  await w.say(ANN, '/chess', { reply_to_message: { from: { ...BOB, is_bot: true } } });
  assert.match(w.text(), /ищет соперника/);
});

test('игра на компанию: вступают, выходят, начинают кнопкой', async () => {
  const w = new World();
  await w.say(ANN, '/dots');
  assert.ok(!labels(w.last()).some(t => t.includes('Начать')));
  await w.press(BOB, '_join'); await w.press(KIM, '_join'); await w.press(KIM, '_off');
  assert.match(w.text(), /1\. Аня\n2\. Боря\n/);
  assert.match(await w.press(KIM, '▶️ Начать (2 игрока)'), /Сначала вступите/);
  await w.press(DAN, '_join');
  await w.press(BOB, '▶️ Начать (3 игрока)');
  assert.equal(w.game().s.on.length, 3);
  assert.match(await w.send(KIM, `g:${w.game().id}:_join`), /уже идёт/);
  // один вышел — двое продолжают, вышли двое — остался победитель
  const [a, b, c] = w.game().players;
  assert.match(await w.press(a.id === ANN.id ? ANN : a, '🏳️'), /ещё раз/);
  await w.press({ id: a.id, first_name: a.name }, '🏳️');
  assert.match(w.text(), /🏳️ /);
  await w.press({ id: b.id, first_name: b.name }, 1);
  await w.press({ id: c.id, first_name: c.name }, 3);
  for (const _ of [1, 2]) await w.press({ id: b.id, first_name: b.name }, '🏳️');
  assert.match(w.text(), new RegExp(`🏆 Победа: ${c.name}`));
});

test('в каждую игру садится полный стол, у каждой есть подсказка', async () => {
  for (const [kind, { players: [, max], hint }] of Object.entries(GAMES)) {
    const w = new World(), people = range(max).map(i => ({ id: 8e9 + i, first_name: `Игрок-${i + 1}` }));
    await w.play(kind, ...people);
    for (const p of people) assert.ok(w.text().includes(p.first_name), `${kind}: нет в списке ${p.first_name}`);
    const help = await w.press(people[0], '❓');
    assert.ok(help.startsWith(hint) && help.endsWith('соперника'), `${kind}: подсказка обрезана`);
  }
});

test('сдача до первого хода не портит рейтинг, после — поражение', async () => {
  const w = new World();
  let [a, b] = await w.play('ttt', ANN, BOB);
  await w.press(b, '🏳️');
  await w.wait(11e3);
  assert.match(await w.press(b, '🏳️'), /ещё раз/, 'через десять секунд нужно подтвердить заново');
  await w.press(b, '🏳️');
  assert.match(w.text(), /Партия отменена/);
  await w.say(ANN, '/top');
  assert.match(w.text(), /Пока пусто/);
  [a, b] = await w.play('ttt', ANN, BOB);
  await w.press(a, 0); await w.press(b, 1);
  await w.press(b, '🏳️'); await w.press(b, '🏳️');
  assert.match(w.text(), new RegExp(`Победа: ${a.first_name} \\(${b.first_name} сдаётся\\)`));
});

test('ничья по согласию: предложил, ход соперника отменяет, согласие заканчивает', async () => {
  const w = new World(), [a, b] = await w.play('checkers', ANN, BOB);
  const first = async (p, from, to) => { await w.press(p, from); await w.press(p, to); };
  await w.press(a, '🤝');
  assert.match(w.text(), /предлагает ничью/);
  assert.match(await w.press(a, '🤝'), /уже предложена/);
  await first(a, 42, 33);
  assert.match(w.text(), /предлагает ничью/, 'свой ход предложение не отменяет');
  await first(b, 17, 24);
  assert.doesNotMatch(w.text(), /предлагает ничью/);
  await w.press(b, '🤝'); await w.press(a, '🤝');
  assert.match(w.text(), /🤝 Ничья \(по согласию\)/);
});

test('соперник молчит: через 15 минут партию можно забрать', async () => {
  const w = new World(), [a, b] = await w.play('ttt', ANN, BOB);
  await w.press(a, 0); await w.press(b, 1); await w.press(a, 2);
  await w.wait(14 * MIN);
  assert.ok(!labels(w.last()).some(t => t.startsWith('⏰')));
  await w.wait(2 * MIN);
  assert.match(await w.press(b, k => k.text.startsWith('⏰')), /ждём как раз вас/);
  await w.press(a, k => k.text.startsWith('⏰'));
  assert.match(w.text(), new RegExp(`Победа: ${a.first_name} \\(соперник не отвечает\\)`));
  // ход снимает кнопку
  const [c, d] = await w.play('ttt', ANN, BOB);
  await w.press(c, 0); await w.wait(16 * MIN);
  await w.press(d, 1);
  assert.ok(!labels(w.last()).some(t => t.startsWith('⏰')));
});

test('сбор закрывается через сутки, брошенная партия через три дня, старое забывается', async () => {
  const w = new World();
  await w.say(ANN, '/ttt');
  await w.wait(TIME.lobby + MIN);
  assert.match(w.text(), /За сутки никто не присоединился/);
  const [a] = await w.play('ttt', ANN, BOB);
  await w.press(a, 0);
  await w.wait(TIME.idle + MIN);
  assert.match(w.text(), /Три дня без ходов/);
  const m = w.last();
  await w.wait(TIME.keep + MIN);
  assert.match(await w.press(a, '🔁 Реванш', m), /уже закрыта/);
  assert.equal(w.room.rows('SELECT COUNT(*) AS n FROM games')[0].n, 0);
  assert.equal(w.ring, null, 'партий нет — будильник не нужен');
});

test('перезапуск посреди партии ничего не теряет', async () => {
  const w = new World(), [a, b] = await w.play('five', ANN, BOB);
  await w.press(a, 0); w.start(); await w.press(b, 10); w.start(); await w.press(a, 1);
  assert.deepEqual([0, 1, 10].map(x => w.game().s.b[x]), [1, 1, 2]);
  assert.match(w.text(), new RegExp(`Ход: ${b.first_name}`));
});

test('Telegram просит подождать: ход принят, доска догоняет сама', async () => {
  const w = new World(), [a, b] = await w.play('ttt', ANN, BOB), m = w.last();
  w.fail = method => method === 'editMessageText' && { error_code: 429, description: 'Too Many Requests: retry after 7', parameters: { retry_after: 7 } };
  await w.press(a, 0);
  assert.equal(m.edits, 1, 'правка ещё не дошла');
  const n = w.count('editMessageText');
  assert.match(await w.press(b, 4), /Принято! .* через 8 с/);
  assert.equal(w.count('editMessageText'), n, 'пока просят ждать, не стучимся');
  w.fail = null;
  await w.wait(6e3); assert.equal(m.edits, 1);
  await w.wait(3e3); assert.equal(m.edits, 2, 'оба хода уместились в одну правку');
  assert.equal(labels(m).filter(t => '❌⭕'.includes(t)).length, 2);
  assert.ok(w.ring > w.now + MIN);
});

test('связь пропала: правка повторяется, но не вечно', async () => {
  const w = new World(), [a] = await w.play('ttt', ANN, BOB), log = console.error;
  w.fail = method => method === 'editMessageText' && { error_code: 502, description: 'Bad Gateway' };
  console.error = () => {};
  await w.press(a, 0);
  await w.wait(10 * MIN);
  console.error = log;
  assert.equal(w.count('editMessageText'), 1 + 6);
});

test('пока правка в пути, новые ходы копятся и уходят вместе', async () => {
  const w = new World(), [a, b] = await w.play('ttt', ANN, BOB), m = w.last();
  let open;
  w.gate = new Promise(r => { open = r; });
  const moves = [[a, 0], [b, 1], [a, 2], [b, 3], [a, 4], [b, 5]].map(([p, x]) => w.press(p, x));
  await new Promise(r => setTimeout(r, 5));
  open(); w.gate = null;
  await Promise.all(moves);
  assert.equal(labels(m).filter(t => '❌⭕'.includes(t)).length, 6);
  assert.ok(m.edits <= 3, `правок ${m.edits}`);
});

test('доску удалили — бот присылает новую', async () => {
  const w = new World(), [a, b] = await w.play('ttt', ANN, BOB), m = w.last();
  w.msgs.delete(m.message_id);
  await w.press(a, 0, m);
  assert.notEqual(w.last(), m);
  await w.press(b, 4);
  assert.equal(labels(w.last()).filter(t => '❌⭕'.includes(t)).length, 2);
});

test('🔔 поднимает доску вниз и зовёт соперника, но не чаще раза в полминуты', async () => {
  const w = new World(), [a, b] = await w.play('ttt', ANN, BOB), m = w.last();
  await w.press(a, 0);
  await w.press(a, '🔔');
  assert.ok(!w.msgs.has(m.message_id) && w.last().message_id > m.message_id);
  assert.match(w.last().text, new RegExp(`tg://user\\?id=${b.id}`));
  assert.match(await w.press(a, '🔔'), /раз в полминуты/);
  await w.press(b, 4);
  assert.equal(labels(w.last()).filter(t => '❌⭕'.includes(t)).length, 2);
});

test('много правок подряд: подсветку пропускаем, ходы рисуем', async () => {
  const w = new World(), [a] = await w.play('chess', ANN, BOB), m = w.last();
  for (let k = 0; k < 30; k++) await w.press(a, 48 + k % 8);
  assert.ok(m.edits <= 13, `правок ${m.edits}`);
  assert.match(await w.press(a, 52), /Выбрано e2/);
  await w.press(a, 36);
  assert.match(w.text(), /e2 → e4/);
});

test('дурак: карты видит только хозяин, в чат они не попадают', async () => {
  const w = new World(), [a, b] = await w.play('durak', ANN, BOB);
  await w.press(a, '🃏 Мои карты'); await w.press(b, '🃏 Мои карты');
  const hand = p => [...w.eph.values()].find(e => e.user === p.id);
  assert.deepEqual([a, b].map(p => labels(hand(p)).length), [6, 6]);
  const s = w.game().s, [turn, foe] = s.a ? [b, a] : [a, b], other = JSON.stringify(labels(hand(foe)));
  const first = labels(hand(turn))[0];
  await w.press(turn, first, hand(turn));
  assert.ok(w.text().includes(`${first} ← ❓`));
  assert.equal(labels(hand(turn)).length, 5, 'карта ушла из руки');
  assert.equal(JSON.stringify(labels(hand(foe))), other, 'чужое сообщение не трогали');
  await w.press(foe, '✋ Беру');
  if (labels(w.last()).includes('👌 Хватит')) await w.press(turn, '👌 Хватит');
  assert.equal(labels(hand(foe)).length, 7);
  for (const [method, x] of w.calls) if (method === 'sendMessage' && !x.ephemeral_message_parameters) assert.doesNotMatch(x.text, /Ваши карты/);
  for (const _ of [1, 2]) await w.press(turn, '🏳️');
  assert.match(w.text(), /🤡 Дурак/);
  assert.equal(w.eph.size, 0, 'после партии личные сообщения убраны');
});

test('дурак: если личные сообщения не работают, карты в окне и кнопки с номерами', async () => {
  const w = new World(), [a, b] = await w.play('durak', ANN, BOB), log = console.error;
  w.fail = (m, x) => x.ephemeral_message_parameters && { error_code: 400, description: 'Bad Request: unsupported' };
  console.error = () => {};
  const text = await w.press(a, '🃏 Мои карты');
  console.error = log;
  assert.match(text, /Козырь .*\n1\).* 6\)/s);
  const s = w.game().s, turn = s.a ? b : a;
  await w.press(turn, 's2');
  assert.equal(w.game().s.table.length, 1);
});

test('дурак: личное сообщение вышло обычным — сразу удаляем и больше так не делаем', async () => {
  const w = new World(), [a, b] = await w.play('durak', ANN, BOB);
  w.old = true;
  assert.match(await w.press(a, '🃏 Мои карты'), /Козырь/);
  assert.ok(![...w.msgs.values()].some(m => /Ваши карты/.test(m.text)));
  const n = w.count('sendMessage');
  await w.press(b, '🃏 Мои карты');
  assert.equal(w.count('sendMessage'), n);
});

test('дурак: второе нажатие без ответа показывает карты окном', async () => {
  const w = new World(), [a] = await w.play('durak', ANN, BOB);
  assert.match(await w.press(a, '🃏 Мои карты'), /Не видно\? Нажмите ещё раз/);
  assert.match(await w.press(a, '🃏 Мои карты'), /Козырь/);
  assert.ok(labels(w.last()).includes('6'));
  assert.equal(w.eph.size, 1, 'прошлое личное сообщение убрано');
});

test('пятиборье: кубики летят, счёт появляется после полёта', async () => {
  const w = new World({ seed: 9 }), [a, b] = await w.play('sports', ANN, BOB), m = w.last();
  w.dice = [5, 2];
  const both = [w.press(a, 'go'), w.press(a, 'go')];
  assert.ok((await Promise.all(both)).includes('Уже летит!'));
  await w.press(b, 'go', m);
  assert.equal(w.text(m).includes('— 5'), false, 'счёт раньше времени не показываем');
  await w.wait(5e3);
  assert.match(w.text(), /— 5\n.*— 2/);
  assert.ok(!w.msgs.has(m.message_id), 'после раунда табло ниже кубиков');
  w.dice = [1, 2, 1, 2, 1, 4, 1, 4];
  for (let r = 0; r < 4; r++) { await w.press(a, 'go'); await w.press(b, 'go'); await w.wait(5e3); }
  assert.match(w.text(), new RegExp(`Победа: ${b.first_name}`));
});

test('викторина идёт сама и кончается, если все ушли', async () => {
  const w = new World();
  await w.play('quiz', ANN, BOB, KIM);
  assert.match(w.text(), /Вопрос 1 из 10/);
  await w.press(ANN, 0);
  await w.wait(31e3);
  assert.ok(labels(w.last()).some(t => t.startsWith('✅')));
  await w.wait(8e3);
  assert.match(w.text(), /Вопрос 2 из 10/);
  await w.press(BOB, 1); await w.press(ANN, 1); await w.press(KIM, 2);
  assert.ok(labels(w.last()).includes('Дальше ▶️'));
  await w.press(KIM, 'next');
  assert.match(w.text(), /Вопрос 3 из 10/);
  await w.wait(5 * MIN);
  assert.match(w.text(), /Победа|Ничья/);
  assert.equal(w.game().status, 'over');
});

test('имена не ломают разметку, тёзок можно различить', async () => {
  const evil = { id: 9, first_name: '<b>&"\u202E\nЗлой' }, twin = { id: 10, first_name: '<b>&"Злой' };
  const w = new World();
  await w.play('ttt', evil, twin);
  assert.match(w.text(), /<b>&"Злой\n.*<b>&"Злой \(2\)/);
  await w.say({ id: 11, first_name: '\u200B' }, '/ttt');
  assert.match(w.text(), /Игрок ищет соперника/);
});

test('анонимный админ: сбор без имени, играют двое других', async () => {
  const w = new World();
  await w.say({ id: 1087968824, first_name: 'Group', is_bot: true }, '/ttt', { sender_chat: w.chat });
  assert.match(w.text(), /Кто сыграет\? Нужны двое/);
  await w.press(ANN, '_join'); await w.press(BOB, '_join');
  assert.equal(w.game().status, 'play');
});

test('чужие команды и обычные сообщения бот не трогает', async () => {
  const w = new World();
  await w.say(ANN, '/games@OtherBot'); await w.say(ANN, 'привет'); await w.say(ANN, '/unknown'); await w.say(ANN, '/constructor'); await w.say(ANN, undefined);
  assert.equal(w.msgs.size, 0);
});

test('поддельные кнопки не ломают бота', async () => {
  const w = new World();
  await w.play('ttt', ANN, BOB);
  const id = w.game().id;
  for (const data of ['', 'g', 'g:', `g:${id}`, `g:${id}:`, `g:${id}:__proto__`, `g:${id}:constructor`, 'm:constructor', 'm:', 't:__proto__', 'x', 'z:1:2', `g:${id}:_go`, `g:${id}:_claim`, `g:${id}:_tie`, `g:${id}:_again`, 'g:nope:0'])
    for (const who of [ANN, KIM]) await w.send(who, data);
  assert.equal(w.game().status, 'play');
});

test('в личке — приглашение в группу', async () => {
  const w = new World({ id: 55, type: 'private' });
  await w.say(ANN, '/start');
  assert.equal(w.last().reply_markup.inline_keyboard[0][0].url, 'https://t.me/DuoTestBot?startgroup=play');
});

test('темы форума: всё остаётся в той же теме', async () => {
  const w = new World();
  await w.say(ANN, '/ttt', { is_topic_message: true, message_thread_id: 77 });
  await w.press(BOB, '_join');
  await w.press(BOB, '🔔');
  assert.ok([...w.msgs.values()].every(m => m.message_thread_id === 77));
  assert.match(w.text(), /Ход/);
});

test('добавили в группу — поздоровался один раз, выгнали — закрыл партии, рейтинг цел', async () => {
  const w = new World(), member = (a, b) => w.room.update({ my_chat_member: { chat: w.chat, old_chat_member: { status: a }, new_chat_member: { status: b } } });
  await member('left', 'member');
  await w.say(ANN, '/start@DuoTestBot play');
  assert.equal(w.msgs.size, 1);
  assert.match(w.text(), /Привет/);
  await member('member', 'administrator');
  assert.equal(w.msgs.size, 1);
  const [a, b] = await w.play('ttt', ANN, BOB);
  for (const [who, at] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]]) await w.press(who, at);
  await w.play('chess', ANN, BOB);
  await member('administrator', 'kicked');
  assert.equal(w.ring, null);
  await w.wait(MIN); await member('left', 'member'); await w.wait(MIN);
  await w.say(ANN, '/top');
  assert.match(w.text(), /1 победа/);
});

test('группа стала супергруппой: партия и рейтинг переезжают', async () => {
  const w = new World({ id: -5, type: 'group' }), [a, b] = await w.play('ttt', ANN, BOB);
  for (const [who, at] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]]) await w.press(who, at);
  const [c, d] = await w.play('ttt', ANN, BOB);
  await w.press(c, 4);
  const n = new World({ id: -100777 });
  await n.room.restore(-100777, structuredClone(w.room.dump()));
  w.room.wipe();
  assert.equal(w.ring, null);
  await n.press(d, 0);
  assert.match(n.text(), new RegExp(`Ход: ${c.first_name}`));
  await n.say(ANN, '/top');
  assert.match(n.text(), /1 победа/);
});

test('меню кнопкой — не чаще раза в пять секунд; занятое сообщение не отбирается', async () => {
  const w = new World();
  await w.say(ANN, '/games');
  const menu = { ...w.last() };
  await w.press(ANN, '🎯 Пять в ряд');
  assert.match(await w.press(BOB, '♟ Шахматы', menu), /уже собирают/);
  await w.press(ANN, '✖️ Отменить');
  assert.match(w.text(), /Игра отменена/);
  const m = w.last();
  await w.press(ANN, '🎮 Другая игра', m);
  assert.match(await w.press(ANN, '🎮 Другая игра', m), /уже внизу/);
});

test('рейтинг по играм переключается кнопками', async () => {
  const w = new World();
  for (const kind of ['ttt', 'ttt2']) {
    const [a, b] = await w.play(kind, ANN, BOB);
    for (const [who, at] of [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]]) await w.press(who, at);
  }
  await w.say(ANN, '/top');
  const m = w.last();
  await w.press(ANN, '❌', m);
  assert.match(w.text(m), /Рейтинг чата: ❌ Крестики-нолики/);
  await w.press(ANN, '❌', m);
  await w.press(ANN, 'Все игры', m);
  assert.match(w.text(m), /Личные встречи/);
});

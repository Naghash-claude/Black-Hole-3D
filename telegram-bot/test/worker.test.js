/* Весь бот в настоящем движке Cloudflare (workerd): вебхук, страница /setup, база и будильник */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { TgError } from '../src/telegram.js';
import { ANN, BOB, Telegram } from './world.js';

const TOKEN = '123:test', ORIGIN = 'https://duo.example', dir = mkdtempSync(join(tmpdir(), 'duo-'));
/* Те же модули по отдельности, что уходят на Cloudflare; первый — входной */
const modules = ['worker.js', ...readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js') && f !== 'worker.js')]
  .map(f => ({ type: 'ESModule', path: join('src', f) }));
const running = new Set();
after(async () => { for (const m of running) await m.dispose(); rmSync(dir, { recursive: true }); });

/* Запускает воркер; все его запросы наружу попадают в поддельный Telegram */
async function launch(tg, token, persist = false) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules, modulesRoot: 'src',
    compatibilityDate: '2026-12-17', durableObjects: { CHAT: { className: 'ChatRoom', useSQLite: true } },
    ...(persist && { resourcePersistencePath: dir }), bindings: token === undefined ? {} : { BOT_TOKEN: token },
    async outboundService(req) {
      const url = new URL(req.url), [, sent, method] = url.pathname.match(/^\/bot([^/]+)\/(\w+)$/);
      assert.equal(url.host, 'api.telegram.org');
      try {
        if (decodeURIComponent(sent) !== TOKEN) throw new TgError(method, { error_code: 401, description: 'Unauthorized' });
        return Response.json({ ok: true, result: await tg.api(method, await req.json()) });
      } catch (e) {
        if (!(e instanceof TgError)) { tg.broken = e; return Response.json({ ok: false, error_code: 500, description: e.message }); }
        return Response.json({ ok: false, error_code: e.code, description: e.text, ...(e.wait && { parameters: { retry_after: e.wait } }) });
      }
    }
  }));
  running.add(mf);
  await mf.ready;
  const get = path => mf.dispatchFetch(ORIGIN + path, { redirect: 'manual' });
  const post = (body, secret = tg.hook.secret_token) => mf.dispatchFetch(`${ORIGIN}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', ...(secret && { 'x-telegram-bot-api-secret-token': secret }) }, body: JSON.stringify(body) });
  const stop = () => { running.delete(mf); return mf.dispose(); };
  return { get, post, stop };
}
/* Вебхук отвечает сразу, работа идёт следом, поэтому ждём нужного состояния */
async function until(tg, ok, what, ms = 8000) {
  for (const end = Date.now() + ms; ;) {
    if (tg.broken) throw tg.broken;
    if (ok()) return;
    assert.ok(Date.now() < end, `не дождались: ${what}; сейчас: ${tg.last()?.text}`);
    await new Promise(r => setTimeout(r, 20));
  }
}
const group = { id: -42, type: 'group' };
const message = (tg, from, text, chat = group) => ({ update_id: 1, message: { message_id: ++tg.mid, chat, from, text } });
function reply(tg, from, text, m) { const u = message(tg, from, text); u.message.reply_to_message = { message_id: m.message_id, chat: group }; return u; }
function press(tg, from, key, m = tg.last(), chat = group) {
  const k = m.reply_markup.inline_keyboard.flat().find(k => k.text === `${key}` || k.callback_data?.endsWith(`:${key}`));
  return { update_id: 1, callback_query: { id: `q${++tg.mid}`, from, data: k.callback_data, message: { message_id: m.message_id, chat } } };
}

test('без токена страница объясняет, что делать', async () => {
  const w = await launch(new Telegram());
  const page = await w.get('/setup'), html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /BOT_TOKEN/);
  const home = await w.get('/');
  assert.deepEqual([home.status, home.headers.get('location')], [302, `${ORIGIN}/setup`]);
  assert.equal((await w.get('/env')).status, 404);
  assert.equal((await w.post({}, 'x')).status, 403);
  await w.stop();
});

test('/setup подключает бота, чужую подпись вебхук не принимает', async () => {
  const tg = new Telegram(), w = await launch(tg, `  ${TOKEN}\n`);
  const html = await (await w.get('/setup')).text();
  assert.match(html, /@DuoTestBot работает/);
  assert.doesNotMatch(html, /нельзя добавлять/);
  assert.equal(tg.hook.url, `${ORIGIN}/webhook`);
  assert.match(tg.hook.secret_token, /^[0-9a-f]{64}$/);
  assert.equal(tg.count('setMyCommands'), 2);
  assert.equal((await w.post(message(tg, ANN, '/games'), 'f'.repeat(64))).status, 403);
  assert.equal((await w.post(message(tg, ANN, '/games'), null)).status, 403);
  assert.equal(tg.msgs.size, 0);
  await w.stop();
});

test('/setup не отбирает бота, который уже работает в другом месте', async () => {
  const tg = new Telegram(), w = await launch(tg, TOKEN);
  tg.hook = { url: 'https://mafia.example/webhook' };
  const page = await w.get('/setup');
  assert.equal(page.status, 409);
  assert.match(await page.text(), /mafia\.example/);
  assert.equal(tg.hook.url, 'https://mafia.example/webhook');
  assert.match(await (await w.get('/setup?force')).text(), /работает/);
  assert.equal(tg.hook.url, `${ORIGIN}/webhook`);
  await w.stop();
});

test('неверный токен: понятное объяснение, самого токена на странице нет', async () => {
  const w = await launch(new Telegram(), '999:wrong'), page = await w.get('/setup'), html = await page.text();
  assert.equal(page.status, 400);
  assert.match(html, /не принял токен/);
  assert.doesNotMatch(html, /999:wrong/);
  await w.stop();
});

test('партия целиком, с перезапуском сервера посередине', async () => {
  const tg = new Telegram();
  let w = await launch(tg, TOKEN, true);
  await w.get('/setup');
  assert.equal((await w.post(message(tg, ANN, '/ttt@DuoTestBot'))).status, 200);
  await until(tg, () => tg.last()?.text.includes('ищет соперника'), 'сбор');
  await w.post(press(tg, BOB, '_join'));
  await until(tg, () => tg.last().text.includes('Ход:'), 'начало');
  const turn = () => tg.text().match(/Ход: (\S+)/)[1] === 'Аня' ? ANN : BOB, first = turn();
  for (const [k, at] of [0, 3, 1, 4, 2].entries()) {
    if (k === 2) { await w.stop(); w = await launch(tg, TOKEN, true); }
    const edits = tg.last().edits;
    await w.post(press(tg, k % 2 ? (first === ANN ? BOB : ANN) : first, at));
    await until(tg, () => tg.last().edits > edits, `ход ${k + 1}`);
  }
  assert.match(tg.text(), new RegExp(`Победа: ${first.first_name}`));
  // рейтинг лежит в настоящей базе
  await w.post(message(tg, ANN, '/top'));
  await until(tg, () => tg.last().text.includes('Рейтинг'), 'рейтинг');
  assert.match(tg.text(), new RegExp(`🥇 ${first.first_name}: 1 победа, 0 поражений`));
  await w.stop();
});

test('будильник настоящий: счёт броска появляется сам, когда кубик остановился', async () => {
  const tg = new Telegram(), w = await launch(tg, TOKEN);
  await w.get('/setup');
  await w.post(message(tg, ANN, '/sports'));
  await until(tg, () => tg.last(), 'сбор');
  await w.post(press(tg, BOB, '_join'));
  await until(tg, () => tg.last().text.includes('Боря'), 'второй игрок');
  await w.post(press(tg, ANN, '_go'));
  await until(tg, () => tg.last().text.includes('Раунд 1'), 'начало');
  const t = Date.now();
  await w.post(press(tg, ANN, 'go'));
  await until(tg, () => tg.last().text.includes('— 6'), 'счёт');
  assert.ok(Date.now() - t > 3500);
  await w.stop();
});

test('переезд группы в супергруппу', async () => {
  const tg = new Telegram(), w = await launch(tg, TOKEN), big = { id: -10042, type: 'supergroup' };
  await w.get('/setup');
  await w.post(message(tg, ANN, '/ttt'));
  await until(tg, () => tg.last(), 'сбор');
  await w.post(press(tg, BOB, '_join'));
  await until(tg, () => tg.last().text.includes('Ход:'), 'начало');
  const old = tg.last();
  await w.post({ update_id: 2, message: { message_id: ++tg.mid, chat: group, from: ANN, migrate_to_chat_id: big.id } });
  await until(tg, () => tg.last() !== old, 'доска в новом чате');
  assert.equal(tg.last().chat_id, big.id);
  const who = tg.text().match(/Ход: (\S+)/)[1] === 'Аня' ? ANN : BOB;
  await w.post(press(tg, who, 4, tg.last(), big));
  await until(tg, () => tg.last().edits, 'ход в новом чате');
  await w.stop();
});

test('вордли: ответы словами и оба словаря в настоящем движке', async () => {
  const tg = new Telegram(), w = await launch(tg, TOKEN);
  await w.get('/setup');
  for (const [lang, go, turn, unknown, no, word] of [['🇷🇺 Русский', 'Начать', /Ход: (\S+)/, 'шарык', /нет в словаре/, 'ГОРОД'], ['🇦🇲 Հայերեն', 'Սկսել', /Հերթը՝ (\S+)/, 'արևաա', /բառարանում չկա/, 'ԵՐԵԽԱ']]) {
    await w.post(message(tg, ANN, '/wordle'));
    await until(tg, () => tg.last()?.text.includes('⚙️'), 'сбор');
    await w.post(press(tg, ANN, lang));
    await w.post(press(tg, BOB, '_join'));
    await until(tg, () => tg.last().reply_markup.inline_keyboard.flat().some(k => k.text.includes(go)), 'можно начинать');
    await w.post(press(tg, ANN, '_go'));
    await until(tg, () => turn.test(tg.text()), 'доска');
    const board = tg.last(), who = tg.text().match(turn)[1] === 'Аня' ? ANN : BOB;
    await w.post(reply(tg, who, unknown, board));
    await until(tg, () => no.test(tg.text()), 'слова нет');
    await w.post(reply(tg, who, word.toLowerCase(), board));
    const row = m => m.reply_markup?.inline_keyboard.find(r => r.length === 5)?.map(k => k.text).join('');
    await until(tg, () => [...tg.msgs.values()].some(m => row(m) === word), 'слово на доске');
  }
  await w.stop();
});

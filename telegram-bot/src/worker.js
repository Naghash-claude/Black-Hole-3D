/* Вход на Cloudflare. У каждого чата свой Durable Object: отдельная база и отдельный будильник. */
import { DurableObject } from 'cloudflare:workers';
import { GAMES } from './games/index.js';
import { Room } from './room.js';
import { caller, esc, log, why } from './telegram.js';

/* Токен копируют руками, поэтому срезаем случайные пробелы по краям */
const tokenOf = env => (env.BOT_TOKEN || '').trim();
const bytes = s => new TextEncoder().encode(s);

export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = new Room({
      sql: ctx.storage.sql,
      api: caller(tokenOf(env)),
      alarm: at => at ? ctx.storage.setAlarm(at) : ctx.storage.deleteAlarm()
    });
  }
  async update(u) {
    try { await this.room.update(u); } catch (e) { log('обновление не обработано', { error: why(e) }); }
  }
  alarm() { return this.room.tick(); }
  dump() { return this.room.dump(); }
  restore(chat, data) { return this.room.restore(chat, data); }
  wipe() { this.room.wipe(); }
}

async function deliver(env, u) {
  const m = u.message, chat = (m || u.callback_query?.message || u.my_chat_member)?.chat;
  if (!chat) return;
  const room = id => env.CHAT.getByName(`${id}`);
  if (!m?.migrate_to_chat_id) return room(chat.id).update(u);
  // обычная группа стала супергруппой: номер чата сменился, партии и рейтинг переезжают
  await room(m.migrate_to_chat_id).restore(m.migrate_to_chat_id, await room(chat.id).dump());
  await room(chat.id).wipe();
}

/* Подпись, с которой Telegram присылает каждое обновление. Считается из токена, отдельно хранить нечего */
const signature = async token => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(`duo-games:${token}`)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');
const same = (a, b) => a.length === b.length && crypto.subtle.timingSafeEqual(bytes(a), bytes(b));

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Игры для группы</title>
<style>
:root{color-scheme:light dark}
body{font:17px/1.55 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1.25rem}
h1{font-size:1.6rem;line-height:1.25}
li{margin:.6rem 0}
code{background:#8883;padding:.1em .35em;border-radius:.3em;overflow-wrap:anywhere}
.go{display:inline-block;margin:.5rem 0;padding:.7rem 1.2rem;border-radius:.7rem;background:#2481cc;color:#fff;text-decoration:none}
</style>
<h1>${title}</h1>${body}</html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

const HOW = `<ol>
<li>В Telegram откройте <a href="https://t.me/BotFather">@BotFather</a>, отправьте <code>/newbot</code> и придумайте имя. Он пришлёт токен.
<li>В <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages">панели Cloudflare</a> откройте <b>duo-games-bot → Settings → Runtime variables and secrets → + Add variable</b>.
В поле <b>Key</b> впишите <code>BOT_TOKEN</code>, в <b>Value</b> вставьте токен, отметьте <b>Secret</b> и нажмите <b>Add variable and deploy</b>.
<li>Обновите эту страницу.
</ol>`;

/* Страница /setup: подключает бота к этому адресу и записывает список команд. Открывать можно сколько угодно раз */
async function setup(host, token, force) {
  if (!token) return page('Осталось добавить токен', HOW);
  const api = caller(token), url = `https://${host}/webhook`;
  try {
    const me = await api('getMe'), busy = (await api('getWebhookInfo')).url;
    if (busy && busy !== url && !force) return page('Этот бот уже работает в другом месте',
      `<p>Сейчас @${esc(me.username)} подключён к адресу <code>${esc(new URL(busy).host)}</code>. Если продолжить, там он отвечать перестанет.
      Для игр лучше создать нового бота.</p>${HOW}<p><a href="/setup?force">Всё равно подключить сюда</a></p>`, 409);
    await api('setWebhook', { url, secret_token: await signature(token), allowed_updates: ['message', 'callback_query', 'my_chat_member'] });
    await api('setMyCommands', { commands: [{ command: 'start', description: 'Как добавить бота в группу' }] });
    await api('setMyCommands', {
      scope: { type: 'all_group_chats' },
      commands: [{ command: 'games', description: '🎮 Все игры' }, { command: 'top', description: '🏆 Рейтинг чата' },
        ...Object.entries(GAMES).map(([command, G]) => ({ command, description: `${G.emoji} ${G.title}` }))]
    });
    return page(`✅ @${esc(me.username)} работает`, `<p><a class="go" href="https://t.me/${esc(me.username)}?startgroup=play">Добавить в группу</a></p>
      <p>Потом напишите в группе <code>/games</code>. Права администратора не нужны, достаточно двух игроков.</p>${
      me.can_join_groups ? '' : '<p>⚠️ Сейчас бота нельзя добавлять в группы. Откройте @BotFather, отправьте <code>/setjoingroups</code>, выберите бота и нажмите <b>Enable</b>.</p>'}`);
  } catch (e) {
    log('подключение не удалось', { error: why(e) });
    if (e.code === 401 || e.code === 404) return page('Telegram не принял токен', `<p>Скорее всего, он скопирован не целиком. Токен выглядит так: <code>1234567890:AA…</code></p>${HOW}`, 400);
    return page('Не получилось подключиться', `<p>Ответ Telegram: <code>${esc(e.message)}</code></p><p>Подождите минуту и обновите страницу.</p>`, 502);
  }
}

export default {
  async fetch(req, env, ctx) {
    const { pathname, host, searchParams } = new URL(req.url), token = tokenOf(env);
    if (pathname === '/webhook' && req.method === 'POST') {
      if (!token || !same(req.headers.get('x-telegram-bot-api-secret-token') || '', await signature(token))) return new Response('чужой запрос', { status: 403 });
      // отвечаем сразу, чтобы Telegram не ждал и не присылал то же самое ещё раз
      ctx.waitUntil(deliver(env, await req.json()));
      return new Response('ok');
    }
    if (pathname === '/setup') return setup(host, token, searchParams.has('force'));
    if (pathname === '/') return Response.redirect(`https://${host}/setup`, 302);
    return new Response('Здесь ничего нет', { status: 404 });
  }
};

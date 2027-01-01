/* Поддельный Telegram: хранит сообщения, проверяет ограничения и отвечает теми же ошибками, что настоящий */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Room } from '../src/room.js';
import { TgError } from '../src/telegram.js';
import { clean, dice, fits, plain } from './tools.js';

export const ANN = { id: 7000000001, first_name: 'Аня' }, BOB = { id: 7000000002, first_name: 'Боря' }, KIM = { id: 7000000003, first_name: 'Ким' }, DAN = { id: 7000000004, first_name: 'Дан' };
const error = (error_code, description, parameters) => ({ error_code, description, parameters });

export class Telegram {
  constructor() { Object.assign(this, { mid: 100, calls: [], msgs: new Map(), eph: new Map(), asked: new Map(), answers: new Map(), dice: [], hook: { url: '' } }); }
  async api(method, body = {}) {
    await this.gate;
    const b = structuredClone(body), bad = this.fail?.(method, b);
    this.calls.push([method, b]);
    if (bad) throw new TgError(method, bad);
    const same = (m, b) => m.text === b.text && JSON.stringify(m.reply_markup) === JSON.stringify(b.reply_markup);
    if (b.chat_id !== undefined && this.chat) assert.equal(b.chat_id, this.chat.id);
    switch (method) {
      case 'getMe': return { username: 'DuoTestBot', can_join_groups: true };
      case 'getWebhookInfo': return this.hook;
      case 'setWebhook': assert.match(b.url, /^https:/); this.hook = b; return true;
      case 'setMyCommands':
        for (const c of b.commands) { assert.match(c.command, /^[a-z0-9_]{1,32}$/); assert.ok(c.description.length > 0 && c.description.length <= 256); }
        return true;
      case 'sendMessage': {
        fits(b); assert.equal(b.parse_mode, 'HTML');
        const at = ++this.mid, { callback_query_id } = b.ephemeral_message_parameters || {};
        if (callback_query_id && !this.old) {
          this.eph.set(at, { ...b, user: this.asked.get(callback_query_id) });
          return { message_id: 0, ephemeral_message_id: at };
        }
        this.msgs.set(at, { ...b, message_id: at });
        return { message_id: at };
      }
      case 'editMessageText': {
        fits(b);
        const m = this.msgs.get(b.message_id);
        if (!m) throw new TgError(method, error(400, 'Bad Request: message to edit not found'));
        if (same(m, b)) throw new TgError(method, error(400, 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same'));
        Object.assign(m, { text: b.text, reply_markup: b.reply_markup, edits: (m.edits || 0) + 1 });
        return m;
      }
      case 'deleteMessage':
        if (!this.msgs.delete(b.message_id)) throw new TgError(method, error(400, 'Bad Request: message to delete not found'));
        return true;
      case 'sendDice': {
        const at = ++this.mid, value = this.dice.shift() ?? 6;
        this.msgs.set(at, { ...b, message_id: at, dice: { emoji: b.emoji, value } });
        return { message_id: at, dice: { emoji: b.emoji, value } };
      }
      case 'answerCallbackQuery': {
        assert.ok(!b.text || b.text.length <= 200); clean(b.text || '');
        assert.ok(!this.answers.has(b.callback_query_id), 'на нажатие ответили дважды');
        this.answers.set(b.callback_query_id, b);
        return true;
      }
      case 'editEphemeralMessageText': case 'deleteEphemeralMessage': {
        const m = this.eph.get(b.ephemeral_message_id);
        if (!m || m.user !== b.receiver_user_id) throw new TgError(method, error(400, 'Bad Request: message not found'));
        if (method[0] === 'd') this.eph.delete(b.ephemeral_message_id); else { fits(b); Object.assign(m, { text: b.text, reply_markup: b.reply_markup, edits: (m.edits || 0) + 1 }); }
        return true;
      }
      default: throw new Error(`незнакомый метод ${method}`);
    }
  }
  last() { return [...this.msgs.values()].filter(m => m.text).at(-1); }
  text(m = this.last()) { return plain(m.text); }
  count(method) { return this.calls.filter(c => c[0] === method).length; }
}

/* Одна группа, в которой живёт движок. Часы и будильник ручные */
export class World extends Telegram {
  constructor({ id = -1001, type = 'supergroup', seed = 5 } = {}) {
    super();
    Object.assign(this, { chat: { id, type }, seed, db: new DatabaseSync(':memory:'), now: 1.8e12, ring: null });
    this.start();
  }
  /* Новый объект на той же базе — как после перезапуска у Cloudflare */
  start() {
    const { db } = this;
    this.room = new Room({
      sql: { exec: (q, ...a) => { const st = db.prepare(q); return /^\s*select/i.test(q) ? st.all(...a) : (st.run(...a), []); } },
      api: (m, b) => this.api(m, b), alarm: at => { this.ring = at; }, now: () => this.now, rnd: dice(this.seed++)
    });
  }
  say(from, text, extra = {}) { return this.room.update({ message: { message_id: ++this.mid, chat: this.chat, from, text, ...extra } }); }
  /* Нажать кнопку. key — надпись, действие игры или функция. Возвращает ответ, который увидел нажавший */
  async press(from, key, m = this.last()) {
    const k = m.reply_markup.inline_keyboard.flat().find(typeof key === 'function' ? key : k => k.text === `${key}` || k.callback_data?.endsWith(`:${key}`));
    assert.ok(k, `нет кнопки ${key} среди: ${m.reply_markup.inline_keyboard.flat().map(k => k.text).join(' | ')}`);
    return this.send(from, k.callback_data, m);
  }
  async send(from, data, m = this.last()) {
    const id = `q${++this.mid}`, eph = [...this.eph].find(([, e]) => e === m)?.[0];
    this.asked.set(id, from.id);
    await this.room.update({ callback_query: { id, from, data, message: { message_id: eph ? 0 : m.message_id, ...(eph && { ephemeral_message_id: eph }), chat: this.chat, ...(m.message_thread_id && { message_thread_id: m.message_thread_id, is_topic_message: true }) } } });
    assert.ok(this.answers.has(id), 'нажатие осталось без ответа');
    return this.answers.get(id).text || '';
  }
  /* Проходит столько миллисекунд; будильники звенят вовремя */
  async wait(ms) {
    const end = this.now + ms;
    for (let n = 0; this.ring !== null && this.ring <= end; n++) {
      assert.ok(n < 500, 'будильник звенит без остановки');
      this.now = Math.max(this.now, this.ring); this.ring = null;
      await this.room.tick();
    }
    this.now = end;
  }
  game() { return [...this.room.live.values()].at(-1); }
  /* Начать игру на этих людей; возвращает их в порядке ходов */
  async play(kind, ...people) {
    await this.say(people[0], `/${kind}`);
    for (const p of people.slice(1)) await this.press(p, '_join');
    if (this.game().status === 'lobby') await this.press(people[0], '_go');
    assert.equal(this.game().status, 'play');
    return this.game().players.map(p => people.find(x => x.id === p.id));
  }
}

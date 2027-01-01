/* Комната — всё, что происходит в одном чате: меню, сбор игроков, партии, рейтинг.
   О Cloudflare здесь ничего нет: база, будильник, часы и вызов Telegram приходят снаружи. */
import { GAMES } from './games/index.js';
import { BLUE, GREEN, NOOP, RED, chunk, plural, range, shuffle } from './games/kit.js';
import { esc, log, nameOf, why } from './telegram.js';
import { TEXT } from './text.js';

const SEC = 1e3, MIN = 60 * SEC, DAY = 24 * 60 * MIN;
export const TIME = {
  claim: 15 * MIN,   // соперник молчит столько — партию можно закончить без него
  lobby: DAY,        // столько ждём игроков
  idle: 3 * DAY,     // столько живёт брошенная партия
  keep: 7 * DAY,     // столько работает «Реванш»
  bell: 30 * SEC,    // звать соперника не чаще
  roll: 3.8 * SEC    // летит анимированный кубик
};
/* Telegram разрешает боту около 20 правок в минуту на чат. После стольких подсветку уже не рисуем, только ходы */
const CALM = 12;
const DEEP = 4;     // если под доской набралось столько сообщений, следующую присылаем вниз
const TRAIL = 12;   // столько прежних сообщений партии помним: ответ словом на любое из них — тоже ход

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, mid INTEGER, wake INTEGER, data TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS score (user INTEGER, game TEXT, w INTEGER, l INTEGER, d INTEGER, PRIMARY KEY (user, game))',
  'CREATE TABLE IF NOT EXISTS pair (a INTEGER, b INTEGER, w INTEGER, l INTEGER, PRIMARY KEY (a, b))',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'
];

/* Кнопки самого бота. Остальное в g:… — ходы игры */
const OWN = { _join: 'join', _go: 'go', _off: 'off', _set: 'panel', _flag: 'flag', _tie: 'tie', _bell: 'bell', _help: 'help', _claim: 'claim', _again: 'again' };

/* Название, подсказка и правила игры и слова самого бота — на языке партии */
const face = g => GAMES[g.kind][g.opt?.lang] || GAMES[g.kind];
const speech = g => TEXT[g.opt?.lang] || TEXT.ru;
/* Имя игрока в тексте. Тёзкам добавляем номер */
const naming = g => i => { const n = g.players[i].name, k = g.players.slice(0, i).filter(p => p.name === n).length; return `<b>${esc(n)}${k ? ` (${k + 1})` : ''}</b>`; };
const heading = g => `<b>${GAMES[g.kind].emoji} ${face(g).title}</b>`;

const person = u => ({ id: u.id, name: nameOf(u) });
const topic = m => m?.is_topic_message ? m.message_thread_id : undefined;
const key = (text, data, style) => ({ text, callback_data: data, ...(style && { style }) });
const markup = rows => ({ reply_markup: { inline_keyboard: rows } });
/* Короткий отпечаток, чтобы не слать правку, в которой ничего не поменялось */
const print = x => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
/* Невидимая строка держит сообщение широким, иначе кнопки доски станут слишком узкими */
const WIDE = '\u2800'.repeat(26);

export class Room {
  constructor({ sql, api, alarm, now = Date.now, rnd = Math.random }) {
    Object.assign(this, { sql, api, alarm, now, rnd });
    this.live = new Map();      // партии, уже поднятые из базы: у каждой ровно один объект
    this.busy = new Map();      // сообщения, которые сейчас правятся; true — после правки нужна ещё одна
    this.flags = new Map();     // кто уже нажал «сдаться» один раз
    this.rolling = new Set();   // чьи кубики сейчас бросают
    this.edits = [];            // когда правили за последнюю минуту
    this.frozen = 0;            // до этого времени Telegram просил не беспокоить
    for (const q of SCHEMA) sql.exec(q);
  }

  // ---------- База ----------
  rows(q, ...args) { return [...this.sql.exec(q, ...args)]; }
  get(k, none) { const [r] = this.rows('SELECT v FROM meta WHERE k = ?', k); return r ? JSON.parse(r.v) : none; }
  set(k, v) { this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  get chat() { return this.chatId ??= this.get('chat'); }

  game(id) {
    if (this.live.has(id)) return this.live.get(id);
    const [r] = this.rows('SELECT data FROM games WHERE id = ?', id);
    if (!r) return null;
    const g = { trail: [], litter: [], ...JSON.parse(r.data) };
    this.live.set(id, g);
    return g;
  }
  save(g) {
    if (g.gone) return;
    const now = this.now(), at = [];
    if (g.dirty) at.push(g.retry > now ? g.retry : now + 5 * SEC);   // если правка сорвётся, будильник её повторит
    if (g.status === 'lobby') at.push(g.moved + TIME.lobby);
    if (g.status === 'over') at.push(g.overAt + TIME.keep);
    if (g.status === 'play') at.push(g.s.until || Infinity, g.moved + (g.s.until || g.claim ? TIME.idle : TIME.claim));
    this.sql.exec(`INSERT INTO games (id, mid, wake, data) VALUES (?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET mid = excluded.mid, wake = excluded.wake, data = excluded.data`, g.id, g.mid, Math.min(...at), JSON.stringify(g));
    this.plan();
  }
  forget(g) { g.gone = true; this.live.delete(g.id); this.sql.exec('DELETE FROM games WHERE id = ?', g.id); }
  plan() {
    const [{ at }] = this.rows('SELECT MIN(wake) AS at FROM games');
    if (at !== this.ringAt) { this.ringAt = at; this.alarm(at); }
  }

  /* Обычная группа стала супергруппой: у чата новый номер, переносим партии и рейтинг */
  dump() {
    return { games: this.rows('SELECT data FROM games').map(r => JSON.parse(r.data)).filter(g => g.status !== 'over'),
      users: this.rows('SELECT * FROM users'), score: this.rows('SELECT * FROM score'), pair: this.rows('SELECT * FROM pair'),
      meta: this.rows("SELECT k, v FROM meta WHERE k LIKE 'opt:%' OR k LIKE 'memo:%'") };
  }
  async restore(chat, d) {
    this.chatId = chat; this.set('chat', chat);
    for (const u of d.users) this.sql.exec('INSERT OR REPLACE INTO users (id, name) VALUES (?, ?)', u.id, u.name);
    for (const s of d.score) this.count(s.user, s.game, s);
    for (const p of d.pair) this.duel(p.a, p.b, p.w, p.l);
    for (const { k, v } of d.meta || []) this.set(k, JSON.parse(v));
    const games = d.games.map(g => ({ ...g, mid: 0, hands: {}, trail: [], litter: [], stub: 0, note: 0, dirty: true }));
    for (const g of games) { this.live.set(g.id, g); this.save(g); }
    for (const g of games) await this.draw(g);
  }
  wipe() {
    for (const g of this.live.values()) g.gone = true;
    this.live.clear();
    for (const t of ['games', 'users', 'score', 'pair']) this.sql.exec(`DELETE FROM ${t}`);
    this.plan();
  }

  // ---------- Что пришло из Telegram ----------
  async update(u) {
    const chat = (u.message || u.callback_query?.message || u.my_chat_member)?.chat;
    if (!chat) return;
    if (this.chat !== chat.id) { this.chatId = chat.id; this.set('chat', chat.id); }
    if (u.callback_query) await this.pressed(u.callback_query);
    else if (u.my_chat_member) await this.met(u.my_chat_member);
    else await this.heard(u.message);
  }

  async me() {
    const known = this.get('me');
    if (known && this.now() - known.at < DAY) return known.name;      // имя бота могут и сменить, поэтому раз в сутки спрашиваем
    const name = (await this.api('getMe')).username;
    this.set('me', { name, at: this.now() });
    return name;
  }

  async heard(m) {
    const [, cmd, to] = (m.text || '').match(/^\/([a-z0-9_]+)(?:@(\w+))?(?:\s|$)/i) || [], solo = m.chat.type === 'private';
    if (!cmd && !solo) return this.typed(m);
    const me = await this.me();
    if (to && to.toLowerCase() !== me.toLowerCase()) return;         // команда другому боту
    if (solo) return this.say(this.hello(me));
    const what = cmd.toLowerCase(), thread = topic(m);
    if (Object.hasOwn(GAMES, what)) {
      // ответ на чужое сообщение — личный вызов; анонимный админ создаёт игру без имени
      const re = m.reply_to_message, foe = re?.from && !re.forum_topic_created && !re.sender_chat && !re.from.is_bot && re.from.id !== m.from.id;
      const invite = foe && !m.sender_chat && GAMES[what].players[1] === 2 ? person(re.from) : null;
      return this.draw(this.gather(what, m.sender_chat ? null : person(m.from), { thread, invite }));
    }
    if (what === 'top') return this.say(this.top('all'), thread);
    if (!['start', 'games', 'play', 'help'].includes(what)) return;
    // ссылка «Добавить в группу» присылает /start сразу вслед за приветствием
    if (what === 'start' && this.now() - this.get('met', -Infinity) < 20 * SEC) return;
    return this.say(this.menu(), thread);
  }

  async met(m) {
    const inside = s => ['member', 'administrator', 'restricted'].includes(s.status);
    if (!/group/.test(m.chat.type)) return;
    if (!inside(m.new_chat_member)) {                                 // бота убрали: партии закрываем, рейтинг бережём
      for (const { id } of this.rows('SELECT id FROM games')) this.forget(this.game(id));
      return this.plan();
    }
    if (inside(m.old_chat_member)) return;
    this.set('met', this.now());
    return this.say(this.menu('👋 <b>Привет! Я бот с играми на двоих и компанию.</b>'));
  }

  async pressed(cq) {
    let a;
    try { a = await this.answer(cq) || {}; } catch (e) {
      log('кнопка не сработала', { data: cq.data, error: why(e) });
      a = { say: 'Что-то пошло не так, нажмите ещё раз' };
    }
    const text = a.pop || a.say;
    await Promise.all([
      // ответ снимает «часики» с кнопки; на старые нажатия Telegram отвечает ошибкой, это не страшно
      this.api('answerCallbackQuery', { callback_query_id: cq.id, ...(text && { text: [...text].slice(0, 200).join(''), show_alert: !!a.pop }) }).catch(() => {}),
      a.draw && this.draw(a.draw)
    ]);
  }

  async answer(cq) {
    const user = person(cq.from), m = cq.message, [what, id = '', act = ''] = (cq.data || '').split(':');
    if (what === 'm' && Object.hasOwn(GAMES, id)) {
      if (this.rows('SELECT id FROM games WHERE mid = ?', m.message_id).length) return { say: 'Здесь уже собирают игру. Новая — командой /games' };
      return { draw: this.gather(id, user, { mid: m.message_id, thread: topic(m) }) };
    }
    if (what === 'n') {
      if (this.now() - (this.menuAt ?? -Infinity) < 5 * SEC) return { say: 'Меню уже внизу чата' };
      this.menuAt = this.now();
      await this.say(this.menu(), topic(m));
      return;
    }
    if (what === 't') { await this.edit(m.message_id, this.top(id)).catch(() => {}); return; }
    if (what !== 'g') return;
    const g = this.game(id);
    if (!g) return { pop: 'Эта партия уже закрыта. Начните новую: /games' };
    const i = g.players.findIndex(p => p.id === user.id);
    if (i >= 0 && m?.ephemeral_message_id) g.players[i].sees = true;  // карты в личном сообщении точно видны
    return Object.hasOwn(OWN, act) ? this[OWN[act]](g, i, user) : act.startsWith('_o') ? this.tune(g, i, act.slice(2)) : this.act(g, i, act, cq);
  }

  // ---------- Сбор игроков ----------
  gather(kind, user, { mid = 0, thread, invite = null } = {}) {
    let id;
    do id = Math.floor(this.rnd() * 36 ** 6).toString(36); while (this.game(id));
    const g = { id, kind, mid, thread, status: 'lobby', players: user ? [user] : [], invite, s: null, moves: [], left: [], hands: {},
      offer: -1, claim: false, bell: 0, moved: this.now(), dirty: true, retry: 0, fails: 0, sig: 0, trail: [], litter: [], opt: this.options(kind) };
    this.live.set(id, g); this.save(g);
    return g;
  }
  join(g, i, user) {
    const T = speech(g);
    if (g.status !== 'lobby') return { say: T.busy };
    if (i >= 0) return { say: T.joined };
    if (g.invite && g.invite.id !== user.id) return { say: T.duel(g.invite.name) };
    g.players.push(user); g.moved = this.now();
    if (g.players.length === GAMES[g.kind].players[1]) this.begin(g, true);
    return this.changed(g);
  }
  go(g, i) {
    const T = speech(g);
    if (g.status !== 'lobby') return { say: T.going };
    if (i < 0) return { say: T.joinFirst };
    if (g.players.length < GAMES[g.kind].players[0]) return { say: T.oneMore };
    this.begin(g, true);
    return this.changed(g);
  }
  off(g, i, user) {
    const T = speech(g);
    if (g.status !== 'lobby') return { say: T.going };
    if (g.invite?.id === user.id) this.cancel(g, T.declined(esc(user.name)));
    else if (!i || !g.players.length) this.cancel(g, T.cancelled);
    else if (i > 0) g.players.splice(i, 1);
    else return { say: T.notYours };
    return this.changed(g);
  }
  begin(g, lots) {
    const memo = this.get(`memo:${g.kind}`, {});
    if (lots) shuffle(g.players, this.rnd);                           // кто ходит первым, решает жребий
    Object.assign(g, { status: 'play', panel: false, moved: this.now(), moves: g.players.map(() => 0) });
    g.s = GAMES[g.kind].start(g.players.length, this.rnd, this.now(), memo, g.opt);
    if (Object.keys(memo).length) this.set(`memo:${g.kind}`, memo);
  }

  // ---------- Настройки ----------
  /* Берём то, что чат выбрал в прошлый раз. Значения, которых больше нет, заменяем обычными */
  options(kind, was = this.get(`opt:${kind}`, {})) {
    const { tune, usual } = GAMES[kind];
    return tune && Object.fromEntries(Object.entries(tune).map(([k, all]) => [k, all.includes(was[k]) ? was[k] : usual[k]]));
  }
  panel(g, i) {
    const T = speech(g);
    if (g.status !== 'lobby') return { say: T.going };
    if (i < 0) return { say: T.joinFirst };
    g.panel = !g.panel;
    return this.changed(g);
  }
  /* Действие с пульта: «номер=ключ» ставит значение, «=ключ» только называет его */
  tune(g, i, act) {
    const G = GAMES[g.kind], T = speech(g), [, at, key] = act.match(/^(\d?)=([a-z]+)$/) || [];
    if (g.status !== 'lobby') return { say: T.going };
    if (!G.tune || !Object.hasOwn(G.tune, key)) return;
    const value = G.tune[key][at || -1];
    if (value !== undefined && value !== g.opt[key]) {
      if (i < 0) return { say: T.joinFirst };
      g.opt[key] = value; g.moved = this.now();
      this.set(`opt:${g.kind}`, g.opt);
      return this.changed(g, G.label(g.opt, key));
    }
    return { say: G.label(g.opt, key) };
  }

  // ---------- Партия ----------
  changed(g, say) { g.dirty = true; this.save(g); return { say, draw: g }; }

  /* Выполнить ход. Если игра его не приняла или сломалась, состояние остаётся прежним */
  attempt(g, move) {
    const was = JSON.stringify(g.s);
    try {
      const r = move(GAMES[g.kind], { rnd: this.rnd, now: this.now() }) || {};
      if (r.no || r.skip || r.early) g.s = JSON.parse(was);
      return r;
    } catch (e) { g.s = JSON.parse(was); throw e; }
  }
  async act(g, i, act, cq) {
    const G = GAMES[g.kind], T = speech(g), now = this.now();
    if (g.status !== 'play') return { say: g.status === 'over' ? T.finished : T.early };
    if (i < 0) return { say: T.stranger };
    if (g.left.includes(i)) return { say: T.gone };
    const wait = G.turn(g.s), free = G.free?.test(act);
    if (!wait.includes(i) && !free) return { say: wait.length ? T.wait(this.awaited(g)) : T.soon };
    if (g.s.past && !free) return this.changed(g, T.soon);            // новая доска ещё не дошла до чата
    const r = this.attempt(g, (G, ctx) => G.press(g.s, i, act, ctx));
    if (r.no) return { say: r.no };
    if (r.hand) return this.deal(g, i, cq);
    if (r.dice) return this.roll(g, i, r.dice);
    if (r.peek) { this.save(g); return r; }
    if (r.look) return this.changed(g, r.say);
    this.moved(g, i);
    // подсветку пропускаем, если правок уже много: тогда выбор виден в подсказке, а доска обновится с ходом
    if (r.soft && this.edits.filter(t => t > now - MIN).length >= CALM) { this.save(g); return { say: r.soft }; }
    if (r.fresh) this.renew(g);
    const late = Math.ceil((this.frozen - now) / SEC);
    return { ...this.changed(g), pop: r.pop, say: late > 0 ? T.paused(late) : r.say };
  }
  /* Старая доска больше не нужна: пришлём новую, а эту уберём */
  renew(g) { if (g.mid) g.litter.push(g.mid); g.mid = 0; }
  awaited(g) { return GAMES[g.kind].turn(g.s).map(k => g.players[k].name).join(', '); }

  /* Ответ на доску словом — тоже ход. Остальные ответы боту — просто разговор */
  async typed(m) {
    const to = m.reply_to_message?.message_id;
    if (!to || !m.text) return;
    const g = this.rows('SELECT id FROM games').map(r => this.game(r.id)).find(g => g.status === 'play' && GAMES[g.kind].hear && (g.mid === to || g.trail.includes(to)));
    if (!g) return;
    if (m.sender_chat) return this.note(g, speech(g).masked, m);      // анонимный админ: кто это, Telegram не говорит
    const i = g.players.findIndex(p => p.id === m.from.id);
    if (i < 0 || g.left.includes(i)) return;
    if (!g.s.past) {
      const r = this.attempt(g, (G, ctx) => G.hear(g.s, i, m.text, ctx));
      if (r.skip) return;
      if (r.no || r.early) return this.note(g, r.no || speech(g).wait(this.awaited(g)), m);
      this.moved(g, i);
      if (m.message_id - g.mid >= DEEP) g.below = true;
      if (g.note) { g.litter.push(g.note); g.note = 0; }
    }
    return this.draw(this.changed(g).draw);
  }
  /* Слово не подошло — коротко отвечаем почему. Заметка исчезнет со следующим удачным ходом или следующей заметкой */
  async note(g, text, m) {
    if (this.frozen > this.now()) return;
    try {
      const { message_id } = await this.say({ text: esc(text), reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true } }, g.thread);
      if (g.note) g.litter.push(g.note);
      g.note = message_id;
      this.keep(g, message_id);
      await this.sweep(g);
      this.save(g);
    } catch (e) {
      if (e.wait) this.frozen = this.now() + e.wait * SEC + 300;
      log('заметка не ушла', { game: g.kind, error: why(e) });
    }
  }
  /* Запомнить прежнее сообщение партии */
  keep(g, mid) { g.trail = [...g.trail, mid].slice(-TRAIL); }

  moved(g, i) {
    g.moved = this.now(); g.moves[i]++; g.claim = false;
    if (g.offer !== i) g.offer = -1;                                  // ответили ходом — предложение ничьей снято
    this.judge(g);
  }
  judge(g) { const end = GAMES[g.kind].over(g.s); if (end) this.finish(g, end); }

  finish(g, { win, why = '' }) {
    win = win.filter(i => !g.left.includes(i));
    Object.assign(g, { status: 'over', win, why, overAt: this.now(), claim: false, offer: -1 });
    g.players.forEach((p, i) => {
      this.sql.exec('INSERT OR REPLACE INTO users (id, name) VALUES (?, ?)', p.id, p.name);
      if (g.left.includes(i) && !g.moves[i]) return;                  // вышел, не сделав ни хода, — не поражение
      this.count(p.id, g.kind, { w: +win.includes(i), l: +(win.length > 0 && !win.includes(i)), d: +!win.length });
    });
    if (g.players.length === 2) this.duel(g.players[0].id, g.players[1].id, +win.includes(0), +win.includes(1));
  }
  cancel(g, why) { Object.assign(g, { status: 'over', void: true, win: [], why, overAt: this.now(), claim: false, offer: -1 }); }
  count(user, game, { w, l, d }) {
    this.sql.exec(`INSERT INTO score (user, game, w, l, d) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user, game) DO UPDATE SET w = w + excluded.w, l = l + excluded.l, d = d + excluded.d`, user, game, w, l, d);
  }
  duel(a, b, w, l) {
    if (a > b) [a, b, w, l] = [b, a, l, w];
    this.sql.exec('INSERT INTO pair (a, b, w, l) VALUES (?, ?, ?, ?) ON CONFLICT (a, b) DO UPDATE SET w = w + excluded.w, l = l + excluded.l', a, b, w, l);
  }

  /* Игроки who больше не играют. Вдвоём партия на этом кончается, в компании остальные продолжают.
     Если вышли все, кто ещё ни разу не ходил, победы никому не засчитываем */
  quit(g, who, why) {
    g.left.push(...who);
    const rest = range(g.players.length).filter(i => !g.left.includes(i));
    if (rest.length < 2) return g.left.some(i => g.moves[i]) ? this.finish(g, { win: rest, why }) : this.cancel(g, speech(g).unplayed);
    for (const i of who) GAMES[g.kind].drop(g.s, i, { rnd: this.rnd, now: this.now() });
    Object.assign(g, { moved: this.now(), claim: false });
    this.judge(g);
  }
  flag(g, i) {
    const T = speech(g);
    if (g.status !== 'play') return { say: T.finished };
    if (i < 0 || g.left.includes(i)) return { say: T.stranger };
    const k = `${g.id}:${i}`, sure = this.now() - (this.flags.get(k) ?? -Infinity) < 10 * SEC;
    if (!sure) { this.flags.set(k, this.now()); return { say: T.sure(g.players.length > 2) }; }
    this.flags.delete(k);
    this.quit(g, [i], T.resigned(esc(g.players[i].name)));
    return this.changed(g);
  }
  claim(g, i) {
    const T = speech(g);
    if (g.status !== 'play' || !g.claim) return { say: T.needless };
    if (i < 0 || g.left.includes(i)) return { say: T.stranger };
    const wait = GAMES[g.kind].turn(g.s);
    if (wait.includes(i)) return { say: T.yourTurn };
    this.quit(g, wait, T.silent);
    return this.changed(g);
  }
  tie(g, i) {
    const T = speech(g);
    if (g.status !== 'play' || !GAMES[g.kind].canDraw) return { say: T.finished };
    if (i < 0) return { say: T.stranger };
    if (g.offer === i) return { say: T.offered };
    if (g.offer >= 0) { this.finish(g, { win: [], why: T.agreed }); return this.changed(g); }
    g.offer = i;
    return this.changed(g, T.offer);
  }
  bell(g, i) {
    const T = speech(g);
    if (g.status !== 'play') return { say: T.finished };
    if (i < 0) return { say: T.stranger };
    if (this.now() - g.bell < TIME.bell) return { say: T.bell };
    g.bell = this.now(); g.below = true;                              // новое сообщение с упоминанием пришлёт уведомление
    return this.changed(g, T.below);
  }
  help(g) { return { pop: `${face(g).hint}\n\n${speech(g).help(GAMES[g.kind].canDraw)}` }; }
  again(g, i) {
    const T = speech(g);
    if (g.status !== 'over') return;
    if (i < 0) return { say: T.notPlayer };
    if (g.next) return { say: T.rematchOn };
    const stay = g.players.filter((_, k) => !g.left.includes(k)), [first, ...rest] = stay.length > 1 ? stay : g.players;
    const n = this.gather(g.kind, null, { thread: g.thread });
    n.players = [...rest, first].map(p => ({ ...p }));                // первым ходит следующий по кругу
    n.opt = this.options(g.kind, g.s?.opt);
    this.begin(n);
    g.next = n.id; this.save(g);
    return this.changed(n);
  }

  /* Показать игроку его карты сообщением, которое видит только он. Если Telegram отказал или игрок
     жмёт второй раз, потому что ничего не увидел, — показываем окном, а на доску ставим номера карт */
  async deal(g, i, cq) {
    const G = GAMES[g.kind], h = G.hand(g.s, i), old = g.hands[i];
    let sent = null;
    if (!this.get('windows')) try {
      sent = await this.say({ text: h.text, ...this.keys(g, h.rows), ephemeral_message_parameters: { callback_query_id: cq.id } }, g.thread);
      if (!sent.ephemeral_message_id) {                               // сообщение вышло обычным: сразу убираем и дальше показываем только окна
        this.set('windows', true);
        await this.erase(sent.message_id).catch(() => {});
        sent = null;
      }
    } catch (e) { log('личное сообщение не ушло', { error: why(e) }); }
    if (sent) {
      g.hands[i] = { id: sent.ephemeral_message_id, sig: print([h.text, h.rows]) };
      if (old) await this.api('deleteEphemeralMessage', this.hand(g, i, old)).catch(() => {});
    }
    if (sent && (!old || g.players[i].sees)) {
      this.save(g);
      return { say: `Карты внизу чата, их видите только вы${g.players[i].sees ? '' : '. Не видно? Нажмите ещё раз'}` };
    }
    g.s.slots = true;
    return { ...this.changed(g), pop: h.plain };
  }
  hand(g, i, h) { return { chat_id: this.chat, receiver_user_id: g.players[i].id, ephemeral_message_id: h.id }; }

  async roll(g, i, emoji) {
    const k = `${g.id}:${i}`;
    if (this.rolling.has(k)) return { say: 'Уже летит!' };
    this.rolling.add(k);
    try {
      const m = await this.api('sendDice', { chat_id: this.chat, ...(g.thread && { message_thread_id: g.thread }), emoji, ...markup([[key(g.players[i].name, NOOP)]]) });
      if (g.status !== 'play' || g.left.includes(i)) return;
      if (GAMES[g.kind].rolled(g.s, i, m.dice.value)) g.below = true; // раунд закончен: табло переезжает под кубики
      this.moved(g, i);
      g.dirty = true; g.retry = this.now() + TIME.roll;               // счёт покажем, когда кубик остановится
      this.save(g);
    } catch (e) {
      return { say: e.wait ? `Telegram просит подождать ${e.wait} с, бросьте чуть позже` : 'Бросок не получился, нажмите ещё раз' };
    } finally { this.rolling.delete(k); }
  }

  // ---------- Будильник ----------
  async tick() {
    const now = this.now(), todo = [];
    this.ringAt = undefined;
    for (const { id } of this.rows('SELECT id FROM games WHERE wake <= ?', now)) {
      const g = this.game(id);
      try { this.wake(g, now); } catch (e) {
        log('будильник', { game: g.kind, error: e.stack });
        this.cancel(g, speech(g).broken);
      }
      if (!g.gone) { this.save(g); if (g.dirty) todo.push(this.draw(g)); }
    }
    await Promise.all(todo);
    this.plan();
  }
  wake(g, now) {
    const G = GAMES[g.kind], T = speech(g), dirty = g.dirty;
    g.dirty = true;
    if (g.status === 'over' && now >= g.overAt + TIME.keep) return this.forget(g);
    if (g.status === 'lobby' && now >= g.moved + TIME.lobby) return this.cancel(g, T.lonely);
    if (g.status === 'play') {
      if (now >= g.moved + TIME.idle) return this.cancel(g, T.idle);
      if (g.s.until && now >= g.s.until) {
        if (G.tick(g.s, { rnd: this.rnd, now })?.fresh) this.renew(g);
        g.moved = now;
        return this.judge(g);
      }
      if (!g.s.until && !g.claim && now >= g.moved + TIME.claim) { g.claim = true; return; }
    }
    g.dirty = dirty;
  }

  // ---------- Отправка ----------
  say(body, thread) { return this.api('sendMessage', { chat_id: this.chat, ...(thread && { message_thread_id: thread }), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...body }); }
  edit(mid, body) { return this.api('editMessageText', { chat_id: this.chat, message_id: mid, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...body }); }
  erase(mid) { return this.api('deleteMessage', { chat_id: this.chat, message_id: mid }); }

  /* Привести сообщение к состоянию партии. Пока одна правка в пути, новые ходы ждут и попадают в следующую вместе */
  async draw(g) {
    if (this.busy.has(g.id)) { this.busy.set(g.id, true); return; }
    try {
      do { this.busy.set(g.id, false); await this.sync(g); } while (this.busy.get(g.id));
    } finally { this.busy.delete(g.id); }
  }
  async sync(g) {
    const now = this.now();
    if (g.gone) return;
    if (this.frozen > now) g.retry = Math.max(g.retry, this.frozen);
    if (g.retry > now) { g.dirty = true; this.save(g); return; }      // придёт время — разбудит будильник
    try {
      if (g.status === 'play' && g.s.past) await this.part(g);
      const body = this.view(g), sig = print(body);
      if (g.below || !g.mid) {
        const old = g.mid;
        g.mid = (await this.say(body, g.thread)).message_id; g.below = false;
        this.save(g);                                                 // номер новой доски запоминаем сразу
        if (old) await this.retire(g, old);
      } else if (sig !== g.sig) await this.edit(g.mid, body).catch(e => { if (!/not modified/i.test(e.text)) throw e; });
      if (sig !== g.sig) this.edits = [...this.edits.filter(t => t > now - MIN), now];
      g.sig = sig;
      await this.syncHands(g);
      await this.sweep(g);
      g.fails = 0;
      if (!this.busy.get(g.id)) g.dirty = false;
    } catch (e) {
      if (e.wait) this.frozen = g.retry = this.now() + e.wait * SEC + 300;
      else if (g.mid && /message to edit not found|can't be edited|MESSAGE_ID_INVALID/i.test(e.text)) { g.mid = 0; this.busy.set(g.id, true); }  // доску удалили — пришлём новую
      else if ((!e.code || e.code >= 500) && ++g.fails < 6) g.retry = now + 3 * SEC * g.fails;
      else { g.dirty = false; log('сообщение не обновить', { game: g.kind, error: why(e) }); }                        // например, бота выгнали
    }
    this.save(g);
  }
  /* Часть партии закончена: её доска остаётся в чате, а игра продолжается в новом сообщении */
  async part(g) {
    const { text, rows } = GAMES[g.kind].recap(g.s, naming(g));
    if (g.mid) await this.edit(g.mid, { text: `${heading(g)}\n\n${text}`, ...this.keys(g, rows) })
      .catch(e => { if (e.wait || !e.code || e.code >= 500) throw e; });   // доску удалили — обойдёмся без неё
    if (g.mid) this.keep(g, g.mid);
    if (g.stub) { g.litter.push(g.stub); g.stub = 0; }
    Object.assign(g, { mid: 0, below: false });
    g.s.past = null;
    this.save(g);
  }
  /* Прежнюю доску убираем. Если на неё отвечают словами, оставляем на её месте заметку: ответ, который уже пишут, не пропадёт */
  async retire(g, old) {
    const point = () => this.edit(old, { text: speech(g).moved }).catch(() => {});
    if (g.status !== 'play' || !GAMES[g.kind].hear) return this.erase(old).catch(point);
    await point();
    if (g.stub) g.litter.push(g.stub);
    g.stub = old;
    this.keep(g, old);
  }
  /* Убрать сообщения, которые отслужили своё */
  async sweep(g) {
    if (g.status === 'over') { g.litter.push(...[g.stub, g.note].filter(Boolean)); g.stub = g.note = 0; }
    for (const mid of g.litter.splice(0)) await this.erase(mid).catch(() => {});
  }
  /* Личные сообщения с картами меняем, только когда изменились сами карты */
  async syncHands(g) {
    for (const [i, h] of Object.entries(g.hands)) {
      const now = GAMES[g.kind].hand(g.s, i), sig = print([now.text, now.rows]), over = g.status === 'over';
      if (!over && sig === h.sig) continue;
      try {
        if (over) { delete g.hands[i]; await this.api('deleteEphemeralMessage', this.hand(g, i, h)); continue; }
        await this.api('editEphemeralMessageText', { ...this.hand(g, i, h), text: now.text, parse_mode: 'HTML', ...this.keys(g, now.rows) });
        h.sig = sig;
      } catch (e) { if (e.wait) throw e; delete g.hands[i]; }          // пропало — игрок откроет заново
    }
  }

  // ---------- Как это выглядит ----------
  keys(g, rows) { return markup(rows.map(r => r.map(([text, act, style]) => key(text, act === NOOP ? NOOP : `g:${g.id}:${act}`, style)))); }

  view(g) {
    const G = GAMES[g.kind], T = speech(g), over = g.status === 'over', name = naming(g);
    if (!g.s) return this.lobby(g);
    const call = i => `<a href="tg://user?id=${g.players[i].id}">${name(i)}</a>`;
    const v = G.view(g.s, name, over), score = G.score?.(g.s), wait = over ? [] : G.turn(g.s), rows = v.rows.slice();
    const list = g.players.map((_, i) => `${g.left.includes(i) ? '🏳️ ' : G.badges ? `${G.badges[i]} ` : ''}${name(i)}${score ? ` — ${score[i]}` : ''}`).join('\n');
    const tail = [];
    if (over) tail.push(...this.result(g, name));
    else {
      if (g.offer >= 0) tail.push(T.offers(name(g.offer)));
      if (!G.timed && wait.length) tail.push(`${T.turn(wait.map(call).join(', '), wait.length > 1)}${v.ask ? ` — ${v.ask}` : ''}`);
    }
    if (over) rows.push([[T.again, '_again', GREEN]]);
    else {
      if (g.claim && wait.length + g.left.length < g.players.length) rows.push([[T.claim(g.players.length > 2), '_claim', GREEN]]);
      rows.push([['🏳️', '_flag'], ...G.canDraw ? [['🤝', '_tie', g.offer >= 0 && GREEN]] : [], ['🔔', '_bell'], ['❓', '_help']]);
    }
    const body = { text: [heading(g), WIDE, list, ...v.text ? ['', v.text] : [], '', ...tail].join('\n').trim(), ...this.keys(g, rows) };
    if (over) body.reply_markup.inline_keyboard.at(-1).push(key(T.other, 'n'));
    return body;
  }
  result(g, name) {
    if (g.void) return [`🚫 ${g.why}`];
    const G = GAMES[g.kind], T = speech(g), lost = range(g.players.length).filter(i => !g.win.includes(i)), why = g.why ? ` (${g.why})` : '';
    const out = [!g.win.length ? `${T.draw}${why}` : G.loser ? `${G.loser}: ${lost.map(name).join(', ')}${why}` : `${T.win(g.win.map(name).join(', '))}${why}`];
    if (g.players.length === 2) {
      const [a, b] = g.players.map(p => p.id), [p] = this.rows('SELECT w, l FROM pair WHERE a = ? AND b = ?', Math.min(a, b), Math.max(a, b));
      if (p && p.w + p.l > 1) out.push(T.versus(`${name(0)} ${a < b ? `${p.w} : ${p.l}` : `${p.l} : ${p.w}`} ${name(1)}`));
    }
    return out;
  }
  lobby(g) {
    const G = GAMES[g.kind], T = speech(g), title = heading(g), [min, max] = G.players, n = g.players.length, names = g.players.map(p => `<b>${esc(p.name)}</b>`);
    if (g.status === 'over') return { text: `${title}\n\n🚫 ${g.why}`, ...markup([[key(T.other, 'n')]]) };
    const who = g.invite ? T.dares(names[0], `<a href="tg://user?id=${g.invite.id}">${esc(g.invite.name)}</a>`)
      : max === 2 ? n ? T.seeks(names[0]) : T.two
        : `${names.map((x, i) => `${i + 1}. ${x}`).join('\n') || T.who}\n\n${T.seats(min, max, n >= min)}`;
    const panel = G.panel?.(g.opt);
    return {
      text: [title, who, panel && `⚙️ ${G.about(g.opt)}`, `<blockquote expandable>${g.panel ? panel.guide : `📖 <b>${T.rules}</b>\n${face(g).rules}`}</blockquote>`].filter(Boolean).join('\n\n'),
      ...this.keys(g, [
        [[g.invite ? T.accept : T.play, '_join', BLUE]],
        ...max > 2 && n >= min ? [[[T.begin(n), '_go', GREEN]]] : [],
        ...panel ? panel.rows.slice(0, g.panel ? undefined : 1).map(r => r.map(([text, act, style]) => [text, `_o${act}`, style])) : [],
        g.panel ? [[T.done, '_set', GREEN]] : [...panel ? [[T.tune, '_set']] : [], [g.invite ? T.refuse : T.cancel, '_off']]
      ])
    };
  }
  menu(intro = '🎮 <b>Во что играем?</b>') {
    return {
      text: `${intro}\n\nВыберите игру, остальные присоединятся кнопкой. Чтобы вызвать кого-то лично, ответьте на его сообщение командой, например /chess`,
      ...markup(chunk([...Object.entries(GAMES).map(([id, G]) => key(`${G.emoji} ${G.title}`, `m:${id}`)), key('🏆 Рейтинг', 't:all', BLUE)], 2))
    };
  }
  hello(me) {
    return {
      text: `👋 <b>Игры на двоих и компанию</b>\n\nДобавьте меня в группу, где есть хотя бы ещё один человек, и напишите там /games. Права администратора не нужны.\n\n${
        Object.values(GAMES).map(G => `${G.emoji} ${G.title}`).join('\n')}`,
      ...markup([[{ text: '➕ Добавить в группу', url: `https://t.me/${me}?startgroup=play`, style: GREEN }]])
    };
  }
  top(kind) {
    const one = Object.hasOwn(GAMES, kind), played = Object.keys(GAMES).filter(k => this.rows('SELECT 1 FROM score WHERE game = ? LIMIT 1', k).length);
    const list = this.rows(`SELECT u.name AS name, SUM(s.w) AS wins, SUM(s.l) AS losses, SUM(s.d) AS draws FROM score s JOIN users u ON u.id = s.user
      ${one ? 'WHERE s.game = ?' : ''} GROUP BY s.user ORDER BY wins DESC, losses, draws DESC LIMIT 15`, ...one ? [kind] : []);
    const pairs = one ? [] : this.rows(`SELECT x.name AS a, y.name AS b, p.w, p.l FROM pair p JOIN users x ON x.id = p.a JOIN users y ON y.id = p.b
      WHERE p.w + p.l > 0 ORDER BY p.w + p.l DESC LIMIT 5`);
    return {
      text: [
        `🏆 <b>Рейтинг чата</b>${one ? `: ${GAMES[kind].emoji} ${GAMES[kind].title}` : ''}\n`,
        ...list.length ? list.map((r, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} <b>${esc(r.name)}</b>: ${plural(r.wins, 'победа', 'победы', 'побед')}, ${
          plural(r.losses, 'поражение', 'поражения', 'поражений')}${r.draws ? `, ${plural(r.draws, 'ничья', 'ничьи', 'ничьих')}` : ''}`)
          : ['Пока пусто. Сыграйте первую партию: /games'],
        ...pairs.length ? ['\n⚔️ <b>Личные встречи</b>', ...pairs.map(p => `${esc(p.a)} ${p.w} : ${p.l} ${esc(p.b)}`)] : []
      ].join('\n'),
      ...markup([...played.length > 1 ? [[key('Все игры', 't:all', !one && BLUE)], ...chunk(played.map(k => key(GAMES[k].emoji, `t:${k}`, k === kind && BLUE)), 6)] : [], [key('🎮 Играть', 'n', GREEN)]])
    };
  }
}

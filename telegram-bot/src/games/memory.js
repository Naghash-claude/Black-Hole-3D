/* Найди пару: 30 карточек, 15 пар */
import { CHIPS, GREEN, BLUE, byScore, cell, chunk, drop, next, range, shuffle } from './kit.js';

const FACES = [...'🐶🐱🦊🐼🦁🐸🐵🦄🐝🐙🍎🍌🍓🍕🍩⚽🎸🚗🚀🌵🌈🔥👑💎🎁🎃👻🤖'];

export const memory = {
  emoji: '🎴', title: 'Найди пару', players: [2, 4], badges: CHIPS,
  hint: 'Откройте две карточки. Совпали — пара ваша, открывайте ещё. Нет — запоминайте, ход соперника.',
  rules: 'На поле 30 карточек, среди них 15 пар. В свой ход откройте <b>две</b>. Совпали — забираете пару и ходите ещё раз. Не совпали — карточки закроются, ход переходит дальше. Побеждает тот, у кого больше пар. Можно играть вдвоём, втроём и вчетвером.',
  start(n, rnd) {
    const faces = shuffle(range(FACES.length), rnd).slice(0, 15);
    return { f: shuffle([...faces, ...faces], rnd), got: Array(30).fill(0), up: [], on: Array(n).fill(true), score: Array(n).fill(0), t: 0 };
  },
  turn: s => [s.t],
  score: s => s.score,
  press(s, i, a) {
    const at = cell(a, 30);
    if (at < 0) return { no: 'Нажмите на карточку' };
    if (s.got[at]) return { no: 'Эту пару уже забрали' };
    if (s.up.length === 2) s.up = [];          // прошлая неудачная пара закрывается
    if (s.up.includes(at)) return { no: 'Эта карточка уже открыта, выберите вторую' };
    s.up.push(at);
    if (s.up.length < 2) return { soft: `Здесь ${FACES[s.f[at]]}. Где вторая?` };
    if (s.f[s.up[0]] === s.f[s.up[1]]) {
      for (const x of s.up) s.got[x] = i + 1;
      s.score[i]++; s.up = [];
    } else next(s);
  },
  view: s => ({
    rows: chunk(s.f.map((f, at) => {
      const up = s.up.includes(at), got = s.got[at];
      return [up || got ? FACES[f] : '🎴', `${at}`, got ? GREEN : up && BLUE];
    }), 6)
  }),
  over: s => s.got.every(Boolean) ? byScore(s) : null,
  /* Вышел посреди хода — открытая им карточка закрывается */
  drop(s, i) { if (s.t === i) s.up = []; drop(s, i); }
};

/* Морской бой 8×8. Корабли не соприкасаются, попал — стреляй ещё. */
import { BLANK, BLUE, GREEN, RED, cell, chunk, pick, plural, range, square } from './kit.js';

const FLEET = [4, 3, 3, 2, 2, 1, 1];
const around = at => range(9).map(k => [(at >> 3) + Math.floor(k / 3) - 1, (at & 7) + k % 3 - 1])
  .filter(([r, c]) => r >= 0 && r < 8 && c >= 0 && c < 8).map(([r, c]) => r * 8 + c);

export function place(rnd) {
  for (;;) {
    const ships = [], busy = new Set();
    for (const len of FLEET) {
      const spots = [];
      for (const at of range(64)) for (const d of len > 1 ? [1, 8] : [1]) {
        const ship = range(len).map(k => at + d * k), end = ship[len - 1];
        if (end > 63 || d === 1 && end >> 3 !== at >> 3 || ship.some(x => busy.has(x))) continue;
        spots.push(ship);
      }
      if (!spots.length) break;
      const ship = pick(spots, rnd);
      ships.push(ship);
      for (const x of ship) for (const y of around(x)) busy.add(y);
    }
    if (ships.length === FLEET.length) return ships;
  }
}

/* seen[i] — что известно о поле игрока i: 0 не стреляли, 1 мимо, 2 ранен, 3 потоплен */
const LOOK = ['🟦', '💧', '🔥', '☠️'];
const left = (s, i) => s.ships[i].filter(ship => s.seen[i][ship[0]] !== 3).length;
const picture = (s, i, open) => chunk(s.seen[i].map((v, at) => !v && open && s.ships[i].some(ship => ship.includes(at)) ? '🚢' : LOOK[v]), 8).map(r => r.join('')).join('\n');

export const battleship = {
  emoji: '🚢', title: 'Морской бой', players: [2, 2], free: /^(fleet|mix|ready)$/,
  hint: 'Кнопки — поле соперника, картинка выше — ваше. 💧 мимо, 🔥 попал, ☠️ потоплен. Попал — стреляй ещё.',
  rules: 'Поле 8×8, у каждого 7 кораблей: один на 4 клетки, два на 3, два на 2 и два на 1. Корабли стоят сами и не соприкасаются, расстановку можно менять до начала боя. «Мой флот» видите <b>только вы</b>. Стреляйте по очереди: попали — стреляете ещё раз. 💧 мимо, 🔥 попал, ☠️ потоплен.',
  start: (n, rnd) => ({ ships: [place(rnd), place(rnd)], seen: [Array(64).fill(0), Array(64).fill(0)], ready: [false, false], t: 0, last: -1, log: '' }),
  turn: s => s.ready.every(Boolean) ? [s.t] : [0, 1].filter(i => !s.ready[i]),
  score: s => s.ready.every(Boolean) ? [0, 1].map(i => plural(left(s, i), 'корабль', 'корабля', 'кораблей')) : null,
  press(s, i, a, { rnd }) {
    const fight = s.ready.every(Boolean);
    if (a === 'fleet') return { pop: `Ваш флот:\n${picture(s, i, true)}`, peek: true };
    if (a === 'mix') {
      if (s.ready[i]) return { no: 'Вы уже готовы к бою, флот не переставить' };
      s.ships[i] = place(rnd);
      return { pop: `Новая расстановка:\n${picture(s, i, true)}`, peek: true };
    }
    if (a === 'ready') {
      if (s.ready[i]) return { no: 'Ждём готовности соперника' };
      s.ready[i] = true;
      return { say: 'Флот готов к бою!' };
    }
    const at = cell(a, 64), foe = 1 - i, seen = s.seen[foe];
    if (!fight || at < 0) return { no: 'Бой ещё не начался' };
    if (seen[at]) return { no: 'Сюда уже стреляли' };
    const ship = s.ships[foe].find(ship => ship.includes(at));
    s.last = at;
    if (!ship) { seen[at] = 1; s.t = foe; s.log = `${square(at)} — 💧 мимо`; return; }
    seen[at] = 2; s.log = `${square(at)} — 🔥 попадание`;
    if (ship.every(x => seen[x] === 2)) {
      for (const x of ship) { for (const y of around(x)) if (!seen[y]) seen[y] = 1; seen[x] = 3; }
      s.log = `${square(at)} — ☠️ корабль потоплен`;
    }
  },
  view(s, name, done) {
    if (!s.ready.every(Boolean)) return {
      text: 'Корабли уже расставлены. Посмотрите свой флот, при желании смешайте и жмите «К бою!».',
      rows: [[['👀 Мой флот', 'fleet'], ['🎲 Смешать', 'mix']], [['⚔️ К бою!', 'ready', GREEN]]]
    };
    const me = s.t, foe = 1 - me;
    return {
      text: `Картинка — поле игрока ${name(me)}, кнопки — поле игрока ${name(foe)}.\n\n${picture(s, me, done)}${s.log ? `\n\nПоследний выстрел: ${s.log}` : ''}`,
      ask: 'стреляйте по кнопкам',
      rows: [...chunk(s.seen[foe].map((v, at) => [v ? LOOK[v] : BLANK, `${at}`, v > 1 ? RED : at === s.last && v === 1 && BLUE]), 8), [['👀 Мой флот', 'fleet']]]
    };
  },
  over(s) {
    const lost = [0, 1].find(i => !left(s, i));
    return lost === undefined ? null : { win: [1 - lost] };
  }
};

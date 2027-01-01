/* Реверси (Отелло) 8×8 */
import { BLANK, BLUE, GREEN, cell, chunk, inside, range } from './kit.js';

/* Фишки соперника, которые перевернутся, если игрок i сходит на at */
export function flips(b, i, at) {
  if (b[at]) return [];
  const res = [];
  for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) {
    if (!dr && !dc) continue;
    const run = [];
    let r = (at >> 3) + dr, c = (at & 7) + dc;
    for (; inside(r, c) && b[r * 8 + c] === 2 - i; r += dr, c += dc) run.push(r * 8 + c);
    if (inside(r, c) && b[r * 8 + c] === i + 1) res.push(...run);
  }
  return res;
}
export const moves = (b, i) => range(64).filter(at => flips(b, i, at).length);
const count = s => [1, 2].map(v => s.b.filter(x => x === v).length);

export const reversi = {
  emoji: '🔵', title: 'Реверси', players: [2, 2], badges: ['🔵', '🟡'],
  hint: 'Зажмите фишки соперника между своими, и они перевернутся. Возможные ходы зелёные.',
  rules: 'Ставьте фишку так, чтобы зажать фишки соперника между своими по прямой или диагонали: они <b>перевернутся</b> и станут вашими. Возможные ходы подсвечены зелёным. Нет ходов — очередь переходит сопернику. В конце побеждает тот, у кого фишек больше.',
  start() {
    const b = Array(64).fill(0);
    b[28] = b[35] = 1; b[27] = b[36] = 2;
    return { b, t: 0, last: -1, skip: false, end: false };
  },
  turn: s => [s.t],
  score: count,
  press(s, i, a) {
    const at = cell(a, 64), turned = at < 0 ? [] : flips(s.b, i, at);
    if (!turned.length) return { no: 'Сюда нельзя: ход должен перевернуть хотя бы одну фишку' };
    for (const x of [at, ...turned]) s.b[x] = i + 1;
    s.last = at; s.skip = false;
    if (moves(s.b, 1 - i).length) s.t = 1 - i;
    else if (moves(s.b, i).length) s.skip = true;
    else s.end = true;
  },
  view(s, name, done) {
    const can = done ? [] : moves(s.b, s.t);
    return {
      text: s.skip ? `У игрока ${name(1 - s.t)} нет ходов, очередь пропущена.` : '',
      rows: chunk(s.b.map((v, at) => [v ? this.badges[v - 1] : can.includes(at) ? '•' : BLANK, `${at}`,
        can.includes(at) ? GREEN : at === s.last && BLUE]), 8)
    };
  },
  over(s) {
    const [a, b] = count(s);
    return s.end ? { win: a === b ? [] : [a > b ? 0 : 1] } : null;
  }
};

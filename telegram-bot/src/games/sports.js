/* Пятиборье на анимированных кубиках Telegram: значение броска выбирает сам Telegram */
import { CHIPS, GREEN, byScore, range } from './kit.js';

/* Очки за выпавшее значение: 1 у дартса и боулинга — мимо, в баскетболе попадание от 4, в футболе от 3 */
const EVENTS = [
  { e: '🎲', name: 'Кубик', pts: v => v },
  { e: '🎯', name: 'Дартс', pts: v => v > 1 ? v : 0 },
  { e: '🎳', name: 'Боулинг', pts: v => v > 1 ? v : 0 },
  { e: '🏀', name: 'Баскетбол', pts: v => v > 3 ? 5 : 0 },
  { e: '⚽', name: 'Футбол', pts: v => v > 2 ? 5 : 0 }
];
const event = s => s.round < EVENTS.length ? EVENTS[s.round] : { ...EVENTS[0], name: 'Решающий бросок' };
const waits = s => range(s.on.length).filter(i => s.on[i] && s.duel[i] && s.now[i] === null);

/* Все бросили: следующий вид спорта, а после пятого при равенстве — решающий бросок среди лидеров */
function advance(s) {
  if (s.end || waits(s).length) return false;
  s.log.push([event(s).e, s.now.slice()]);
  s.round++; s.now = s.on.map(() => null);
  if (s.round < EVENTS.length) return true;
  const { win } = byScore(s), best = win.length ? win : range(s.on.length).filter(i => s.on[i]);
  if (best.length === 1) s.end = true; else s.duel = s.on.map((_, i) => best.includes(i));
  return true;
}

export const sports = {
  emoji: '🎲', title: 'Пятиборье', players: [2, 6], badges: CHIPS,
  hint: 'Пять видов спорта, по броску в каждом. Нажмите кнопку, и бот бросит за вас. Больше очков — победа.',
  rules: 'Пять раундов: 🎲 кубик, 🎯 дартс, 🎳 боулинг, 🏀 баскетбол и ⚽ футбол. В каждом у всех по одному броску, порядок любой. Кубик, дартс и боулинг дают до 6 очков, гол или мяч в корзине — 5. При равенстве лидеры бросают кубик ещё раз. Можно играть вшестером.',
  start: n => ({ round: 0, now: Array(n).fill(null), duel: Array(n).fill(true), on: Array(n).fill(true), score: Array(n).fill(0), log: [], t: -1, end: false }),
  turn: waits,
  score: s => s.score,
  press: (s, i, a) => a === 'go' ? { dice: event(s).e } : { no: 'Нажмите кнопку броска' },
  rolled(s, i, v) {
    const pts = event(s).pts(v);
    s.now[i] = pts; s.score[i] += pts;
    return advance(s);
  },
  view(s, name, done) {
    const ev = event(s), pts = v => v === null ? '·' : v ? `+${v}` : 'мимо';
    return {
      text: [
        ...s.log.map(([e, r]) => `${e}  ${r.map((v, i) => v === null ? '' : `${CHIPS[i]} ${pts(v)}`).filter(Boolean).join('   ')}`),
        done ? '' : `\n<b>${s.round < EVENTS.length ? `Раунд ${s.round + 1} из ${EVENTS.length}: ` : ''}${ev.name}</b> ${ev.e}`
      ].join('\n').trim(),
      rows: done ? [] : [[[`${ev.e} Бросить`, 'go', GREEN]]]
    };
  },
  over: s => s.end ? byScore(s) : null,
  drop(s, i) { s.on[i] = false; advance(s); }
};

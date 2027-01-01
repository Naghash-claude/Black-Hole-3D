/* Камень-ножницы-бумага до трёх побед */
import { range } from './kit.js';

const SIGNS = { r: '✊', s: '✌️', p: '✋' }, BEATS = { r: 's', s: 'p', p: 'r' };
const GOAL = 3;

export const rps = {
  emoji: '✌️', title: 'Камень-ножницы', players: [2, 2],
  hint: 'Выберите знак. Соперник увидит его, только когда выберет свой. Играем до трёх побед.',
  rules: 'Оба выбирают знак <b>втайне</b>: он откроется, когда выберет и соперник. Камень бьёт ножницы, ножницы — бумагу, бумага — камень. Играем до трёх побед.',
  start: () => ({ pick: ['', ''], score: [0, 0], log: [] }),
  turn: s => range(2).filter(i => !s.pick[i]),
  score: s => s.score,
  press(s, i, a) {
    if (!SIGNS[a]) return { no: 'Выберите камень, ножницы или бумагу' };
    s.pick[i] = a;
    const [x, y] = s.pick;
    if (!x || !y) return { soft: `Ваш знак ${SIGNS[a]}. Ждём соперника`, say: `Ваш знак ${SIGNS[a]}. Ждём соперника` };
    const win = x === y ? -1 : BEATS[x] === y ? 0 : 1;
    if (win >= 0) s.score[win]++;
    s.log.push([x, y, win]); s.pick = ['', ''];
  },
  view: (s, name) => ({
    text: [
      ...s.log.slice(-5).map(([x, y, win]) => `${SIGNS[x]} — ${SIGNS[y]}  ${win < 0 ? 'ничья' : `очко: ${name(win)}`}`),
      s.score.includes(GOAL) ? '' : `\n<b>Раунд ${s.log.length + 1}</b>`
    ].join('\n').trim(),
    rows: [Object.entries(SIGNS).map(([a, sign]) => [sign, a])]
  }),
  over: s => s.score.includes(GOAL) ? { win: [s.score.indexOf(GOAL)] } : null
};

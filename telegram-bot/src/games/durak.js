/* Подкидной дурак на 2–4 человек, колода 36 карт */
import { BLUE, CHIPS, GREEN, RED, chunk, plural, range, shuffle } from './kit.js';

/* Карта — два знака: достоинство и масть, например TS — десятка пик */
const RANKS = '6789TJQKA', SUITS = 'SCDH';
/* Чёрные масти — обычными знаками: чёрная картинка на тёмной теме не видна */
const SUIT = { S: '♠\uFE0E', C: '♣\uFE0E', D: '♦\uFE0F', H: '♥\uFE0F' }, FACE = { T: '10', J: 'В', Q: 'Д', K: 'К', A: 'Т' };
export const show = c => (FACE[c[0]] || c[0]) + SUIT[c[1]];
const beats = (low, top, trump) => top[1] === low[1] ? RANKS.indexOf(top[0]) > RANKS.indexOf(low[0]) : top[1] === trump;
/* Козыри в руке справа, внутри масти по старшинству */
const sorted = (hand, trump) => [...hand].sort((a, b) =>
  (a[1] === trump) - (b[1] === trump) || SUITS.indexOf(a[1]) - SUITS.indexOf(b[1]) || RANKS.indexOf(a[0]) - RANKS.indexOf(b[0]));

const after = (s, i) => { do i = (i + 1) % s.hands.length; while (!s.hands[i].length); return i; };
/* Непобитая карта. Она всегда одна: следующую подкидывают, только когда отбита прошлая */
const open = s => s.take || !s.table.length || s.table.at(-1)[1] ? null : s.table.at(-1)[0];
const fits = (s, c) => !s.table.length || s.table.flat().some(x => x && x[0] === c[0]);
/* Кто ещё может подкинуть: есть подходящая карта, не сказал «бито», и отбивающемуся есть чем отвечать */
const adders = s => s.table.length >= s.cap ? [] : range(s.hands.length).filter(i => i !== s.d && !s.pass[i] && s.hands[i].some(c => fits(s, c)));

/* Кон закончен: карты уходят в отбой или к тому, кто взял, все добирают до шести */
function settle(s) {
  if (!s.table.length || open(s) || adders(s).length) return;
  const cards = s.table.flat().filter(Boolean), n = s.hands.length, took = s.take;
  if (took) s.hands[s.d].push(...cards);
  s.log = took ? [s.d, cards.length] : [-1, cards.length];
  // добирают по кругу от ходившего, отбивавшийся — последним
  for (const i of [...range(n).map(k => (s.a + k) % n).filter(i => i !== s.d), s.d])
    while (s.hands[i].length < 6 && s.deck.length) s.hands[i].push(s.deck.pop());
  s.table = []; s.take = false; s.pass = s.pass.map(() => false);
  const alive = range(n).filter(i => s.hands[i].length);
  if (alive.length < 2) { s.end = true; s.fool = alive.length ? alive[0] : -1; return; }
  s.a = took || !s.hands[s.d].length ? after(s, s.d) : s.d;
  s.d = after(s, s.a);
  s.cap = Math.min(6, s.hands[s.d].length);
}

export const durak = {
  emoji: '🃏', title: 'Дурак', players: [2, 4], badges: CHIPS, free: /^hand$/, loser: '🤡 Дурак',
  hint: '«Мои карты» видите только вы. Нажмите на карту, чтобы сходить, отбиться или подкинуть.',
  rules: 'Подкидной дурак, 36 карт, козырь открыт. Нажмите <b>«Мои карты»</b>: их увидите только вы, там же выбирайте, чем ходить. Отбивайтесь старшей картой той же масти или козырем. Подкидывать можно карты того же достоинства, что уже на столе, всего не больше шести. Не отбились — берёте всё. Кто остался с картами последним, тот дурак. Можно играть втроём и вчетвером.',
  start(n, rnd) {
    const deck = shuffle([...RANKS].flatMap(r => [...SUITS].map(m => r + m)), rnd);
    const hands = range(n).map(() => deck.splice(-6)), trump = deck[0][1];
    // первым ходит тот, у кого младший козырь
    const low = range(n).map(i => Math.min(...hands[i].filter(c => c[1] === trump).map(c => RANKS.indexOf(c[0])), 99));
    const a = low.indexOf(Math.min(...low)), d = (a + 1) % n;
    return { deck, trump, low: deck[0], hands, table: [], a, d, cap: 6, take: false, pass: Array(n).fill(false), log: null, slots: false, end: false, fool: -1 };
  },
  turn: s => s.end ? [] : !s.table.length ? [s.a] : open(s) ? [s.d] : adders(s),
  score: s => s.hands.map(h => plural(h.length, 'карта', 'карты', 'карт')),
  press(s, i, a) {
    if (a === 'hand') return { hand: true, peek: true };
    if (a === 'take') {
      if (i !== s.d || !open(s)) return { no: 'Сейчас нечего брать' };
      s.take = true; settle(s); return;
    }
    if (a === 'pass') {
      if (i === s.d || !s.table.length) return { no: 'Сначала нужно сходить' };
      s.pass[i] = true; settle(s); return;
    }
    // c6S — карта, s3 — третья карта в руке по порядку (когда карты показаны окном)
    const hand = s.hands[i], card = /^s\d{1,2}$/.test(a) ? sorted(hand, s.trump)[a.slice(1) - 1] : a.slice(1);
    if (!/^[cs]/.test(a) || !hand.includes(card)) return { no: 'Этой карты у вас нет' };
    const foe = open(s);
    if (i === s.d) {
      if (!beats(foe, card, s.trump)) return { no: `${show(card)} не бьёт ${show(foe)}` };
      s.table.at(-1)[1] = card;
      s.pass = s.pass.map(() => false);
    } else {
      if (!fits(s, card)) return { no: 'Подкинуть можно только то, что уже есть на столе по достоинству' };
      s.table.push([card, null]);
    }
    hand.splice(hand.indexOf(card), 1);
    settle(s);
  },
  /* Карты игрока: сообщение, которое видит только он, и запасной вариант — окно с номерами */
  hand(s, i) {
    const cards = sorted(s.hands[i], s.trump);
    return {
      text: `🃏 <b>Ваши карты</b>, козырь ${SUIT[s.trump]}\n${cards.length ? 'Нажмите на карту, когда ваш ход. Это сообщение видите только вы.' : 'Карт больше нет, вы вышли из игры!'}`,
      rows: chunk(cards.map(c => [show(c), `c${c}`, c[1] === s.trump && BLUE]), 6),
      plain: cards.length ? `Козырь ${SUIT[s.trump]}. Нажмите номер карты.\n${cards.map((c, k) => `${k + 1})${show(c).replace(/[\uFE0E\uFE0F]/, '')}`).join(' ')}` : 'Карт больше нет, вы вышли из игры!'
    };
  },
  view(s, name, done) {
    const foe = open(s), add = adders(s);
    return {
      text: [
        `Козырь ${SUIT[s.trump]}, ${s.deck.length ? `в колоде ${s.deck.length}, последняя ${show(s.low)}` : 'колода пуста'}`,
        s.hands.length > 2 && !done ? `${name(s.a)} ⚔️ → 🛡 ${name(s.d)}` : '',
        s.table.length ? `\nНа столе:\n${s.table.map(([x, y]) => `${show(x)} ← ${y ? show(y) : s.take ? 'берёт' : '❓'}`).join('\n')}`
          : s.log ? `\n${s.log[0] < 0 ? 'Бито!' : `${plural(s.log[1], 'карта', 'карты', 'карт')} у игрока ${name(s.log[0])}`}` : ''
      ].filter(Boolean).join('\n').trim(),
      ask: foe ? 'отбивайтесь' : s.table.length ? s.take ? 'можно подкинуть вдогонку' : 'подкидывайте или бито' : 'ходите',
      rows: done ? [] : [
        [['🃏 Мои карты', 'hand', BLUE]],
        ...foe ? [[['✋ Беру', 'take', RED]]] : s.table.length && add.length ? [[[s.take ? '👌 Хватит' : '👌 Бито', 'pass', GREEN]]] : [],
        ...s.slots ? chunk(range(Math.max(...s.hands.map(h => h.length))).map(k => [`${k + 1}`, `s${k + 1}`]), 8) : []
      ]
    };
  },
  over: s => s.end ? { win: s.fool < 0 ? [] : range(s.hands.length).filter(i => i !== s.fool), why: s.fool < 0 ? 'карты кончились у обоих' : '' } : null,
  drop(s, i) { s.end = true; s.fool = i; }
};

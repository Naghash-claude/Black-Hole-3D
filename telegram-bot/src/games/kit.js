/* Общие мелочи для игр.

   Как устроена игра. Состояние s — обычный JSON, игра меняет его на месте и ничего не знает о Telegram:
     start(n, rnd, now, memo, opt)  новое состояние на n игроков; нулевой ходит первым.
                          memo — что чат помнит об этой игре между партиями (какие слова уже были),
                          opt — выбранные настройки, если они у игры есть
     turn(s)              номера игроков, от которых ждём действия
     free                 какие действия можно нажимать не в свой ход (регулярное выражение)
     press(s, i, a, ctx)  игрок i нажал кнопку с действием a. Может вернуть
                            no    ход не принят, вот почему
                            say   короткая подсказка нажавшему
                            pop   окно, которое видит только нажавший
                            peek  игрок только посмотрел, это не ход
                            soft  изменилась только подсветка: если Telegram просит паузу, её можно не рисовать
                            look  изменился только вид доски, это не ход
                            fresh прислать доску новым сообщением, чтобы её заметили; это может вернуть и tick
                            hand  показать нажавшему его карты
                            dice  бросить анимированный кубик; значение придёт в rolled(s, i, value),
                                  он возвращает true, если раунд закончен
     view(s, name, done)  text, ask (подсказка к ходу) и rows — ряды кнопок [надпись, действие, цвет]
     score(s)             очки рядом с именами
     over(s)              null или { win: [номера], why }; пустой win — ничья
     drop(s, i, ctx)      игрок вышел, остальные продолжают (игры на троих и больше)
     hand(s, i)           карты игрока: text и rows для личного сообщения, plain для окна
     tick(s, ctx)         наступило время s.until
     hear(s, i, text, ctx)  игрок i ответил на доску текстом. Возвращает то же, что press, а ещё
                            skip  это просто разговор, не ход
                            early ход хороший, но сейчас ждём не его
     recap(s, name)       text и rows доски, которая закончена и остаётся в чате. Игра кладёт её в s.past,
                          движок показывает, обнуляет s.past и продолжает в новом сообщении
   Игра с настройками: tune — { ключ: [значения] }, usual — обычные значения, about(opt) — настройки одной строкой,
     label(opt, ключ) — значение словами, panel(opt) — guide (пояснения) и rows кнопок с действиями «номер=ключ»
     (поставить значение) и «=ключ» (только назвать его); первый ряд виден, даже когда пульт закрыт. Если есть настройка lang, то под ключом языка (hy) лежат title, hint и rules на нём,
     а движок говорит на нём же (text.js)
   Ещё поля: players [от, до], badges — значки игроков, hint — подсказка до 120 знаков, rules — правила,
   canDraw — можно предложить ничью, timed — время идёт само, loser — как назвать проигравшего */

export const RED = 'danger', GREEN = 'success', BLUE = 'primary';
export const CHIPS = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠', '🟤', '⚪', '🔶', '🔷'];
/* Пустая кнопка и кнопка, которая ничего не делает */
export const BLANK = ' ', NOOP = 'x';

export const range = n => [...Array(n).keys()];
export const chunk = (a, n) => range(Math.ceil(a.length / n)).map(i => a.slice(i * n, i * n + n));
export const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];
export const shuffle = (a, rnd) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
export const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : many}`;
};

/* Данные кнопки может подделать кто угодно, поэтому номер клетки всегда проверяем */
export const cell = (a, n) => /^\d{1,3}$/.test(a) && +a < n ? +a : -1;
/* Поле 8×8: строки сверху вниз, как на экране. a1 — слева внизу */
export const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
export const square = at => 'abcdefgh'[at & 7] + (8 - (at >> 3));

/* Очередь для нескольких человек: on[i] — игрок ещё за столом, t — чей ход */
export const next = s => { if (s.on.some(Boolean)) do s.t = (s.t + 1) % s.on.length; while (!s.on[s.t]); };
export const drop = (s, i) => { s.on[i] = false; if (s.t === i) next(s); };
/* Победа по очкам. Если поровну у всех, это ничья */
export const byScore = s => {
  const seated = range(s.on.length).filter(i => s.on[i]), max = Math.max(...seated.map(i => s.score[i]));
  const win = seated.filter(i => s.score[i] === max);
  return { win: win.length > 1 && win.length === seated.length ? [] : win };
};

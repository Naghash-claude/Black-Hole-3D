/* Общее для тестов: предсказуемая случайность и проверка, что Telegram примет такое сообщение */
import assert from 'node:assert/strict';

export const dice = (seed = 1) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

/* Разметка HTML: теги закрыты по порядку, посторонних тегов и голых < & нет. Возвращает текст без разметки */
export function plain(html) {
  const open = [];
  const text = html.replace(/<(\/?)([a-z]+)([^<>]*)>/g, (all, close, tag, rest) => {
    assert.ok(['b', 'i', 'code', 'a', 'blockquote'].includes(tag), `лишний тег ${all}`);
    if (close) assert.equal(open.pop(), tag, `не тот закрывающий тег в: ${html}`); else open.push(tag);
    if (!close && rest) assert.match(rest, /^ (href="(tg:\/\/user\?id=\d+|https:\/\/[^"]+)"|expandable)$/);
    return '';
  });
  assert.deepEqual(open, [], `тег не закрыт: ${html}`);
  assert.ok(!/<|>|&(?!amp;|lt;|gt;)/.test(text), `неэкранированный знак: ${html}`);
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/* Следы ошибок в тексте, который увидят люди */
export const clean = text => assert.doesNotMatch(text, /undefined|null|NaN|\[object/, `мусор в тексте: ${text}`);

/* Ограничения Telegram на сообщение с кнопками */
export function fits({ text, reply_markup }) {
  const flat = plain(text).trim(), keys = (reply_markup?.inline_keyboard || []).flat();
  clean([flat, ...keys.map(k => k.text)].join('\n'));
  assert.ok(flat.length > 0 && flat.length <= 4096, `длина текста ${flat.length}`);
  assert.ok(keys.length <= 100, `кнопок ${keys.length}`);
  for (const row of reply_markup?.inline_keyboard || []) assert.ok(row.length > 0 && row.length <= 8, `в ряду ${row.length}`);
  for (const k of keys) {
    assert.ok(typeof k.text === 'string' && k.text.length > 0 && k.text.length <= 64, `надпись ${JSON.stringify(k)}`);
    assert.ok(k.url || Buffer.byteLength(k.callback_data) > 0 && Buffer.byteLength(k.callback_data) <= 64, `данные ${JSON.stringify(k)}`);
    assert.ok(k.style === undefined || ['danger', 'success', 'primary'].includes(k.style), `цвет ${k.style}`);
  }
}

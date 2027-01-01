/* Слова для игр, где их набирают по буквам: какие загадывать и какие принимать */
import { ABC, read } from './abc.js';
import RU from './data/lexicon-ru.js';
import HY from './data/lexicon-hy.js';
import WIKI from './data/lexicon-hy-wiki.js';
import { MODERN, SECRETS } from './data/secrets.js';

const list = (lang, text) => text.trim().split(/\s+/).map(w => read(lang, w)[0]);
/* Списки раскладываем при первом обращении: чату, где играют в шахматы, они не нужны */
const once = make => { const done = {}; return lang => done[lang] ??= make(lang); };

const bySize = once(lang => {
  const sizes = {};
  for (const w of list(lang, SECRETS[lang])) (sizes[w.length] ??= []).push(w);
  return sizes;
});
const more = once(lang => new Set([...list(lang, SECRETS[lang]), ...list(lang, MODERN[lang]), ...lang === 'hy' ? list(lang, WIKI) : []]));

/* Слова, которые можно загадать */
export const secrets = (lang, size) => bySize(lang)[size];

/* Словарь лежит строкой: это автомат, где общие начала и концы слов записаны один раз. Ветка — четыре знака, в них число:
   номер первой ветки следующего узла, буква, последняя ли это ветка узла и кончается ли на ней слово.
   Пишет такие строки tools/lexicon.mjs */
const TREE = { ru: RU, hy: HY };
const digit = (s, i) => { const c = s.charCodeAt(i); return c === 126 ? 52 : c - 40; };   // 52 пришлось бы на обратную косую черту
const branch = (s, k) => ((digit(s, 4 * k) * 86 + digit(s, 4 * k + 1)) * 86 + digit(s, 4 * k + 2)) * 86 + digit(s, 4 * k + 3);

export function known(lang, word) {
  if (more(lang).has(word)) return true;
  const s = TREE[lang], path = [...word].map(c => ABC[lang].indexOf(c));
  let at = 1;
  for (const [k, letter] of path.entries()) {
    let v = branch(s, at);
    while ((v >> 2 & 63) !== letter) { if (v & 2) return false; v = branch(s, ++at); }
    if (k === path.length - 1) return !!(v & 1);
    if (!(at = v >> 8)) return false;
  }
  return false;
}

/* Собирает словари для «Вордли»: какие слова бот принимает. Запускать нужно, только если меняются исходные словари.

     npm pack dictionary-ru@3.0.0 dictionary-hy@2.0.0     и распаковать каждый архив в свою папку
     git clone https://github.com/unimorph/hye            армянские слова из Викисловаря
     node tools/lexicon.mjs <папка dictionary-ru> <папка dictionary-hy> <файл hye/hye>

   Словари Hunspell — это основы и правила окончаний. Скрипт раскрывает их во все формы от 3 до 8 букв
   и сворачивает в автомат: общие начала и концы слов хранятся один раз. Как его читать, видно в src/lexicon.js */
import { readFileSync, writeFileSync } from 'node:fs';
import { ABC, read } from '../src/abc.js';
import { SECRETS, MODERN } from '../src/data/secrets.js';

const [ruDir, hyDir, wiki] = process.argv.slice(2);
if (!wiki) throw new Error('нужны три пути, см. начало файла');
const fits = w => w.length > 2 && w.length < 9;
/* Имена пишутся с большой буквы, их не берём */
const plain = w => w && w[0] === w[0].toLowerCase();

function forms(lang, dir) {
  const lines = ext => readFileSync(`${dir}/index.${ext}`, 'utf8').split(/\r?\n/), aff = lines('aff');
  const long = aff.some(l => /^FLAG\s+long/.test(l)), flags = s => !s ? [] : long ? s.match(/../gs) || [] : [...s];
  const stub = aff.find(l => l.startsWith('NEEDAFFIX'))?.split(/\s+/)[1];   // такая основа сама по себе не слово
  const rules = {};
  for (const l of aff) {
    const [type, name, cut, rest = '', cond = '.'] = l.trim().split(/\s+/);
    if (type !== 'SFX' && type !== 'PFX') continue;
    if (!rules[name]) { rules[name] = { tail: type === 'SFX', cross: cut === 'Y', list: [] }; continue; }   // заголовок группы
    const [add, more] = rest.split('/'), real = cond !== '.' && cond[0] !== '#';
    rules[name].list.push({ cut: cut === '0' ? '' : cut, add: add === '0' ? '' : add, more: flags(more), on: real && new RegExp(rules[name].tail ? `${cond}$` : `^${cond}`) });
  }
  const apply = (w, f) => rules[f].list.flatMap(({ cut, add, more, on }) =>
    on && !on.test(w) || !(rules[f].tail ? w.endsWith(cut) : w.startsWith(cut)) ? []
      : [[rules[f].tail ? w.slice(0, w.length - cut.length) + add : add + w.slice(cut.length), more]]);
  // правило отрезает не больше reach знаков, поэтому из слишком длинного короткое уже не выйдет
  const reach = Math.max(...Object.values(rules).flatMap(r => r.list.map(x => x.cut.length)));
  const short = (w, steps) => w.length - (w.match(/ու|եւ/g) || []).length - steps * reach < 9;
  const all = new Set(), put = w => { if (short(w, 0)) { const [x] = read(lang, w); if (x && fits(x)) all.add(x); } };
  for (const line of lines('dic').slice(1)) {
    const entry = line.trim().split(/\s+/)[0], at = entry.search(/(?<!\\)\//), w = at < 0 ? entry : entry.slice(0, at);
    if (!plain(w) || !short(w, 2)) continue;
    const own = flags(at < 0 ? '' : entry.slice(at + 1)), fl = own.filter(f => rules[f]), heads = fl.filter(f => !rules[f].tail);
    // основа; основа с окончанием; то же со вторым окончанием или приставкой
    const list = own.includes(stub) ? [] : [[w, true]];
    for (const f of fl) if (rules[f].tail) for (const [x, more] of apply(w, f)) {
      list.push([x, rules[f].cross]);
      if (short(x, 1)) for (const m of more) if (rules[m]) for (const [y] of apply(x, m)) if (rules[m].tail) list.push([y, rules[f].cross]); else put(y);
    }
    for (const [x] of list) put(x);
    for (const p of heads) {
      for (const [x, cross] of list) if (x === w || cross && rules[p].cross) for (const [y] of apply(x, p)) put(y);
      for (const [x, more] of apply(w, p)) for (const m of more) if (rules[m]) for (const [y] of apply(x, m)) put(y);
    }
  }
  return all;
}

/* Слова по алфавиту → минимальный автомат → строка: на ветку четыре знака из 86 */
function pack(words, abc) {
  const order = c => String.fromCharCode(65 + abc.indexOf(c)), list = [...words].map(w => [...w].map(order).join('')).sort();
  const node = () => ({ end: 0, kids: [], id: 0 }), known = new Map(), root = node();
  let path = [root], last = '';
  const close = depth => {
    while (path.length > depth + 1) {
      const n = path.pop(), key = `${n.end}${n.kids.map(([c, k]) => c + k.id)}`;
      if (!known.has(key)) { n.id = known.size + 1; known.set(key, n); }
      path.at(-1).kids.at(-1)[1] = known.get(key);
    }
  };
  for (const w of list) {
    let same = 0;
    while (w[same] && w[same] === last[same]) same++;
    close(same);
    for (const c of w.slice(same)) { const n = node(); path.at(-1).kids.push([c, n]); path.push(n); }
    path.at(-1).end = 1; last = w;
  }
  close(0);
  // нулевая ветка пустая: «идти некуда»; корень начинается с первой
  const nodes = [root, ...known.values()].filter(n => n.kids.length);
  let at = 1, out = '((((';
  for (const n of nodes) { n.at = at; at += n.kids.length; }
  for (const n of nodes) for (const [k, [c, to]] of n.kids.entries()) {
    let v = (((to.at || 0) * 64 + c.charCodeAt(0) - 65) * 2 + +(k === n.kids.length - 1)) * 2 + to.end, s = '';
    for (let i = 0; i < 4; i++) { const d = 40 + v % 86; s = String.fromCharCode(d === 92 ? 126 : d) + s; v = Math.floor(v / 86); }
    if (v) throw new Error('номер ветки не помещается');
    out += s;
  }
  return out;
}

const save = (name, head, data) => { writeFileSync(new URL(`../src/data/${name}.js`, import.meta.url), `/* ${head} */\nexport default '${data}';\n`); console.log(name, `${Math.round(data.length / 1024)} КБ`); };
const count = n => n.toString().replace(/\B(?=(\d{3})+$)/g, ' ');

const ru = forms('ru', ruDir);
save('lexicon-ru', `Русские слова от 3 до 8 букв во всех формах, ${count(ru.size)}. Как это прочесть, видно в ../lexicon.js.
   Собрано скриптом tools/lexicon.mjs из словаря dictionary-ru 3.0.0, это изменённая версия исходного словаря.

   ${readFileSync(`${ruDir}/license`, 'utf8').split(/\n-+\n/).at(-1).replace(/^\* (?=Copyright)/, '').trim().replace(/\n(?=.)/g, '\n   ')}`, pack(ru, ABC.ru));

const hy = forms('hy', hyDir);
save('lexicon-hy', `Армянские слова от 3 до 8 букв во всех формах, ${count(hy.size)}. Как это прочесть, видно в ../lexicon.js.
   Собрано скриптом tools/lexicon.mjs из словаря dictionary-hy 2.0.0 (https://github.com/wooorm/dictionaries, источник araktransfer).
   Исходный словарь доступен на условиях GPL 2.0, LGPL 2.1 или MPL 1.1 на выбор; этот файл — на условиях MPL 1.1:
   https://www.mozilla.org/MPL/1.1/`, pack(hy, ABC.hy));

/* Викисловарь знает заимствования, которых в словаре Hunspell нет. Грубые слова здесь ни к чему */
const RUDE = /^(գանդոն|քաք|մինետ|չաթլա|օրգազմ|օնանիզմ|սպերմ|էրեկցի|ծլիկ|թլիփ|սեքս$)/;
const own = new Set(Object.values({ a: SECRETS.hy, b: MODERN.hy }).join(' ').trim().split(/\s+/).map(w => read('hy', w)[0]));
const extra = [...new Set(readFileSync(wiki, 'utf8').split('\n').map(l => l.split('\t')[0]).filter(w => plain(w) && !RUDE.test(w)))]
  .filter(w => { const [x] = read('hy', w); return x && fits(x) && !hy.has(x) && !own.has(x); }).sort();
save('lexicon-hy-wiki', `Ещё ${count(extra.length)} армянских слов, которых нет в lexicon-hy.js: в основном заимствования и разговорные.
   Взяты из Викисловаря (https://en.wiktionary.org) через UniMorph (https://github.com/unimorph/hye).
   Отобраны скриптом tools/lexicon.mjs. Лицензия CC BY-SA 3.0: https://creativecommons.org/licenses/by-sa/3.0/`, extra.join(' '));

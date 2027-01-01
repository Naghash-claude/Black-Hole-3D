/* Вызов методов Telegram Bot API */

export class TgError extends Error {
  constructor(method, r) {
    super(`${method}: ${r.error_code} ${r.description}`);
    this.code = r.error_code;
    this.text = r.description || '';
    this.wait = r.parameters?.retry_after || 0;  // сколько секунд Telegram просит подождать
  }
}

export const caller = token => async (method, body = {}) => {
  let r;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15e3)
    });
    r = await res.json();
  } catch (e) {
    r = { error_code: 0, description: `нет связи (${e.name})` };  // сам текст ошибки не берём: в нём бывает адрес с токеном
  }
  if (!r.ok) throw new TgError(method, r);
  return r.result;
};

export const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/* Имя в сообщении: без переносов и невидимых знаков, которые переворачивают текст */
export const nameOf = u => [...(u.first_name || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, 20).join('') || 'Игрок';
export const log = (message, more) => console.error(JSON.stringify({ message, ...more }));
/* Отказ Telegram понятен и без стека, а свою ошибку без него не найти */
export const why = e => e instanceof TgError ? e.message : e.stack;

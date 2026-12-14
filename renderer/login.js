import { $, esc } from './core.js';

// Экран входа: код на экране, подтверждение с телефона в Telegram.
export function showLogin(root, onDone) {
  let timer = null, poll = null, left = 0, total = 300, alive = true;

  const clear = () => { clearInterval(timer); clearInterval(poll); };
  const draw = (code, err) => {
    const C = 2 * Math.PI * 36;
    const frac = total ? left / total : 0;
    const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
    root.innerHTML = `<div class="login"><div class="card lcard">
      <div class="logo" style="margin:0 auto 14px;width:56px;height:56px;font-size:28px;border-radius:16px">Д</div>
      <div style="font-size:24px;font-weight:800">Дудка Smoke</div>
      <div class="muted" style="margin-top:4px">Панель управления магазином</div>
      <div class="code">${code ? esc(code.slice(0, 3) + ' ' + code.slice(3)) : '··· ···'}</div>
      ${code ? `<div class="ring"><svg width="84" height="84"><circle cx="42" cy="42" r="36" fill="none" stroke="#223040" stroke-width="6"/>
        <circle cx="42" cy="42" r="36" fill="none" stroke="url(#g)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/>
        <defs><linearGradient id="g"><stop offset="0" stop-color="#d946ef"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs></svg><b>${mm}:${ss}</b></div>` : ''}
      <div class="err">${esc(err || '')}</div>
      <ol class="steps">
        <li>Откройте магазин в Telegram на телефоне.</li>
        <li>Зайдите в управление, блок «Вход на компьютере».</li>
        <li>Введите код с этого экрана и нажмите «Подтвердить вход».</li>
      </ol>
      <button class="btn" id="renew" style="margin-top:22px">Обновить код</button></div></div>`;
    $('#renew', root).onclick = start;
  };

  async function start() {
    clear();
    draw('', '');
    let r;
    try { r = await window.dudka.loginStart(); } catch { r = { error: 'Нет связи с сервером' }; }
    if (!alive) return;
    if (r.error) { draw('', r.error + '. Повтор через 5 секунд…'); timer = setTimeout(start, 5000); return; }
    total = left = r.expiresIn || 300;
    draw(r.code, '');
    timer = setInterval(() => {
      left = Math.max(0, left - 1);
      draw(r.code, '');
    }, 1000);
    poll = setInterval(async () => {
      let s = 'pending';
      try { s = await window.dudka.loginPoll(); } catch { /* повтор */ }
      if (!alive) return;
      if (s === 'ok') { alive = false; clear(); onDone(); }
      else if (s === 'expired') start();
    }, 3000);
  }
  void start();
  return () => { alive = false; clear(); };
}

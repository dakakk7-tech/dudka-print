// Общие функции: запросы к серверу, двухэтапная проверка, звук, уведомления, помощники.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(Number(n) || 0)) + ' ₽';
export const pad = (n) => String(n).padStart(2, '0');
export const hm = (d) => { const x = new Date(d); return isNaN(x) ? '' : `${pad(x.getHours())}:${pad(x.getMinutes())}`; };
export const dt = (d) => { const x = new Date(d); return isNaN(x) ? '' : `${pad(x.getDate())}.${pad(x.getMonth() + 1)} ${hm(x)}`; };
export function ago(d) {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (!isFinite(s)) return '';
  if (s < 60) return 'только что';
  if (s < 3600) return Math.floor(s / 60) + ' мин назад';
  if (s < 86400) return Math.floor(s / 3600) + ' ч назад';
  return dt(d);
}

/* ---------- события ---------- */
const bus = new EventTarget();
export const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
export const on = (n, f) => { const h = (e) => f(e.detail); bus.addEventListener(n, h); return () => bus.removeEventListener(n, h); };

/* ---------- состояние ---------- */
export const state = {
  role: null,
  online: true,
  sound: localStorage.getItem('dudka-sound') !== '0',
  counts: {},      // заказы по статусам
  waiting: 0,      // обращения, ждущие ответа
  can: { orders: true, support: true, map: true },
};
export function setSound(v) { state.sound = v; localStorage.setItem('dudka-sound', v ? '1' : '0'); pushPref('me', 'sound', v ? '1' : '0'); }

/* ---------- запросы ---------- */
export class ApiErr extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
/* SMOOTH_V1: список перерисовывается только если изменился, не дёргает прокрутку и не мигает анимацией */
export function smart(el) {
  if (!el || el.__smart) return el;
  el.__smart = true;
  const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() { return d.get.call(this); },
    set(v) {
      if (this.__h === v) return;
      const st = this.scrollTop;
      d.set.call(this, v);
      this.scrollTop = st;
      if (this.__h !== undefined) this.classList.add('noanim');
      this.__h = v;
    },
  });
  return el;
}
export function setCalm(v) { try { localStorage.setItem('dudka-calm', v ? '1' : '0'); } catch (e) {} document.documentElement.classList.toggle('calm', !!v); pushPref('me', 'calm', v ? '1' : '0'); }
/* PREFS_V1: настройки и быстрые ответы общие для всех платформ (хранятся на сервере) */
export function pushPref(scope, key, value) {
  try { api('PUT', '/pc/prefs', { scope, key, value: typeof value === 'string' ? value : JSON.stringify(value) }).catch(() => {}); } catch (e) {}
}
export async function pullPrefs() {
  let d;
  try { d = await api('GET', '/pc/prefs'); } catch (e) { return; }
  const me = d.me || {}, all = d.all || {};
  try {
    if (me.sound !== undefined) {
      const v = me.sound === '1';
      if (state.sound !== v) { state.sound = v; localStorage.setItem('dudka-sound', v ? '1' : '0'); emit('sound-changed'); }
    } else pushPref('me', 'sound', state.sound ? '1' : '0');
    if (me.calm !== undefined) {
      const v = me.calm === '1';
      document.documentElement.classList.toggle('calm', v); localStorage.setItem('dudka-calm', v ? '1' : '0');
    } else if (localStorage.getItem('dudka-calm') === '1') pushPref('me', 'calm', '1');
    const loc = localStorage.getItem('dudka-cq');
    if (all.quick !== undefined) {
      if (loc !== all.quick) { localStorage.setItem('dudka-cq', all.quick); emit('quick-changed'); }
    } else if (loc) pushPref('all', 'quick', loc);
    // PRINT_SYNC_V1: размер этикетки и реквизиты общие для всех компьютеров
    const ls = localStorage.getItem('dudka-label');
    if (all.labelsize !== undefined) { if (ls !== all.labelsize) localStorage.setItem('dudka-label', all.labelsize); } else if (ls) pushPref('all', 'labelsize', ls);
    const sl = localStorage.getItem('dudka-seller');
    if (all.seller !== undefined) { if (sl !== all.seller) localStorage.setItem('dudka-seller', all.seller); } else if (sl) pushPref('all', 'seller', sl);
  } catch (e) {}
}
try { if (localStorage.getItem('dudka-calm') === '1') document.documentElement.classList.add('calm'); } catch (e) {}
let twofaPromise = null;

export async function api(method, path, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try {
      r = await window.dudka.api(method, path, body);
    } catch {
      setOnline(false);
      // CACHE_V1: при пропаже связи читающие запросы отдают последние данные этого сеанса (в памяти окна, на диск не пишутся)
      if (method === 'GET') { try { const c = sessionStorage.getItem('dudka-c:' + path); if (c) return JSON.parse(c); } catch (e) {} }
      throw new ApiErr(0, 'Нет связи с сервером', 'NETWORK');
    }
    setOnline(true);
    if (r.ok) {
      if (method === 'GET') { try { const j = JSON.stringify(r.data); if (j && j.length < 300000) sessionStorage.setItem('dudka-c:' + path, j); } catch (e) {} }
      return r.data;
    }
    const d = r.data || {};
    const code = d.code || d.error;
    if (r.status === 401 || code === 'AUTH_PC_EXPIRED') {
      emit('logout');
      throw new ApiErr(401, 'Вход устарел', 'AUTH_PC_EXPIRED');
    }
    if (code === 'TWO_FA_REQUIRED' && attempt === 0) {
      await askTwoFa();
      continue;
    }
    if (code === 'TWO_FA_SETUP') emit('twofa-setup');
    throw new ApiErr(r.status, d.message || d.error || 'Ошибка ' + r.status, code);
  }
  throw new ApiErr(403, 'Нужен код подтверждения', 'TWO_FA_REQUIRED');
}
function setOnline(v) { if (state.online !== v) { state.online = v; emit('online', v); } }

/* ---------- двухэтапная проверка ---------- */
function askTwoFa() {
  if (twofaPromise) return twofaPromise;
  twofaPromise = new Promise((resolve, reject) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="card modal"><h2>Код подтверждения</h2>
      <div class="muted">Введите 6 цифр из приложения-аутентификатора. Повторно спросим при смене IP или через 24 часа.</div>
      <input class="input otp" maxlength="6" inputmode="numeric" autocomplete="off" placeholder="••••••">
      <div class="err" id="oerr"></div>
      <div style="display:flex;gap:10px;margin-top:10px"><button class="btn primary" id="ook" style="flex:1;justify-content:center">Войти</button>
      <button class="btn" id="ono">Отмена</button></div></div>`;
    document.body.appendChild(ov);
    const inp = $('.otp', ov), err = $('#oerr', ov), ok = $('#ook', ov);
    inp.focus();
    const done = (fn) => { ov.remove(); twofaPromise = null; fn(); };
    const submit = async () => {
      const code = inp.value.replace(/\D/g, '');
      if (code.length !== 6) { err.textContent = 'Введите 6 цифр'; return; }
      ok.disabled = true; err.textContent = '';
      try {
        const r = await window.dudka.api('POST', '/2fa/verify', { code });
        if (r.ok && r.data?.pass) { await window.dudka.setPass(r.data.pass); done(resolve); return; }
        if ((r.data?.code || r.data?.error) === 'TWO_FA_SETUP') { emit('twofa-setup'); done(() => reject(new ApiErr(403, 'Включите двухэтапную проверку', 'TWO_FA_SETUP'))); return; }
        err.textContent = r.data?.message || r.data?.error || 'Неверный код';
      } catch { err.textContent = 'Нет связи с сервером'; }
      ok.disabled = false; inp.select();
    };
    ok.onclick = submit;
    inp.oninput = () => { inp.value = inp.value.replace(/\D/g, ''); if (inp.value.length === 6) submit(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    $('#ono', ov).onclick = () => done(() => reject(new ApiErr(403, 'Отменено', 'TWO_FA_REQUIRED')));
  });
  return twofaPromise;
}

/* ---------- звук и уведомления ---------- */
let ac;
export function chime(kind = 'order') {
  if (!state.sound) return;
  try {
    ac ||= new AudioContext();
    const t = ac.currentTime;
    const notes = kind === 'order' ? [880, 1175, 1480] : [660, 880];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.15;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.22, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.55);
      o.connect(g).connect(ac.destination);
      o.start(s); o.stop(s + 0.6);
    });
  } catch { /* звук недоступен */ }
}
export function notify(title, body, tag) {
  try {
    const n = new Notification(title, { body, tag, silent: true });
    n.onclick = () => window.dudka.focus();
  } catch { /* уведомления недоступны */ }
  window.dudka.attention().catch(() => {});
}
export function toast(title, text = '', kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<b>${esc(title)}</b><span>${esc(text)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = '.3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 6000);
}

/* ---------- опрос по таймеру ---------- */
export function every(ms, fn) {
  let stop = false, busy = false;
  const run = async () => {
    if (stop || busy) return;
    busy = true;
    try { await fn(); } catch { /* следующая попытка */ }
    busy = false;
  };
  void run();
  const t = setInterval(run, ms);
  return () => { stop = true; clearInterval(t); };
}

export const STATUS_NAME = { NEW: 'Новый', ACCEPTED: 'Принят', ASSEMBLING: 'Сборка', SHIPPED: 'Отгружен', COMPLETED: 'Выдан', CANCELLED: 'Отменён' };
export const NEXT = {
  NEW: ['ACCEPTED', 'Принять заказ'],
  ACCEPTED: ['ASSEMBLING', 'Начать сборку'],
  ASSEMBLING: ['SHIPPED', 'Отгрузить'],
  SHIPPED: ['COMPLETED', 'Завершить'],
};
export const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>',
  map: '<path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  out: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  bell: '<path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14a6.5 6.5 0 013.5 6"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  mute: '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>',
};
export const icon = (n) => `<svg viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;

/* THEME_V1: светлая и тёмная тема */
export function setTheme(light) { try { localStorage.setItem('dudka-light', light ? '1' : '0'); } catch (e) {} document.documentElement.classList.toggle('light', !!light); }
try { if (localStorage.getItem('dudka-light') === '1') document.documentElement.classList.add('light'); } catch (e) {}

// Дудка Печать: станция печати наклеек на доставку. PRINT_APP_V1
import { $, $$, api, esc, money, every, on, emit, state, toast, icon, chime, notify, pullPrefs, hm } from './core.js';
import { showLogin } from './login.js';
import { LEGAL_FOOT, bindLegal } from './legal.js'; // LEGAL_DOCS_API
import { printLabel, printLog, checkPrinter, labelPrinter, setLabelPrinter, LABEL_SIZES, labelSize, setLabelSize, stationOn, setStation,
  autoPrintOn, setAutoPrint, autoPrintLabel, runPrintQueue, sampleOrder, logPrint } from './print.js';

const root = $('#root');
let cur = 'queue', unmount = null, stops = [], lastPrinter = null;
try { if (!localStorage.getItem('dudka-print-init')) { setStation(true); setAutoPrint(true); localStorage.setItem('dudka-print-init', '1'); } } catch (e) {}

const slotOf = (c) => { const m = /⏰\s*(?:Доставка|Самовывоз):\s*([^\n]+)/.exec(c || ''); return m ? m[1].trim() : ''; };
const sw = (id, on_) => `<div class="sw ${on_ ? 'on' : ''}" id="${id}"><i></i></div>`;

/* ---------- экраны ---------- */
const VIEWS = {
  queue: { name: 'Очередь', ic: 'box', title: ['Очередь печати', 'Что напечатано и что печатается'], mount(box) {
    const draw = () => {
      const today = printLog.filter((x) => x.ok && x.at.toDateString() === new Date().toDateString()).length;
      const p = lastPrinter;
      box.innerHTML = `<div class="grid g3" style="margin-bottom:16px">
        <div class="card kpi ${p && p.ok ? '' : 'warn'}"><div class="t">Принтер</div><div class="n" style="font-size:20px">${p ? (p.ok ? 'На связи' : 'Проблема') : 'Проверяю…'}</div><div class="hint">${esc(p ? p.text : '')}</div></div>
        <div class="card kpi blue"><div class="t">Напечатано сегодня</div><div class="n" style="font-size:30px">${today}</div><div class="hint">наклеек на доставку</div></div>
        <div class="card kpi cy"><div class="t">Этикетка</div><div class="n" style="font-size:30px">${labelSize().replace('x', '×')}</div><div class="hint">мм · ${stationOn() ? 'принимаю печать с телефона' : 'приём с телефона выключен'}</div></div></div>
      <div class="card"><h3>Журнал печати</h3>${printLog.length ? printLog.map((x) => `<div class="row" style="display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)">
        <div class="pno">№${esc(x.num ?? '')}</div><div><b>${esc(x.who || 'Заказ')}</b><div class="muted" style="font-size:12px">${esc(x.src)} · ${hm(x.at)}</div></div>
        <span class="pill" style="margin-left:auto;${x.ok ? '' : 'background:rgba(244,63,94,.18);color:#f43f5e'}">${x.ok ? 'Напечатано' : 'Не вышло'}</span></div>`).join('') : '<div class="empty" style="padding:26px">Пока ничего не печаталось. Новые заказы на доставку напечатаются сами.</div>'}</div>`;
    };
    draw();
    const o1 = on('printlog', draw), o2 = on('printer', draw);
    return () => { o1(); o2(); };
  } },
  orders: { name: 'Заказы', ic: 'home', title: ['Заказы на доставку', 'Активные заказы: напечатать наклейку вручную'], mount(box) {
    let items = null;
    const draw = () => {
      box.innerHTML = items === null ? '<div class="spin" style="margin-top:60px"></div>' : `<div class="card" style="padding:6px 16px">${items.length ? items.map((o) => `<div style="display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)">
        <div class="pno">№${o.number}</div><div><b>${esc(o.customerName || o.user?.firstName || 'Клиент')}</b><div class="muted" style="font-size:12px">${money(o.total)}${slotOf(o.comment) ? ' · ⏰ ' + esc(slotOf(o.comment)) : ''}</div></div>
        <button class="btn primary" style="margin-left:auto" data-p="${esc(o.id)}">🖨 Напечатать</button></div>`).join('') : '<div class="empty" style="padding:30px">Сейчас нет активных заказов на доставку</div>'}</div>`;
      $$('[data-p]', box).forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { const o = await api('GET', '/admin/orders/' + encodeURIComponent(b.dataset.p)); const r = await printLabel(o, true); logPrint('вручную', o, r === 'ok'); if (r === 'ok') toast('Напечатано', 'Заказ №' + o.number); }
        catch (e) { toast('Не получилось', e.message, 'err'); }
        b.disabled = false;
      }));
    };
    const load = async () => { try { const d = await api('GET', '/admin/orders?status=ACTIVE&pc=1'); items = (d.items || []).filter((o) => o.deliveryType !== 'PICKUP'); } catch (e) { items = items || []; } draw(); };
    load();
    const st = every(7000, load);
    return () => st();
  } },
  printer: { name: 'Принтер', ic: 'pulse', title: ['Принтер', 'Подключение, размер этикетки и автопечать'], mount(box) {
    let autostart = false, autoT = null;
    const draw = async () => {
      box.style.overflow = 'auto';
      box.innerHTML = `<div style="max-width:720px"><div class="card"><h3>Принтер этикеток</h3><div id="pst" class="muted" style="margin-bottom:10px">Проверяю…</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><select class="input" id="prn" style="max-width:340px"><option value="">По умолчанию в Windows</option></select>
        <button class="btn" id="chk">Проверить связь</button><button class="btn primary" id="tst">Пробная наклейка</button></div></div>
      <div class="card" style="margin-top:16px"><h3>Печать</h3>
        <div class="setrow"><div class="st"><b>Размер этикетки</b><small>Ширина × высота в мм, написано на упаковке рулона</small></div><select class="input" id="lsz" style="width:auto">${LABEL_SIZES.map((x) => `<option value="${x}" ${x === labelSize() ? 'selected' : ''}>${x.replace('x', ' × ')} мм</option>`).join('')}</select></div>
        <div class="setrow"><div class="st"><b>Печатать наклейку на каждый новый заказ на доставку</b><small>Сама, без вопросов</small></div>${sw('s-ap', autoPrintOn())}</div>
        <div class="setrow"><div class="st"><b>Принимать печать с телефона</b><small>Кнопка «Напечатать» в админке мини-приложения</small></div>${sw('s-st', stationOn())}</div>
        <div class="setrow"><div class="st"><b>Запускать вместе с Windows</b><small>Станция работает в фоне у часов</small></div>${sw('s-au', autostart)}</div></div>
      <div class="card" style="margin-top:16px"><div class="setrow"><div class="st"><b>Версия <span id="ver"></span></b><small>Обновляется сама</small></div><button class="btn" id="upd">Проверить обновление</button></div></div></div>`;
      const pchk = async () => {
        const r = await checkPrinter(); lastPrinter = r; emit('printer', r);
        $('#pst', box).innerHTML = esc((r.ok ? '✅ ' : '⚠️ ') + r.text) + (r.usb && r.usb.length ? '<div class="muted" style="margin-top:6px;font-size:12px">USB: ' + r.usb.map((d) => esc((d.name || 'устройство') + ' · ' + (d.status || '?'))).join('; ') + '</div>' : '');
        $('#prn', box).innerHTML = '<option value="">По умолчанию в Windows</option>' + (r.list || []).map((x) => `<option value="${esc(x.name)}" ${x.name === labelPrinter() ? 'selected' : ''}>${esc(x.title)}</option>`).join('');
      };
      $('#chk', box).onclick = pchk;
      $('#prn', box).onchange = (e) => { setLabelPrinter(e.target.value); pchk(); };
      $('#tst', box).onclick = async () => { const r = await printLabel(sampleOrder(), true); logPrint('пробная', sampleOrder(), r === 'ok'); };
      $('#lsz', box).onchange = (e) => setLabelSize(e.target.value);
      $('#s-ap', box).onclick = () => { setAutoPrint(!autoPrintOn()); draw(); };
      $('#s-st', box).onclick = () => { setStation(!stationOn()); draw(); };
      $('#s-au', box).onclick = async () => { try { autostart = await window.dudka.setAutostart(!autostart); } catch (e) {} draw(); };
      $('#upd', box).onclick = async () => { const r = await window.dudka.checkUpdate(); toast('Обновления', r === 'ok' ? 'Проверка запущена' : r === 'dev' ? 'В режиме разработки отключена' : 'Не удалось связаться с GitHub'); };
      window.dudka.version().then((v) => { const el = $('#ver', box); if (el) el.textContent = 'v' + v; });
      pchk();
      const auto = setInterval(() => { if ($('#pst', box)) pchk(); else clearInterval(auto); }, 5000);
      autoT = auto;
    };
    window.dudka.getAutostart().then((v) => { autostart = !!v; draw(); }).catch(draw);
    return () => { if (autoT) clearInterval(autoT); };
  } },
};

/* ---------- оболочка ---------- */
function stopAll() { stops.forEach((s) => s()); stops = []; if (unmount) { unmount(); unmount = null; } }
function login() { stopAll(); const off = showLogin(root, () => { off(); boot(); }); stops.push(off); }
on('logout', async () => { await window.dudka.logout(); login(); });
on('twofa-setup', () => toast('Нужна двухэтапная проверка', 'Включите её в Telegram: управление → безопасность.', 'warn'));

function shell(me) {
  root.innerHTML = `<aside class="side"><div class="brand"><div class="logo">Д</div><div><b>Дудка Печать</b><span>Станция наклеек</span></div></div>
    <nav class="nav">${Object.entries(VIEWS).map(([k, v]) => `<button data-v="${k}">${icon(v.ic)}${v.name}</button>`).join('')}</nav><div class="grow"></div><div id="ptr" style="padding:0 14px 8px;font-size:12px;color:var(--dim)"></div>
    ${LEGAL_FOOT}
    <div class="conn"><span class="dot" id="dot"></span><span id="ctext">На связи</span><span id="ver" style="margin-left:auto;color:var(--dim)"></span></div>
    <div class="me"><div class="avatar">${esc((me.name || '?')[0].toUpperCase())}</div><div class="who"><b>${esc(me.name)}</b><small>${esc(me.role || '')}</small></div>
    <button class="iconbtn" id="out" title="Выйти">${icon('out')}</button></div></aside>
    <main><div class="top"><div><h1 id="h1"></h1><div class="sub" id="sub"></div></div><div id="citysw" style="margin-left:auto;display:flex;gap:6px;align-items:center"></div></div><div class="view" id="view"></div></main>`;
  $$('.nav button').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  bindLegal(root); // LEGAL_DOCS_API
  $('#out').onclick = async () => { if (confirm('Выйти? Печать на этом компьютере остановится.')) { await window.dudka.logout(); login(); } };
  window.dudka.version().then((v) => { $('#ver').textContent = 'v' + v; }).catch(() => {});
  on('online', (v) => { document.body.classList.toggle('offline', !v); $('#dot').classList.toggle('off', !v); $('#ctext').textContent = v ? 'На связи' : 'Нет связи с сервером'; });
  on('printer', (c) => { lastPrinter = c; const el = $('#ptr'); if (el) { el.textContent = (c.ok ? '🖨 ' : '⚠️ ') + c.text; el.style.color = c.ok ? 'var(--ok)' : 'var(--warn)'; } });
  window.dudka.onUpdate((u) => { if (u.state === 'ready') { toast('Обновление готово', 'Программа перезапустится сама'); setTimeout(() => window.dudka.installUpdate(), 30000); } });
}

function go(name) {
  if (unmount) { unmount(); unmount = null; }
  cur = name;
  $$('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === name));
  const v = VIEWS[name];
  $('#h1').textContent = v.title[0]; $('#sub').textContent = v.title[1];
  const box = $('#view'); const fresh = box.cloneNode(false); box.replaceWith(fresh); fresh.style.padding = '0 28px 24px';
  unmount = v.mount(fresh) || null;
}

function startPollers() {
  stops.push(every(3000, () => { runPrintQueue(); }));
  let seen = null;
  stops.push(every(5000, async () => {
    let d;
    try { d = await api('GET', '/admin/orders?status=NEW&pc=1'); } catch (e) { return; }
    if (seen === null) { seen = new Set(d.items.map((o) => o.id)); return; }
    const fresh = d.items.filter((o) => !seen.has(o.id));
    fresh.forEach((o) => seen.add(o.id));
    if (!fresh.length) return;
    chime('order');
    fresh.forEach((o, i) => {
      notify(`Новый заказ №${o.number}`, `${o.customerName || ''} · ${money(o.total)}`, 'o' + o.id);
      if (autoPrintOn() && o.deliveryType !== 'PICKUP') setTimeout(() => autoPrintLabel(o.id), i * 1500);
    });
  }));
}

/* CITY_24: город печати. Основатель переключает, остальные печатают свой город */
const CITY_NAMES = { KMS: 'Комсомольск', AMR: 'Амурск', KHV: 'Хабаровск', ALL: 'Все города' };
// BIZ_V1: города приходят с сервера, новые появляются без обновления программы
function takeCities(d) { for (const c of (d && d.cities) || []) { CITY_NAMES[c.id] = c.short; (window.__dudkaCities ||= {})[c.id] = c; } }
const cityKeys = () => [...Object.keys(CITY_NAMES).filter((k) => k !== 'ALL' && (!window.__dudkaCities || window.__dudkaCities[k])), 'ALL'];
async function drawCity(role) {
  const box = $('#citysw'); if (!box) return;
  let d = {};
  try { d = await api('GET', '/admin/city'); } catch (e) { return; }
  takeCities(d);
  if (role !== 'FOUNDER') { box.innerHTML = `<span class="pill">📍 ${esc(CITY_NAMES[d.city] || 'Комсомольск')}</span>`; return; }
  const pc = d.print || 'KMS';
  box.innerHTML = `<span class="muted" style="font-size:13px">Печатать:</span>` + cityKeys().map((k) => `<button class="btn ${k === pc ? 'primary' : ''}" data-c="${k}">${CITY_NAMES[k]}</button>`).join('');
  $$('[data-c]', box).forEach((b) => (b.onclick = async () => {
    try { await api('GET', '/admin/city/print?c=' + b.dataset.c); toast('Печать', 'Теперь печатаю: ' + CITY_NAMES[b.dataset.c]); } catch (e) { toast('Не получилось', e.message, 'err'); }
    drawCity(role); go(cur);
  }));
}

async function boot() {
  stopAll();
  root.innerHTML = '<div class="login"><div class="spin"></div></div>';
  try {
    const chk = await api('GET', '/pc/check');
    state.role = chk.role;
    shell({ name: chk.name || 'Сотрудник', role: chk.role });
    drawCity(chk.role);
    startPollers();
    go(cur);
    pullPrefs();
    stops.push(every(60000, pullPrefs));
  } catch (e) {
    if (e.status === 401 || e.code === 'AUTH_PC_EXPIRED') login();
    else root.innerHTML = `<div class="login"><div class="card lcard"><h2>Нет связи</h2><div class="muted">${esc(e.message)}</div><button class="btn primary" onclick="location.reload()" style="margin-top:14px">Повторить</button></div></div>`;
  }
}

(async () => { (await window.dudka.hasSession()) ? boot() : login(); })();

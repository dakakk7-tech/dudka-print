// PRINT_V3: чек и наклейка на заказ; автопечать наклейки на новый заказ
import { esc, money, dt, toast, api, emit, pushPref } from './core.js';

const CSS = `@page{margin:0}*{box-sizing:border-box}
body{font-family:Arial,'Segoe UI',sans-serif;color:#000;margin:0;background:#fff}
.lb{width:58mm;padding:3mm;border:0}
.hd{display:flex;justify-content:space-between;align-items:center;font-size:10px;letter-spacing:.12em;font-weight:700;text-transform:uppercase}
.num{margin:2mm 0;padding:2mm 0;background:#000;color:#fff;text-align:center;font-size:30px;font-weight:900;letter-spacing:.02em;border-radius:2mm}
.tag{display:inline-block;padding:1mm 2.4mm;border:1.4px solid #000;border-radius:1.6mm;font-size:11px;font-weight:800;margin-right:1.5mm}
.tag.f{background:#000;color:#fff}
.slot{margin:2mm 0 1mm;font-size:15px;font-weight:900}
.nm{font-size:15px;font-weight:800;margin-top:2mm}.ph{font-size:14px;font-weight:700}
.ad{font-size:13px;line-height:1.25;margin-top:1mm;font-weight:600}.cm{font-size:10.5px;margin-top:1.5mm;font-style:italic}
hr{border:0;border-top:1.4px dashed #000;margin:2.4mm 0}
.it{font-size:10.5px;line-height:1.3}.it div{display:flex;justify-content:space-between;gap:2mm}
.pay{display:flex;justify-content:space-between;align-items:baseline;font-weight:900}
.pay .s{font-size:19px}.pay .m{font-size:11px;text-transform:uppercase}
.id{margin-top:2mm;padding:1.4mm;border:1.6px solid #000;text-align:center;font-size:11px;font-weight:900;border-radius:1.6mm}
.ft{margin-top:2mm;text-align:center;font-size:9px;letter-spacing:.08em}`;

async function printHtml(body, silent, size, device) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}
    .rc{width:72mm;padding:4mm 3mm;font-family:'Courier New',Consolas,monospace;font-size:12px;line-height:1.35;color:#000}
    .rh{text-align:center;font-size:20px;font-weight:900;letter-spacing:.14em}.rs{text-align:center;font-size:11px;margin-top:1px}
    .dash{border-top:1.4px dashed #000;margin:2.5mm 0}.row{display:flex;justify-content:space-between;gap:3mm}
    .ln{margin-bottom:1.6mm}.ln .n{font-weight:700}.ln .c{display:flex;justify-content:space-between}
    .tot{display:flex;justify-content:space-between;font-size:19px;font-weight:900;margin:1.5mm 0;padding:1.2mm 0;border-top:2px solid #000;border-bottom:2px solid #000}
    .ct{text-align:center;font-weight:900;letter-spacing:.06em;margin-top:1mm}.sm{text-align:center;font-size:9.5px;margin-top:1.5mm}.zz{text-align:center;margin-top:2mm;letter-spacing:.2em}
  </style></head><body>${body}</body></html>`;
  try {
    const r = await window.dudka.printHtml(html, !!silent, size || null, device || '');
    if (r === 'pdf') toast('Принтер не найден', 'Открыл PDF: отсюда можно распечатать или сохранить', 'warn');
    else if (r !== 'ok') toast('Не получилось напечатать', 'Проверьте принтер по умолчанию в Windows', 'err');
    return r;
  } catch (e) { toast('Не получилось напечатать', 'Обновите программу до последней версии', 'err'); return 'error'; }
}

/* размер этикетки: ширина × высота, мм (по упаковке рулона) */
export const LABEL_SIZES = ['54x40', '58x40', '58x30', '40x30', '75x120', '100x150'];
export const labelSize = () => { try { const v = localStorage.getItem('dudka-label'); return LABEL_SIZES.includes(v) ? v : '54x40'; } catch (e) { return '54x40'; } };
export const setLabelSize = (v) => { try { localStorage.setItem('dudka-label', v); } catch (e) {} pushPref('all', 'labelsize', v); };

/* принтер для наклеек: пусто = по умолчанию в Windows */
export const labelPrinter = () => { try { return localStorage.getItem('dudka-label-printer') || ''; } catch (e) { return ''; } };
export const setLabelPrinter = (v) => { try { localStorage.setItem('dudka-label-printer', v || ''); } catch (e) {} };
const LABEL_RE = /xprinter|xp-|label|этикет|tsc|zebra|godex|argox|deli|munbyn|hprt/i;
async function usbDiag() {
  try {
    const u = await window.dudka.usbDevices();
    if (!u) return null;
    return u.filter((d) => LABEL_RE.test(d.name) || /printer|print/i.test(d.cls + ' ' + d.name) || (d.status && d.status !== 'OK'));
  } catch (e) { return null; }
}
export async function checkPrinter() {
  let list = null;
  try { list = await window.dudka.printers(); } catch (e) {}
  if (!list) return { ok: false, text: 'Не удалось получить список принтеров', list: [] };
  // автоматически выбираем принтер этикеток, если пользователь ещё не выбирал
  if (!labelPrinter()) {
    const guess = list.find((x) => LABEL_RE.test(x.name + ' ' + x.title));
    if (guess) setLabelPrinter(guess.name);
  }
  if (!list.length) {
    const usb = await usbDiag();
    if (usb && usb.length) {
      const bad = usb.find((d) => d.status && d.status !== 'OK') || usb[0];
      return { ok: false, list: [], usb, text: `Принтер подключён по USB («${bad.name || 'неизвестное устройство'}»), но драйвер в Windows не установлен. Установите драйвер Xprinter XP-D10 и нажмите «Проверить связь».` };
    }
    return { ok: false, list: [], usb: usb || [], text: 'Windows не видит принтер ни в списке принтеров, ни по USB: проверьте питание, кабель и порт (звук подключения должен быть слышен).' };
  }
  const want = labelPrinter();
  const p = want ? list.find((x) => x.name === want) : list.find((x) => x.isDefault) || list[0];
  if (!p) return { ok: false, text: 'Выбранный принтер не найден: выберите принтер из списка ниже.', list };
  if (p.offline) return { ok: false, text: `Принтер «${p.title}» не подключён: проверьте кабель USB и питание`, list, printer: p }; // CITY_25
  if (p.status && p.status !== 0) return { ok: false, text: `Принтер «${p.title}» найден, но Windows сообщает о проблеме (выключен, нет бумаги или открыта крышка).`, list, printer: p };
  return { ok: true, text: `Принтер «${p.title}» на связи`, list, printer: p };
}

const qtyOf = (it) => it.quantity ?? it.qty ?? 1;
const nameOf = (it) => it.name ?? it.title ?? it.productName ?? 'Товар';
const slotOf = (c) => { const m = /⏰\s*(?:Доставка|Самовывоз):\s*([^\n]+)/.exec(c || ''); return m ? m[1].trim() : ''; };
const restOf = (c) => String(c || '').replace(/⏰[^\n]*\n?/, '').trim();

/* SELLER_V1: реквизиты продавца на чеке (вводятся в «Настройках», на одном компьютере) */
export const SELLER_KEYS = [['name', 'Наименование (например, ИП Фамилия И. О.)'], ['inn', 'ИНН'], ['ogrn', 'ОГРНИП / ОГРН'], ['addr', 'Адрес торговой точки'], ['phone', 'Телефон']];
export const getSeller = () => { try { return JSON.parse(localStorage.getItem('dudka-seller') || '{}') || {}; } catch (e) { return {}; } };
export const setSeller = (v) => { try { localStorage.setItem('dudka-seller', JSON.stringify(v)); } catch (e) {} pushPref('all', 'seller', JSON.stringify(v)); };

/* YANDEX_CASH_V1: внешний курьер (ссылка доставки) наличные не принимает: оплата только переводом */
const isExt = (o) => !!(o && o.trackUrl);
const isCash = (o) => !isExt(o) && (/налич|cash/i.test(String(o.paymentTitle || '')) || o.paymentMethod === 'cash');

export function receiptBody(o) {
  const sl = getSeller();
  const items = o.items || [];
  const cash = isCash(o);
  const pickup = o.deliveryType === 'PICKUP';
  const rows = items.map((it) => {
    const q = qtyOf(it), pr = it.price ?? it.unitPrice ?? 0;
    return `<div class="ln"><div class="n">${esc(nameOf(it))}</div><div class="c"><span>${q} × ${money(pr)}</span><b>${money(pr * q)}</b></div></div>`;
  }).join('');
  const qty = items.reduce((s, it) => s + qtyOf(it), 0);
  return `<div class="rc">
    <div class="rh">ДУДКА SMOKE</div><div class="rs">${esc(sl.addr || 'Комсомольск-на-Амуре')}</div>
    ${sl.name ? `<div class="rs">${esc(sl.name)}</div>` : ''}${sl.inn ? `<div class="rs">ИНН ${esc(sl.inn)}${sl.ogrn ? ' · ОГРН ' + esc(sl.ogrn) : ''}</div>` : ''}${sl.phone ? `<div class="rs">Тел. ${esc(sl.phone)}</div>` : ''}
    <div class="dash"></div>
    <div class="row"><span>ЧЕК ЗАКАЗА</span><b>№${esc(o.number)}</b></div>
    <div class="row"><span>Дата</span><span>${dt(o.createdAt)}</span></div>
    <div class="row"><span>Получение</span><span>${pickup ? 'Самовывоз' : isExt(o) ? 'Доставка (Яндекс)' : 'Доставка'}</span></div>
    <div class="dash"></div>${rows}<div class="dash"></div>
    <div class="row"><span>Позиций / штук</span><span>${items.length} / ${qty}</span></div>
    <div class="tot"><span>ИТОГО</span><span>${money(o.total)}</span></div>
    <div class="row"><span>Оплата</span><span>${isExt(o) ? 'Переводом (предоплата)' : esc(o.paymentTitle || (cash ? 'Наличными' : 'Картой'))}</span></div>
    <div class="dash"></div>
    <div class="ct">СПАСИБО ЗА ПОКУПКУ!</div>
    <div class="sm">Информационный чек заказа. Не является кассовым чеком.</div>
    <div class="zz">· · · · · · · · · ·</div></div>`;
}

export function printReceipt(o, silent = false) {
  return printHtml(receiptBody(o), silent, null, silent ? labelPrinter() : '');
}

export function printLabel(o, silent = false) {
  const [W, H] = labelSize().split('x').map(Number);
  const k = Math.max(0.62, Math.min(2.2, W / 58));      // масштаб шрифтов от ширины
  const u = o.user || {};
  const pickup = o.deliveryType === 'PICKUP';
  const addr = pickup ? (o.store?.address || o.store?.title || 'Самовывоз') : (o.address ?? o.addressLine ?? o.deliveryAddress ?? '');
  const name = o.customerName || [u.firstName, u.lastName].filter(Boolean).join(' ');
  const items = o.items || [];
  const cash = isCash(o);
  const ext = isExt(o);
  const slot = slotOf(o.comment), cm = restOf(o.comment);
  const qty = items.reduce((s, it) => s + qtyOf(it), 0);
  const tall = H >= 45, mid = H >= 35;                    // что помещается по высоте
  const maxIt = H >= 100 ? 10 : 5;
  const shown = items.slice(0, maxIt);
  const css = `<style>.lb{width:${W}mm;height:${H}mm;overflow:hidden;padding:${(2.2 * k).toFixed(1)}mm;font-size:${(10 * k).toFixed(1)}px;line-height:1.2}
    .lb .num{font-size:${((tall ? 28 : 22) * k).toFixed(1)}px;margin:${(1.2 * k).toFixed(1)}mm 0;padding:${(1 * k).toFixed(1)}mm 0}
    .lb .nm{font-size:${(13 * k).toFixed(1)}px;margin-top:${k}mm}.lb .ph{font-size:${(12 * k).toFixed(1)}px}.lb .ad{font-size:${(11.5 * k).toFixed(1)}px}
    .lb .slot{font-size:${(12.5 * k).toFixed(1)}px;margin:${k}mm 0}.lb .pay .s{font-size:${(17 * k).toFixed(1)}px}.lb .tag{font-size:${(10 * k).toFixed(1)}px;padding:.5mm 1.8mm}
    .lb hr{margin:${(1.4 * k).toFixed(1)}mm 0}.lb .id{margin-top:${k}mm;padding:${(.8 * k).toFixed(1)}mm;font-size:${(10 * k).toFixed(1)}px}</style>`;
  return printHtml(css + `<div class="lb">
    <div class="hd"><span>Дудка Smoke</span><span>${dt(o.createdAt)}</span></div>
    <div class="num">№${esc(o.number)}</div>
    <div><span class="tag f">${pickup ? 'САМОВЫВОЗ' : ext ? 'ЯНДЕКС' : 'ДОСТАВКА'}</span><span class="tag">${cash ? 'НАЛИЧНЫЕ' : ext ? 'ПЕРЕВОД' : 'ОПЛАЧЕНО'}</span></div>
    ${slot ? `<div class="slot">⏰ ${esc(slot)}</div>` : ''}
    <div class="nm">${esc(name)}</div><div class="ph">${esc(o.phone || '')}</div>
    <div class="ad">${esc(addr)}</div>${cm && mid ? `<div class="cm">${esc(cm)}</div>` : ''}
    ${tall ? `<hr><div class="it">${shown.map((it) => `<div><span>${esc(nameOf(it))}</span><b>×${qtyOf(it)}</b></div>`).join('')}${items.length > shown.length ? `<div><span>…и ещё ${items.length - shown.length} поз.</span></div>` : ''}</div>` : ''}
    <hr><div class="pay"><span class="m">${cash ? 'К оплате' : 'Итого'} · ${qty} шт</span><span class="s">${money(o.total)}</span></div>
    ${mid ? '<div class="id">ПРОВЕРИТЬ ДОКУМЕНТ 18+</div>' : ''}</div>`, silent, { w: W, h: H }, labelPrinter());
}

export const sampleOrder = () => ({ number: 1042, createdAt: new Date().toISOString(), deliveryType: 'DELIVERY', paymentTitle: 'Наличными', total: 2790,
  customerName: 'Иван Иванов', phone: '+7 900 000-00-00', address: 'ул. Примерная, 1, кв. 2', comment: '⏰ Доставка: Сегодня, 21:00–22:00\nПозвонить за 10 минут',
  items: [{ name: 'Товар для примера А', quantity: 2, price: 450 }, { name: 'Товар для примера Б', quantity: 1, price: 1290 }, { name: 'Товар для примера В', quantity: 3, price: 200 }] });

/* автопечать наклейки: только для новых заказов, пока программа открыта и опция включена */
export const autoPrintOn = () => { try { return localStorage.getItem('dudka-autoprint') === '1'; } catch (e) { return false; } };
export function setAutoPrint(v) { try { localStorage.setItem('dudka-autoprint', v ? '1' : '0'); } catch (e) {} }
export async function autoPrintLabel(orderId) {
  try {
    const c = await checkPrinter();
    if (!c.ok) { toast('Автопечать: принтер недоступен', c.text, 'err'); return; }
    const o = await api('GET', '/admin/orders/' + encodeURIComponent(orderId));
    const r = await printLabel(o, true);
    logPrint('автопечать', o, r === 'ok');
    if (r === 'ok') toast('Наклейка напечатана', 'Заказ №' + o.number);
  } catch (e) { toast('Автопечать не сработала', e.message || '', 'err'); }
}

/* PRINTQ_V1: этот компьютер — «станция печати»: печатает задания, которые отправили с телефона и других устройств */
export const stationOn = () => { try { return localStorage.getItem('dudka-station') === '1'; } catch (e) { return false; } };
export const setStation = (v) => { try { localStorage.setItem('dudka-station', v ? '1' : '0'); } catch (e) {} };
export const printLog = [];
export function logPrint(src, o, ok) {
  printLog.unshift({ at: new Date(), src, num: o && o.number, who: o && (o.customerName || ''), total: o && o.total, ok });
  if (printLog.length > 60) printLog.pop();
  emit('printlog');
}
const doing = new Set();
let lastBeat = 0, lastState = '';
export async function runPrintQueue() {
  if (!stationOn()) return;
  // STATION_SYNC_V1: раз в 15 секунд сообщаем серверу состояние принтера: его видно на телефоне и на других компьютерах
  if (Date.now() - lastBeat > 15000) {
    lastBeat = Date.now();
    try {
      const c = await checkPrinter();
      const key = c.ok + '|' + c.text;
      if (key !== lastState) { lastState = key; emit('printer', c); }
      await api('POST', '/admin/print-station', { ok: c.ok, text: c.text, printer: c.printer ? c.printer.title : '' });
    } catch (e) {}
  }
  let d;
  try { d = await api('GET', '/admin/print-jobs/pending'); } catch (e) { return; }
  for (const j of d.jobs || []) {
    if (doing.has(j.id)) continue;
    doing.add(j.id);
    let ok = false;
    try {
      const c = await checkPrinter();
      if (c.ok) {
        const o = await api('GET', '/admin/orders/' + encodeURIComponent(j.orderId));
        const r = j.kind === 'receipt' ? await printReceipt(o, true) : await printLabel(o, true);
        ok = r === 'ok';
        logPrint('с телефона', o, ok);
      } else toast('Станция печати: принтер недоступен', c.text, 'err');
    } catch (e) {}
    try { await api('POST', '/admin/print-jobs/' + encodeURIComponent(j.id) + '/done', { ok }); } catch (e) {}
    if (ok) toast('Напечатано по заданию', 'Заказ');
  }
}

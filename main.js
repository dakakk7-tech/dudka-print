// Дудка Печать — станция печати наклеек (Windows). PRINT_APP_V1
// Самостоятельное приложение: собственный интерфейс, прямое подключение к серверу магазина.
const { app, BrowserWindow, Menu, shell, ipcMain, safeStorage, Tray, nativeImage } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const { readShared, writeShared } = require('./shared-session'); // SSO_V1

const SERVER = 'https://45-10-219-56.sslip.io';
const API = SERVER + '/api';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 DudkaDesktop/' +
  app.getVersion();

let win = null;
let sess = { token: '', pass: '', passExp: 0 }; // ключ входа и пропуск двухэтапной проверки
let pending = null; // идущий вход по коду {id, secret}

app.setAppUserModelId('ru.dudkasmoke.print');
let tray = null, quitting = false;

/* ---------- хранение входа (шифруется средствами Windows) ---------- */
const sessFile = () => path.join(app.getPath('userData'), 'session.bin');
function loadSession() {
  try {
    const b = fs.readFileSync(sessFile());
    const s = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8');
    const o = JSON.parse(s);
    sess = { token: o.token || '', pass: o.pass || '', passExp: o.passExp || 0, ts: o.ts || 0 };
  } catch {
    sess = { token: '', pass: '', passExp: 0, ts: 0 };
  }
  adoptShared();
}
/** SSO_V1: взять вход из второй программы, если он новее своего */
function adoptShared() {
  const sh = readShared();
  if (sh && sh.token && (sh.token !== sess.token || (sh.pass && sh.pass !== sess.pass)) && (sh.ts || 0) >= (sess.ts || 0)) {
    sess = { token: sh.token, pass: sh.pass || '', passExp: sh.passExp || 0, ts: sh.ts || Date.now() };
    saveLocal();
    return true;
  }
  return false;
}
function saveSession() {
  sess.ts = Date.now();
  saveLocal();
  writeShared(sess); // SSO_V1: вход и пропуск 2FA сразу видит вторая программа
}
function saveLocal() {
  try {
    if (!sess.token) {
      fs.rmSync(sessFile(), { force: true });
      return;
    }
    const j = JSON.stringify(sess);
    fs.mkdirSync(path.dirname(sessFile()), { recursive: true });
    fs.writeFileSync(sessFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(j) : Buffer.from(j));
  } catch {
    /* не критично */
  }
}

/* ---------- запросы к серверу ---------- */
async function call(method, p, body, withAuth = true) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.includes('..')) throw new Error('bad path');
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (withAuth && sess.token) {
    if (sess.pass && sess.passExp * 1000 < Date.now()) sess.pass = '';
    headers.Authorization = `pc ${sess.token}${sess.pass ? ' ' + sess.pass : ''}`;
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(API + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
    let data = null;
    const txt = await r.text();
    try {
      data = txt ? JSON.parse(txt) : null;
    } catch {
      data = { message: txt.slice(0, 200) };
    }
    if (r.status === 401 && withAuth && !call._retry && adoptShared()) {
      call._retry = true; // SSO_V1: ключ сменился во второй программе
      try { return await call(method, p, body, withAuth); } finally { call._retry = false; }
    }
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(t);
  }
}

ipcMain.handle('api', (_e, method, p, body) => {
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('bad method');
  return call(method, p, body);
});
ipcMain.handle('session:has', () => { if (!sess.token) adoptShared(); return !!sess.token; });
ipcMain.handle('login:start', async () => {
  const r = await call('POST', '/pc/start', {}, false);
  if (!r.ok) return { error: r.data?.message || r.data?.error || 'Не удалось получить код', status: r.status };
  pending = { id: r.data.id, secret: r.data.secret };
  return { code: r.data.code, expiresIn: r.data.expiresIn };
});
ipcMain.handle('login:poll', async () => {
  if (adoptShared() && sess.token) { pending = null; return 'ok'; } // SSO_V1: вошли во второй программе
  if (!pending) return 'expired';
  const r = await call('POST', '/pc/poll', pending, false);
  if (!r.ok) return 'pending';
  if (r.data?.status === 'ok') {
    sess = { token: `${pending.id}.${pending.secret}`, pass: '', passExp: 0 };
    pending = null;
    saveSession();
    return 'ok';
  }
  if (r.data?.status === 'expired') {
    pending = null;
    return 'expired';
  }
  return 'pending';
});
ipcMain.handle('session:clear', async () => {
  try {
    await call('POST', '/pc/logout', {});
  } catch {
    /* всё равно выходим */
  }
  sess = { token: '', pass: '', passExp: 0 };
  saveSession();
  return true;
});
ipcMain.handle('autostart:get', () => { try { return !!app.getLoginItemSettings().openAtLogin; } catch (e) { return false; } });
ipcMain.handle('autostart:set', (_e, v) => { try { app.setLoginItemSettings({ openAtLogin: !!v }); return !!app.getLoginItemSettings().openAtLogin; } catch (e) { return false; } });
ipcMain.handle('pass:set', (_e, pass) => {
  const exp = Number(String(pass).split('.')[0]);
  sess.pass = String(pass);
  sess.passExp = Number.isFinite(exp) ? exp : 0;
  saveSession();
  return true;
});
ipcMain.handle('attention', () => {
  if (win && !win.isFocused()) {
    win.flashFrame(true);
    win.once('focus', () => win && win.flashFrame(false));
  }
});
ipcMain.handle('focus', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});
ipcMain.handle('version', () => app.getVersion());
/** Поиск адреса на карте: из основной части программы, с понятным именем приложения и запасным сервисом */
async function geoFetch(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'DudkaSmokeDesktop/' + app.getVersion() + ' (shop admin)', 'Accept-Language': 'ru', Accept: 'application/json' } });
    if (!r.ok) return { err: 'http ' + r.status };
    return { json: await r.json() };
  } catch (e) { return { err: String((e && e.message) || e) }; } finally { clearTimeout(t); }
}
ipcMain.handle('geo', async (_e, q) => {
  q = String(q || '').slice(0, 300);
  if (!q) return { ll: null };
  const a = await geoFetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ru&accept-language=ru&q=' + encodeURIComponent(q));
  if (a.json && a.json[0]) return { ll: [Number(a.json[0].lon), Number(a.json[0].lat)] };
  const b = await geoFetch('https://photon.komoot.io/api/?limit=1&lang=default&lat=50.55&lon=137.0&q=' + encodeURIComponent(q));
  const f = b.json && b.json.features && b.json.features[0];
  if (f && f.geometry && f.geometry.coordinates) return { ll: [Number(f.geometry.coordinates[0]), Number(f.geometry.coordinates[1])] };
  if (a.err && b.err) return { err: a.err };
  return { ll: null };
});

/* ---------- автообновление программы (из GitHub Releases) ---------- */
const tell = (d) => { if (win && !win.isDestroyed()) win.webContents.send('update', d); };
function setupUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  // UPD_MIRROR_V1: сначала свой сервер (не зависит от GitHub), при ошибке — GitHub
  const feeds = [{ provider: 'github', owner: 'dakakk7-tech', repo: 'dudka-print' }];
  let fi = 0;
  const useFeed = () => { try { autoUpdater.setFeedURL(feeds[fi]); } catch {} };
  useFeed();
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => tell({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => tell({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => tell({ state: 'ready', version: i.version }));
  autoUpdater.on('update-not-available', () => tell({ state: 'latest' }));
  autoUpdater.on('error', () => tell({ state: 'error' }));
  const check = async () => {
    for (let i = 0; i < feeds.length; i++) {
      fi = i; useFeed();
      try { await autoUpdater.checkForUpdates(); return; } catch {}
    }
  };
  setTimeout(check, 8000);
  setInterval(check, 30 * 60 * 1000);
}
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) return 'dev';
  for (let i = 0; i < 2; i++) {
    try { await autoUpdater.checkForUpdates(); return 'ok'; } catch {}
  }
  return 'error';
});
ipcMain.handle('update:install', () => autoUpdater.quitAndInstall(false, true));

/* PRINT_V2: печать через скрытое окно (в обычном окне программы печать недоступна) */
/* USBDIAG_V1: что Windows видит по USB — чтобы отличить «драйвер не установлен» от «принтер не подключён» */
ipcMain.handle('print:usb', () => new Promise((resolve) => {
  try {
    const ps = "Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^(USB|USBPRINT|LPTENUM)' } | Select-Object FriendlyName,Status,Class,InstanceId | ConvertTo-Json -Compress";
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 9000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      if (err || !out) return resolve(null);
      try { const j = JSON.parse(out); resolve((Array.isArray(j) ? j : [j]).map((d) => ({ name: d.FriendlyName || '', status: d.Status || '', cls: d.Class || '', id: d.InstanceId || '' }))); } catch (e) { resolve(null); }
    });
  } catch (e) { resolve(null); }
}));
ipcMain.handle('print:printers', async () => {
  try {
    const list = await win.webContents.getPrintersAsync();
    // CITY_25: Windows часто пишет «готов», даже когда USB-принтер отключён — спрашиваем систему напрямую
    let off = {};
    if (process.platform === 'win32') {
      try {
        const out = await new Promise((res) => require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$p=Get-CimInstance Win32_Printer|Select-Object Name,WorkOffline,PrinterStatus,PortName; $d=@(Get-PnpDevice -PresentOnly -Class Printer -ErrorAction SilentlyContinue); $p|ForEach-Object{[pscustomobject]@{n=$_.Name;off=($_.WorkOffline -or $_.PrinterStatus -eq 7 -or ($_.PortName -like 'USB*' -and $d.Count -eq 0))}}|ConvertTo-Json -Compress"], { timeout: 8000, windowsHide: true }, (e, so) => res(e ? '' : String(so || ''))));
        const j = out.trim() ? JSON.parse(out) : [];
        for (const r of Array.isArray(j) ? j : [j]) if (r && r.n) off[r.n] = !!r.off;
      } catch (e) { off = {}; }
    }
    return list.map((x) => ({ name: x.name, title: x.displayName || x.name, isDefault: !!x.isDefault, status: x.status, offline: !!off[x.name] }));
  } catch (e) { return null; }
});
ipcMain.handle('print:html', async (_e, html, silent, size, device) => {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html || '')));
    const printed = await new Promise((resolve) => w.webContents.print({ silent: !!silent, printBackground: true, margins: { marginType: 'none' }, ...(device ? { deviceName: String(device) } : {}), ...(size && size.w > 0 && size.h > 0 ? { pageSize: { width: Math.round(size.w * 1000), height: Math.round(size.h * 1000) } } : {}) }, (ok, err) => resolve(ok ? 'ok' : err || 'fail')));
    if (printed === 'ok' || /cancel/i.test(printed)) return 'ok';
    if (silent) return 'error';
    // нет принтера: сохраняем PDF и открываем его, оттуда можно распечатать или отправить
    const pdf = await w.webContents.printToPDF({ printBackground: true });
    const f = path.join(app.getPath('temp'), 'dudka-print-' + Date.now() + '.pdf');
    fs.writeFileSync(f, pdf);
    await shell.openPath(f);
    return 'pdf';
  } catch (e) {
    return 'error';
  } finally {
    setTimeout(() => { try { w.destroy(); } catch (e) {} }, 2000);
  }
});

/* ---------- окно ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    title: 'Дудка Печать',
    backgroundColor: '#0b0f14',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // уведомления о заказах должны идти и в свёрнутом окне
      autoplayPolicy: 'no-user-gesture-required', // звук нового заказа
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    }
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  void win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // станция должна работать постоянно: закрытие окна сворачивает в значок у часов
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  if (!tray) {
    try {
      tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 16, height: 16 }));
      tray.setToolTip('Дудка Печать');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Открыть', click: () => { win.show(); win.focus(); } },
        { label: 'Выйти', click: () => { quitting = true; app.quit(); } },
      ]));
      tray.on('click', () => { win.show(); win.focus(); });
    } catch (e) {}
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    loadSession();
    createWindow();
    setupUpdates();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {});
}

// SSO_V1: один вход на две программы (Дудка Smoke и Дудка Печать).
// Общий файл в %APPDATA%\DudkaSmokeShared, зашифрован Windows DPAPI для текущего пользователя.
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const FILE = path.join(process.env.APPDATA || require('os').homedir(), 'DudkaSmokeShared', 'session.dat');

function dpapi(protect, b64) {
  const fn = protect ? 'Protect' : 'Unprotect';
  const ps = `Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd().Trim(); $b=[Convert]::FromBase64String($i); $o=[Security.Cryptography.ProtectedData]::${fn}($b,$null,'CurrentUser'); [Console]::Out.Write([Convert]::ToBase64String($o))`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { input: b64, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  if (r.status !== 0 || !r.stdout) throw new Error('dpapi');
  return r.stdout.trim();
}

/** Прочитать общий вход: {token, pass, passExp, ts} или null */
function readShared() {
  try {
    if (process.platform !== 'win32') return null;
    const enc = fs.readFileSync(FILE, 'utf8');
    const o = JSON.parse(Buffer.from(dpapi(false, enc), 'base64').toString('utf8'));
    return o && o.token ? o : null;
  } catch {
    return null;
  }
}

/** Записать общий вход; пустой token — выход из обеих программ */
function writeShared(s) {
  try {
    if (process.platform !== 'win32') return;
    if (!s || !s.token) {
      fs.rmSync(FILE, { force: true });
      return;
    }
    const j = JSON.stringify({ token: s.token, pass: s.pass || '', passExp: s.passExp || 0, ts: Date.now() });
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, dpapi(true, Buffer.from(j).toString('base64')));
  } catch {
    /* не критично: программа работает со своим входом */
  }
}

module.exports = { readShared, writeShared };

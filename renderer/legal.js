// LEGAL_DOCS_API: соглашения и правила — открываются прямо в программе
import { $, api, esc, toast } from './core.js';

export async function openLegal(slug) {
  let d;
  try { d = await api('GET', '/legal-docs/' + slug); } catch (e) { toast('Не удалось открыть документ', e.message || '', 'warn'); return; }
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="card modal" style="width:760px;max-height:86vh;overflow:auto">
    <div style="display:flex;align-items:center;gap:10px"><h2 style="flex:1">${esc(d.title)}</h2><button class="btn" id="lgx">Закрыть</button></div>
    ${d.sections.map((s) => `<h3 style="margin:18px 0 6px;color:var(--text);text-transform:none;letter-spacing:0;font-size:15px">${esc(s.h)}</h3>${s.p.map((p) => `<p class="muted" style="margin:0 0 8px;line-height:1.5">${esc(p)}</p>`).join('')}`).join('')}
  </div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  $('#lgx', ov).onclick = close;
  ov.onclick = (e) => { if (e.target === ov) close(); };
}

export const LEGAL_FOOT = `<div class="legalfoot" style="padding:2px 14px 8px;font-size:11px;color:var(--dim);line-height:1.6">
  <a href="#" data-legal="staff" style="color:inherit">Правила</a> ·
  <a href="#" data-legal="terms" style="color:inherit">Соглашение</a> ·
  <a href="#" data-legal="privacy" style="color:inherit">Политика</a></div>`;

export function bindLegal(root) {
  root.querySelectorAll('[data-legal]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openLegal(a.dataset.legal); }));
}

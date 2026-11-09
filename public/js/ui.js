// Petits outils d'interface partagés (sans dépendance).
export const state = { me: null, perms: null, S: null, ref: null, onSession: () => {}, onMustChange: () => {} };

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else e.append(c.nodeType ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return e;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (e) => { e.textContent = ''; return e; };

export async function api(method, url, body, opts = {}) {
  const headers = { 'x-requested-with': 'raasd', ...(opts.headers || {}) };
  let payload;
  if (opts.raw) payload = body; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => ({})) : opts.text ? await res.text() : null;
  if (!res.ok) {
    if (data?.code === 'SESSION') state.onSession();
    if (data?.code === 'MUST_CHANGE') state.onMustChange();
    const err = new Error(data?.error || `Erreur ${res.status}`); err.status = res.status; err.code = data?.code; throw err;
  }
  return data;
}
export const get = (u) => api('GET', u);
export const post = (u, b) => api('POST', u, b ?? {});
export const put = (u, b) => api('PUT', u, b ?? {});
export const patch = (u, b) => api('PATCH', u, b ?? {});
export const del = (u) => api('DELETE', u);
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null && v !== false) p.set(k, v === true ? '1' : v); const s = p.toString(); return s ? '?' + s : ''; };

let tt;
export function toast(msg, err) { const t = document.getElementById('toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(() => { t.className = 'toast'; }, err ? 5000 : 2800); }
export const fail = (e) => toast(e.message || String(e), true);

export function modal({ title, content, actions = [], large = false, onClose }) {
  const dlg = h('dialog', { class: large ? 'large' : '' });
  const close = (v) => { dlg.close(); dlg.remove(); onClose?.(v); };
  dlg.append(title ? h('h2', { text: title }) : '', content, h('div', { class: 'actions' }, actions.map((a) => h('button', { type: 'button', class: 'btn ' + (a.danger ? 'danger' : a.primary ? '' : 'sec'), onclick: async (ev) => {
    if (!a.onClick) return close(a.value);
    ev.target.disabled = true; try { const r = await a.onClick(close); if (r !== false) close(a.value); } catch (e) { fail(e); } finally { ev.target.disabled = false; }
  }, text: a.label }))));
  dlg.addEventListener('cancel', () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg); dlg.showModal();
  return { close, dlg };
}
export const confirmer = (message, label = 'Confirmer', danger = false) => new Promise((ok) => {
  let done = false; const fin = (v) => { if (!done) { done = true; ok(v); } };
  modal({ content: h('p', { text: message }), actions: [{ label: 'Annuler', value: false }, { label, primary: !danger, danger, value: true }], onClose: (v) => fin(!!v) });
});

export const fr = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso)) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : String(iso ?? ''));
export const frTime = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const frLong = (iso) => `${JOURS[new Date(iso + 'T00:00:00Z').getUTCDay()]} ${fr(iso)}`;
export const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const num = (n) => (n == null || n === '' ? '—' : String(Math.round(Number(n) * 10) / 10).replace('.', ','));
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const L = () => state.S || {};

/** Texte libre : les lignes commençant par * ou - deviennent des puces. */
export function texteLibre(t, q) {
  const wrap = h('div'); let ul = null;
  for (const l of String(t || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    const m = l.match(/^[*•\-]\s*(.*)$/);
    if (m) { if (!ul) wrap.append((ul = h('ul'))); ul.append(h('li', {}, surligner(m[1], q))); } else { ul = null; wrap.append(h('p', {}, surligner(l, q))); }
  }
  return wrap;
}
export function surligner(text, q) {
  if (!q) return text;
  const i = String(text).toLowerCase().indexOf(String(q).toLowerCase());
  if (i < 0) return text;
  return [text.slice(0, i), h('mark', { class: 'q', text: text.slice(i, i + q.length) }), text.slice(i + q.length)];
}

/**
 * Tableau triable : cliquer sur un en-tête trie la colonne (puis inverse).
 * cols : [{ label, key, render(row), sort: 'texte' | 'nombre' | 'date' | false, cls }]
 */
export function tableau(cols, rows, { empty = 'Aucun résultat.', defaut = null, onRow } = {}) {
  let tri = defaut ? { ...defaut } : null;
  const box = h('div', { class: 'tableau' });
  const val = (c, r) => (c.value ? c.value(r) : r[c.key]);
  const cmp = (c) => (a, b) => {
    const x = val(c, a), y = val(c, b);
    if (x == null || x === '') return y == null || y === '' ? 0 : 1; if (y == null || y === '') return -1;
    return c.sort === 'nombre' ? Number(x) - Number(y) : String(x).localeCompare(String(y), 'fr', { numeric: true, sensitivity: 'base' });
  };
  const draw = () => {
    clear(box);
    if (!rows.length) { box.append(h('div', { class: 'vide', text: empty })); return; }
    const data = rows.slice();
    if (tri) { const c = cols[tri.i]; data.sort(cmp(c)); if (tri.desc) data.reverse(); }
    box.append(h('table', { class: 't' }, h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', {
      class: c.sort !== false ? 'tri' : '', 'aria-sort': tri && tri.i === i ? (tri.desc ? 'descending' : 'ascending') : 'none', title: c.sort !== false ? 'Trier' : null,
      onclick: c.sort !== false ? () => { tri = tri && tri.i === i ? { i, desc: !tri.desc } : { i, desc: false }; draw(); } : null,
    }, c.label, tri && tri.i === i ? (tri.desc ? ' ▼' : ' ▲') : c.sort !== false ? h('span', { style: { opacity: '.35' }, text: ' ↕' }) : '')))),
    h('tbody', {}, data.map((r) => h('tr', { onclick: onRow ? () => onRow(r) : null, style: onRow ? { cursor: 'pointer' } : null }, cols.map((c) => h('td', { class: c.cls }, c.render ? c.render(r) : val(c, r) ?? '')))))));
  };
  draw();
  return box;
}

export function champ(label, input, aide) { return h('div', { class: 'field' }, h('label', {}, label), input, aide ? h('div', { class: 'aide', text: aide }) : ''); }
export const pastilleService = (name, color) => h('span', {}, h('span', { class: 'pastille-c', style: { background: color || '#999' } }), name);
export function onglets(items, actif, change) {
  const bar = h('div', { class: 'onglets', role: 'tablist' });
  items.forEach(([k, label]) => bar.append(h('button', { type: 'button', class: k === actif ? 'actif' : '', onclick: () => change(k), text: label })));
  return bar;
}
/** Ouvre le HTML d'un rapport dans une fenêtre avec aperçu + impression. */
export function apercuHtml(titre, html) {
  const f = h('iframe', { class: 'apercu', title: titre }); f.srcdoc = html;
  modal({ title: titre, large: true, content: f, actions: [{ label: 'Fermer' }, { label: '🖨 Imprimer', primary: true, onClick: () => { f.contentWindow.focus(); f.contentWindow.print(); return false; } }] });
}
export function telecharger(nom, contenu, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([contenu], { type })), download: nom }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

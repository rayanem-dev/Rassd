import { h, clear, state, get, post, del, qs, toast, fail, modal, confirmer, debounce, addDays, fr, frLong, num, texteLibre, surligner, pastilleService } from '../ui.js';
import { reloadRef } from '../app.js';

/** Carte d'un rapport (réutilisée par « Mon service »). */
export function carteRapport(r, { q = '', onChange, afficherService = true } = {}) {
  const S = state.S;
  const c = h('div', { class: 'rap' });
  c.append(h('div', { class: 'tete' }, h('b', {}, surligner(r.site_name, q)), afficherService && r.service_name ? h('span', { class: 'badge gris' }, pastilleService(r.service_name, r.service_color)) : '', h('span', { class: 'muted' }, fr(r.date), ' · ', surligner(r.user_name, q), r.user_title ? ` · ${r.user_title}` : ''),
    r.effectif != null ? h('span', { class: 'badge', text: `Effectif ${r.effectif}` }) : '', r.avancement != null ? h('span', { class: 'badge ok', text: `${num(r.avancement)} %` }) : ''));
  if (r.lignes.length) c.append(h('div', { class: 'tableau' }, h('table', { class: 't' }, h('tbody', {}, r.lignes.map((l) => h('tr', {}, h('td', {}, (l.routine ? '↻ ' : '') + (l.zone || '')), h('td', {}, surligner(l.texte || '', q)), h('td', { text: l.avancement !== '' && l.avancement != null ? num(l.avancement) + ' %' : '' })))))));
  c.append(texteLibre(r.travaux, q));
  if (r.difficultes) c.append(h('p', { class: 'diff' }, h('b', { text: 'Difficultés : ' }), surligner(r.difficultes, q)));
  if (r.commentaire) c.append(h('p', {}, h('b', { text: 'Commentaire : ' }), surligner(r.commentaire, q)));
  if (r.media.length) c.append(h('div', { class: 'medias' }, r.media.map((m) => h('div', { class: 'media', style: { cursor: 'pointer' }, title: m.name, onclick: () => voirMedia(m) }, m.kind === 'image' ? h('img', { src: `/api/media/${m.id}`, alt: m.name, loading: 'lazy' }) : h('span', { text: '🎞 ' + (m.name || 'Vidéo') })))));
  if (r.visa_at) c.append(h('div', { class: 'visa', text: `✔ Visé par ${r.visa_name || '—'} le ${new Date(r.visa_at).toLocaleDateString('fr-FR')}${r.visa_note ? ' — ' + r.visa_note : ''}` }));
  const act = h('div', { class: 'barre', style: { marginTop: '6px', marginBottom: 0 } });
  if (r.can_visa && !r.visa_at) act.append(h('button', { class: 'btn petit', type: 'button', text: '✔ Viser', onclick: () => viser(r, onChange) }));
  if (r.can_visa && r.visa_at) act.append(h('button', { class: 'btn sec petit', type: 'button', text: 'Retirer le visa', onclick: async () => { try { await post(`/api/reports/${r.id}/visa`, { retirer: true }); onChange?.(); } catch (e) { fail(e); } } }));
  if (r.can_edit) act.append(h('a', { class: 'btn sec petit', href: '#/saisie', text: '✎ Modifier (dans « Saisir »)' }));
  if (state.perms.admin) act.append(h('button', { class: 'btn danger petit', type: 'button', text: 'Supprimer', onclick: async () => { if (!(await confirmer('Supprimer définitivement ce rapport ?', 'Supprimer', true))) return; try { await del(`/api/reports/${r.id}`); onChange?.(); } catch (e) { fail(e); } } }));
  if (act.children.length) c.append(act);
  return c;
}
function viser(r, onChange) {
  const note = h('input', { placeholder: 'Remarque (facultatif)', maxlength: 300 });
  modal({ title: 'Viser ce rapport', content: h('div', {}, h('p', { class: 'muted', text: `${r.site_name} — ${r.user_name}, ${fr(r.date)}` }), note), actions: [{ label: 'Annuler' }, { label: 'Viser', primary: true, onClick: async () => { await post(`/api/reports/${r.id}/visa`, { note: note.value }); onChange?.(); } }] });
}
export function voirMedia(m) {
  const el = m.kind === 'image' ? h('img', { src: `/api/media/${m.id}`, alt: m.name, style: { maxWidth: '100%', maxHeight: '75vh' } }) : h('video', { src: `/api/media/${m.id}`, controls: true, style: { maxWidth: '100%', maxHeight: '75vh' } });
  modal({ title: m.name || 'Média', large: true, content: h('div', { style: { textAlign: 'center' } }, el), actions: [{ label: 'Fermer' }] });
}

export async function render(root) {
  const { today, perms: P } = { today: state.me.today, perms: state.perms };
  const ref = await reloadRef();
  const f = { from: addDays(today, -6), to: today, site: '', user: '', service: '', q: '', histo: false };
  const inp = (type, key, extra = {}) => h('input', { type, value: f[key], ...extra, onchange: (e) => { f[key] = e.target.value; charger(); } });
  const sel = (key, label, opts) => h('select', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; charger(); } }, h('option', { value: '', text: label }), opts.map((o) => h('option', { value: o.id, text: o.name })));
  const $q = h('input', { type: 'search', placeholder: '🔎 Mot, chantier, agent, travaux, difficultés…', style: { flex: '1 1 260px' }, oninput: debounce((e) => { f.q = e.target.value.trim(); charger(); }, 350) });
  const $histo = h('input', { type: 'checkbox', onchange: (e) => { f.histo = e.target.checked; charger(); } });
  const $res = h('p', { class: 'aide' }), $liste = h('div');
  let rows = [];
  async function charger() {
    try {
      rows = await get('/api/reports' + qs({ from: f.histo ? '' : f.from, to: f.histo ? '' : f.to, site: f.site, user: f.user, service: f.service, q: f.q, limit: 500 }));
      clear($liste);
      if (!rows.length) { $res.textContent = ''; $liste.append(h('div', { class: 'vide', text: 'Aucun rapport pour ces critères.' })); return; }
      const jours = new Set(rows.map((r) => r.date));
      $res.textContent = `${rows.length} rapport(s) sur ${jours.size} jour(s)${rows.length >= 500 ? ' (limité aux 500 plus récents : affinez la recherche)' : ''}`;
      let d = '';
      rows.forEach((r) => { if (r.date !== d) { d = r.date; $liste.append(h('h3', { style: { margin: '14px 0 6px', textTransform: 'capitalize' }, text: frLong(d) })); } $liste.append(carteRapport(r, { q: f.q, onChange: charger })); });
    } catch (e) { fail(e); }
  }
  const barre = h('div', { class: 'barre' },
    h('label', { class: 'aide', text: 'Du' }), inp('date', 'from'), h('label', { class: 'aide', text: 'au' }), inp('date', 'to'),
    sel('site', `Tous les ${state.S.label_sites.toLowerCase()}`, ref.sites),
    P.scope !== 'own' ? sel('user', 'Tous les agents', ref.users) : '',
    P.scope === 'all' ? sel('service', `Tous les ${state.S.label_services.toLowerCase()}`, ref.services) : '', $q,
    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px', fontWeight: 600 }, title: 'Cherche dans tous les rapports, sans limite de période' }, $histo, 'Tout l\'historique'),
    h('button', { class: 'btn sec', type: 'button', text: '↻', title: 'Actualiser', onclick: charger }),
    h('button', { class: 'btn sec', type: 'button', text: '🖨 Imprimer', onclick: () => window.print() }),
    P.stats || P.admin ? h('a', { class: 'btn sec', text: '⬇ Exporter (CSV)', href: '/api/export/reports.csv' + qs({ from: f.histo ? '' : f.from, to: f.histo ? '' : f.to, site: f.site, user: f.user, service: f.service, q: f.q }), onclick: (e) => { e.currentTarget.href = '/api/export/reports.csv' + qs({ from: f.histo ? '' : f.from, to: f.histo ? '' : f.to, site: f.site, user: f.user, service: f.service, q: f.q }); } }) : '');
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Journal des rapports' })), barre, $res, $liste);
  await charger();
}

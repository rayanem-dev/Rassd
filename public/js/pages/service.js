import { h, clear, state, get, put, post, toast, fail, confirmer, apercuHtml, addDays, fr, frLong, num, champ, qs, pastilleService } from '../ui.js';
import { reloadRef } from '../app.js';
import { carteRapport } from './journal.js';

const STATUT = { valide: ['Validé', 'ok'], brouillon: ['À valider', 'warn'], vide: ['Aucun rapport', 'gris'] };

/** « Mon service » : le chef de service suit ses chantiers, vise les rapports, rédige la synthèse et valide le consolidé du service. */
export async function render(root, { params }) {
  const P = state.perms, S = state.S, today = state.me.today;
  const ref = await reloadRef();
  let date = params.get('date') || today, sid = Number(params.get('service')) || state.me.user.service_id || ref.services[0]?.id;
  const $date = h('input', { type: 'date', value: date, max: today, onchange: (e) => { date = e.target.value; charger(); } });
  const $svc = P.scope === 'all' ? h('select', { onchange: (e) => { sid = Number(e.target.value); charger(); } }, ref.services.map((s) => h('option', { value: s.id, text: s.name, selected: s.id === sid }))) : null;
  const box = h('div');
  root.append(h('div', { class: 'entete' }, h('h1', { text: `Mon ${S.label_service.toLowerCase()}` })),
    h('div', { class: 'barre' }, h('button', { class: 'btn sec', type: 'button', text: '◀', onclick: () => { date = addDays(date, -1); $date.value = date; charger(); } }), $date,
      h('button', { class: 'btn sec', type: 'button', text: '▶', disabled: false, onclick: () => { if (date < today) { date = addDays(date, 1); $date.value = date; charger(); } } }), $svc || ''), box);
  if (!sid) { box.append(h('div', { class: 'card vide', text: `Vous n'êtes rattaché à aucun ${S.label_service.toLowerCase()}. Demandez à un administrateur de le faire.` })); return; }

  async function charger() {
    clear(box).append(h('p', { class: 'muted', text: 'Chargement…' }));
    try {
      const d = await get('/api/service-conso' + qs({ date, service: sid }));
      const g = d.snapshot.services[0], st = d.conso.status, valide = st === 'valide';
      clear(box);
      if (!g) { box.append(h('div', { class: 'card vide', text: `Aucun ${S.label_site.toLowerCase()} actif dans ce ${S.label_service.toLowerCase()}.` })); return; }
      const note = h('textarea', { placeholder: 'Synthèse du chef de service : faits marquants, difficultés, décisions… (puces avec *)', maxlength: 3000, disabled: valide && !d.can_validate }, d.conso.note || '');
      note.value = d.conso.note || '';
      const manquants = g.sites.filter((s) => !s.reported);
      box.append(h('div', { class: 'grid g4' },
        h('div', { class: 'kpi' }, h('b', { text: `${g.reported}/${g.expected}` }), h('span', { text: `${S.label_sites.toLowerCase()} renseignés` })),
        h('div', { class: 'kpi' }, h('b', { text: g.effectif }), h('span', { text: 'effectif cumulé' })),
        h('div', { class: 'kpi' }, h('b', { text: g.avancement != null ? num(g.avancement) + ' %' : '—' }), h('span', { text: 'avancement moyen' })),
        h('div', { class: 'kpi' }, h('b', {}, h('span', { class: 'badge ' + STATUT[st === 'valide' ? 'valide' : g.reported ? 'brouillon' : 'vide'][1], text: STATUT[st === 'valide' ? 'valide' : g.reported ? 'brouillon' : 'vide'][0] })), h('span', { text: d.conso.validated_at ? `par ${d.conso.validated_name || '—'}` : 'consolidé du service' }))));
      box.append(h('h2', { style: { marginTop: '16px' }, text: `État des ${S.label_sites.toLowerCase()}` }));
      g.sites.forEach((s) => box.append(h('div', { class: 'etat-site' }, h('span', { class: 'badge ' + (s.reported ? 'ok' : 'err'), text: s.reported ? '✔ reçu' : '✖ manquant' }), h('span', { class: 'nom', text: s.name }), s.reported ? h('span', { class: 'muted', text: `${s.reports.length} rapport(s) · effectif ${s.effectif}${s.avancement != null ? ' · ' + num(s.avancement) + ' %' : ''}` }) : h('span', { class: 'muted', text: 'aucun rapport' }))));
      box.append(h('h2', { style: { marginTop: '16px' }, text: 'Rapports à viser' }));
      if (!d.reports.length) box.append(h('div', { class: 'vide', text: 'Aucun rapport reçu pour ce jour.' }));
      d.reports.forEach((r) => box.append(carteRapport(r, { onChange: charger, afficherService: false })));
      const pending = d.reports.filter((r) => !r.visa_at && !r.mine).length;
      box.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', { text: `Synthèse et validation du ${S.label_service.toLowerCase()}` }),
        manquants.length && !valide ? h('div', { class: 'msg warn', text: `${manquants.length} ${S.label_site.toLowerCase()}(s) sans rapport : ${manquants.map((m) => m.name).join(', ')}.` }) : '',
        pending && !valide ? h('div', { class: 'msg', text: `${pending} rapport(s) pas encore visé(s).` }) : '',
        valide ? h('div', { class: 'msg ok', text: `Consolidé validé${d.conso.validated_name ? ' par ' + d.conso.validated_name : ''} — les agents ne peuvent plus modifier ce jour.` }) : '',
        champ('Note du chef de service', note),
        h('div', { class: 'barre' },
          h('button', { class: 'btn sec', type: 'button', text: '👁 Aperçu / Imprimer', onclick: async () => { try { apercuHtml(`Rapport — ${g.name} — ${fr(date)}`, (await get('/api/service-conso/html' + qs({ date, service: sid }))).html); } catch (e) { fail(e); } } }),
          d.can_validate && !valide ? h('button', { class: 'btn sec', type: 'button', text: 'Enregistrer le brouillon', onclick: async () => { try { await put('/api/service-conso', { date, service_id: sid, note: note.value, status: 'brouillon' }); toast('Brouillon enregistré'); } catch (e) { fail(e); } } }) : '',
          d.can_validate && !valide ? h('button', { class: 'btn', type: 'button', text: '✔ Valider et transmettre', onclick: async () => { if (manquants.length && !(await confirmer(`${manquants.length} ${S.label_site.toLowerCase()}(s) n'ont pas de rapport. Valider quand même ?`, 'Valider'))) return; try { await put('/api/service-conso', { date, service_id: sid, note: note.value, status: 'valide' }); toast('Consolidé du service validé'); charger(); } catch (e) { fail(e); } } }) : '',
          d.can_validate && valide ? h('button', { class: 'btn sec', type: 'button', text: '↺ Rouvrir', onclick: async () => { try { await put('/api/service-conso', { date, service_id: sid, note: note.value, status: 'brouillon' }); toast('Consolidé rouvert'); charger(); } catch (e) { fail(e); } } }) : '')));
    } catch (e) { clear(box).append(h('div', { class: 'msg err', text: e.message })); }
  }
  await charger();
}

import { h, clear, state, get, post, toast, fail, confirmer, apercuHtml, addDays, fr, frLong, frTime, num, modal, pastilleService, tableau } from '../ui.js';

const ST = { valide: ['Validé', 'ok'], brouillon: ['À valider', 'warn'], vide: ['Aucun rapport', 'gris'] };

/** Synthèse du jour (direction) : tous les services, avec consolidé et envoi. */
export async function render(root, { params }) {
  const P = state.perms, S = state.S, today = state.me.today;
  let date = params.get('date') || today;
  const $date = h('input', { type: 'date', value: date, max: today, onchange: (e) => { date = e.target.value; charger(); } });
  const box = h('div');
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Synthèse du jour' })),
    h('div', { class: 'barre' }, h('button', { class: 'btn sec', type: 'button', text: '◀', onclick: () => { date = addDays(date, -1); $date.value = date; charger(); } }), $date,
      h('button', { class: 'btn sec', type: 'button', text: '▶', onclick: () => { if (date < today) { date = addDays(date, 1); $date.value = date; charger(); } } }),
      h('button', { class: 'btn sec', type: 'button', text: '↻', title: 'Actualiser', onclick: () => charger() })), box);

  async function charger() {
    clear(box).append(h('p', { class: 'muted', text: 'Chargement…' }));
    try {
      const [snap, conso] = await Promise.all([get('/api/synthese?date=' + date), get('/api/consolides?date=' + date)]);
      const t = snap.totals;
      clear(box).append(h('h3', { style: { textTransform: 'capitalize', marginTop: 0 }, text: frLong(date) }),
        h('div', { class: 'grid g4' },
          h('div', { class: 'kpi' }, h('b', { text: t.reports }), h('span', { text: 'rapports reçus' })),
          h('div', { class: 'kpi' }, h('b', { text: `${t.sites_reported}/${t.sites_expected}` }), h('span', { text: `${S.label_sites.toLowerCase()} renseignés` })),
          h('div', { class: 'kpi' }, h('b', { text: t.effectif }), h('span', { text: 'effectif cumulé' })),
          h('div', { class: 'kpi' }, h('b', { text: t.avancement != null ? num(t.avancement) + ' %' : '—' }), h('span', { text: 'avancement moyen' })),
          h('div', { class: 'kpi' }, h('b', { text: `${t.services_validated}/${t.services}` }), h('span', { text: `${S.label_services.toLowerCase()} validés` }))));
      const tuiles = h('div', { class: 'grid g2', style: { marginTop: '14px' } });
      snap.services.forEach((g) => {
        const st = g.status === 'valide' ? ST.valide : g.reported ? ST.brouillon : ST.vide, manque = g.sites.filter((s) => !s.reported);
        tuiles.append(h('div', { class: 'card svc-tuile', style: { borderLeftColor: g.color, marginBottom: 0 } },
          h('div', { class: 'barre', style: { marginBottom: '6px' } }, h('h2', { style: { margin: 0, flex: 1 } }, pastilleService(g.name, g.color)), h('span', { class: 'badge ' + st[1], text: st[0] })),
          h('div', { class: 'barre-av', title: `${g.reported}/${g.expected}` }, h('i', { style: { width: (g.expected ? (g.reported / g.expected) * 100 : 0) + '%' } })),
          h('p', { class: 'aide', text: `${g.reported}/${g.expected} ${S.label_sites.toLowerCase()} · effectif ${g.effectif}${g.avancement != null ? ' · ' + num(g.avancement) + ' %' : ''}` }),
          manque.length ? h('p', { class: 'aide', style: { color: 'var(--err)' }, text: `Manquant : ${manque.map((m) => m.name).join(', ')}` }) : '',
          g.note ? h('p', { class: 'aide', text: '📝 ' + g.note.split('\n')[0].slice(0, 160) }) : '',
          g.validated_by ? h('p', { class: 'aide', text: `Validé par ${g.validated_by}` }) : '',
          g.id ? h('a', { class: 'btn sec petit', href: `#/service?date=${date}&service=${g.id}`, text: 'Ouvrir' }) : ''));
      });
      box.append(tuiles);
      const pendants = snap.services.filter((g) => g.reported && g.status !== 'valide');
      box.append(h('div', { class: 'card', style: { marginTop: '14px' } }, h('h2', { text: 'Consolidé général' }),
        pendants.length ? h('div', { class: 'msg warn', text: `${pendants.length} ${S.label_service.toLowerCase()}(s) non validé(s) : ${pendants.map((g) => g.name).join(', ')}${S.conso_validation === 'bloquer' ? ' — la génération est bloquée tant qu\'ils ne sont pas validés.' : '.'}` }) : '',
        h('div', { class: 'barre' },
          h('button', { class: 'btn sec', type: 'button', text: '👁 Aperçu en direct', onclick: async () => { try { apercuHtml(`Aperçu — ${fr(date)}`, (await get('/api/synthese/html?date=' + date)).html); } catch (e) { fail(e); } } }),
          P.consolide_global ? h('button', { class: 'btn', type: 'button', text: '📄 Générer le consolidé', disabled: !t.reports, onclick: async () => {
            if (pendants.length && S.conso_validation === 'avertir' && !(await confirmer('Des services ne sont pas encore validés. Générer quand même ?', 'Générer'))) return;
            try { const r = await post('/api/consolides', { date, force: true }); toast(`Consolidé v${r.version} généré`); charger(); } catch (e) { fail(e); } } }) : '',
          P.consolide_global ? h('button', { class: 'btn sec', type: 'button', text: '✉ Envoyer…', disabled: !t.reports, onclick: () => envoyer(date, charger) }) : ''),
        h('h3', { style: { marginTop: '12px' }, text: 'Versions enregistrées' }),
        tableau([
          { label: 'Version', key: 'version', sort: 'nombre', render: (c) => `v${c.version}` }, { label: 'Généré le', key: 'generated_at', render: (c) => frTime(c.generated_at) }, { label: 'Par', key: 'generated_by' },
          { label: 'Type', key: 'kind', render: (c) => h('span', { class: 'badge gris', text: c.kind === 'auto' ? 'automatique' : 'manuel' }) }, { label: 'Envoyé', key: 'sent_at', render: (c) => (c.sent_at ? '✔ ' + frTime(c.sent_at) : '—') },
          { label: '', sort: false, render: (c) => h('button', { class: 'btn sec petit', type: 'button', text: 'Ouvrir / imprimer', onclick: async () => { try { apercuHtml(`Consolidé v${c.version} — ${fr(date)}`, (await get(`/api/consolides/${c.id}/html`)).html); } catch (e) { fail(e); } } }) },
        ], conso, { empty: 'Aucun consolidé enregistré pour ce jour.', defaut: { i: 0, desc: true } })));
    } catch (e) { clear(box).append(h('div', { class: 'msg err', text: e.message })); }
  }
  async function envoyer(d, apres) {
    try {
      const { recipients } = await get('/api/send-preview?date=' + d);
      const lst = recipients.length ? h('ul', {}, recipients.map((r) => h('li', {}, h('b', { text: r.name }), ` <${r.email}> — `, h('span', { class: 'badge ' + (r.kind === 'complet' ? 'ok' : ''), text: r.kind === 'complet' ? 'consolidé complet' : 'rapport de son service' })))) : h('p', { class: 'msg warn', text: 'Aucun destinataire : configurez les règles d\'envoi (Administration › Règles d\'envoi).' });
      modal({ title: `Envoyer le rapport du ${fr(d)}`, content: h('div', {}, h('p', { class: 'muted', text: 'Un nouveau consolidé est généré à partir des derniers rapports, puis envoyé selon les règles :' }), lst), actions: [{ label: 'Annuler' }, { label: 'Envoyer maintenant', primary: true, onClick: async () => { const r = await post('/api/consolides/send', { date: d }); toast(r.reason || `${r.sent} e-mail(s) en file${r.failed ? `, ${r.failed} échec(s) (voir Courriels)` : ''}`, !!r.failed); apres(); } }] });
    } catch (e) { fail(e); }
  }
  await charger();
}

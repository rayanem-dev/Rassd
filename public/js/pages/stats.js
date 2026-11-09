import { h, clear, state, get, qs, fail, addDays, fr, num, tableau, onglets } from '../ui.js';

export async function render(root) {
  const S = state.S, today = state.me.today;
  const f = { from: addDays(today, -29), to: today }; let vue = 'services';
  const box = h('div');
  const inp = (k) => h('input', { type: 'date', value: f[k], max: today, onchange: (e) => { f[k] = e.target.value; charger(); } });
  const raccourci = (label, n) => h('button', { class: 'btn sec petit', type: 'button', text: label, onclick: () => { f.to = today; f.from = addDays(today, -n + 1); root.querySelectorAll('input[type=date]')[0].value = f.from; root.querySelectorAll('input[type=date]')[1].value = f.to; charger(); } });
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Statistiques' })), h('div', { class: 'barre' }, h('label', { class: 'aide', text: 'Du' }), inp('from'), h('label', { class: 'aide', text: 'au' }), inp('to'), raccourci('7 j', 7), raccourci('30 j', 30), raccourci('90 j', 90)), box);
  async function charger() {
    clear(box).append(h('p', { class: 'muted', text: 'Calcul…' }));
    try {
      const d = await get('/api/stats' + qs(f)), max = Math.max(1, ...d.days.map((x) => x.rapports));
      clear(box).append(h('div', { class: 'grid g4' },
        h('div', { class: 'kpi' }, h('b', { text: d.totals.rapports }), h('span', { text: 'rapports sur la période' })),
        h('div', { class: 'kpi' }, h('b', { text: `${d.totals.jours_avec_rapport}/${d.days.length}` }), h('span', { text: 'jours avec rapport' })),
        h('div', { class: 'kpi' }, h('b', { text: num(d.totals.effectif_moy) }), h('span', { text: 'effectif moyen par jour' })),
        h('div', { class: 'kpi' }, h('b', { text: d.totals.taux + ' %' }), h('span', { text: `couverture des ${d.jours_ouvres} jours ouvrés` }))),
      h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', { text: 'Rapports par jour' }), h('div', { class: 'barres' }, d.days.map((x) => h('div', { class: x.ouvre ? '' : 'we', style: { height: Math.max(3, (x.rapports / max) * 100) + '%' }, 'data-t': `${fr(x.date)} : ${x.rapports} rapport(s), effectif ${x.effectif}` }))), h('p', { class: 'aide', text: 'Les barres grises sont les jours non ouvrés (réglage dans Paramètres).' })));
      const tab = h('div', { class: 'card' });
      const dessiner = () => {
        clear(tab).append(onglets([['services', S.label_services], ['sites', S.label_sites], ['agents', 'Agents']], vue, (k) => { vue = k; dessiner(); }));
        const taux = (r) => h('span', { class: 'badge ' + (r.taux >= 80 ? 'ok' : r.taux >= 50 ? 'warn' : 'err'), text: r.taux + ' %' });
        if (vue === 'services') tab.append(tableau([{ label: S.label_service, key: 'name' }, { label: 'Rapports', key: 'rapports', sort: 'nombre' }, { label: 'Jours', key: 'jours', sort: 'nombre' }, { label: 'Couverture', key: 'taux', sort: 'nombre', render: taux }, { label: 'Effectif moy./jour', key: 'effectif_moy', sort: 'nombre' }, { label: 'Avancement moy.', key: 'avancement_moy', sort: 'nombre', render: (r) => (r.avancement_moy != null ? num(r.avancement_moy) + ' %' : '—') }], d.services));
        if (vue === 'sites') tab.append(tableau([{ label: S.label_site, key: 'name' }, { label: S.label_service, key: 'service' }, { label: 'Rapports', key: 'rapports', sort: 'nombre' }, { label: 'Jours', key: 'jours', sort: 'nombre' }, { label: 'Couverture', key: 'taux', sort: 'nombre', render: taux }, { label: 'Dernier rapport', value: (r) => r.dernier?.date, render: (r) => (r.dernier ? `${fr(r.dernier.date)}${r.dernier.avancement != null ? ' · ' + num(r.dernier.avancement) + ' %' : ''}` : '—') }], d.sites));
        if (vue === 'agents') tab.append(tableau([{ label: 'Agent', key: 'name' }, { label: 'Rapports', key: 'rapports', sort: 'nombre' }, { label: 'Jours', key: 'jours', sort: 'nombre' }, { label: 'Assiduité', key: 'taux', sort: 'nombre', render: taux }], d.agents));
      };
      dessiner(); box.append(tab);
    } catch (e) { clear(box).append(h('div', { class: 'msg err', text: e.message })); }
  }
  await charger();
}

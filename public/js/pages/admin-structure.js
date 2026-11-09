import { h, clear, state, get, post, patch, del, toast, fail, modal, confirmer, champ, tableau, fr, pastilleService } from '../ui.js';
import { reloadRef } from '../app.js';

export async function renderServices(root) {
  const S = state.S;
  const box = h('div');
  async function charger() {
    const list = await get('/api/admin/services');
    clear(box).append(h('div', { class: 'barre' }, h('button', { class: 'btn', type: 'button', text: `＋ Nouveau ${S.label_service.toLowerCase()}`, onclick: () => form(null) })),
      tableau([
        { label: 'Nom', key: 'name', render: (s) => pastilleService(s.name, s.color) }, { label: 'Ordre', key: 'position', sort: 'nombre' },
        { label: 'Utilisateurs', key: 'utilisateurs', sort: 'nombre' }, { label: S.label_sites, key: 'sites', sort: 'nombre' },
        { label: 'État', value: (s) => s.active, render: (s) => h('span', { class: 'badge ' + (s.active ? 'ok' : 'gris'), text: s.active ? 'actif' : 'inactif' }) },
        { label: '', sort: false, render: (s) => h('div', { class: 'barre', style: { margin: 0, flexWrap: 'nowrap' } }, h('button', { class: 'btn sec petit', type: 'button', text: 'Modifier', onclick: () => form(s) }),
          !s.utilisateurs && !s.sites ? h('button', { class: 'btn danger petit', type: 'button', text: '🗑', onclick: async () => { if (!(await confirmer(`Supprimer « ${s.name} » ?`, 'Supprimer', true))) return; try { await del(`/api/admin/services/${s.id}`); charger(); } catch (e) { fail(e); } } }) : '') },
      ], list, { empty: 'Aucun service.', defaut: { i: 1, desc: false } }));
  }
  function form(s) {
    const name = h('input', { value: s?.name || '', maxlength: 60, required: true }), color = h('input', { type: 'color', value: s?.color || '#E85D04', style: { height: '42px', padding: '2px' } }), pos = h('input', { type: 'number', min: 0, value: s?.position ?? 0 }), actif = h('input', { type: 'checkbox', checked: s ? !!s.active : true });
    modal({ title: s ? `Modifier ${s.name}` : `Nouveau ${S.label_service.toLowerCase()}`, content: h('div', {}, champ('Nom', name), h('div', { class: 'grid g2' }, champ('Couleur', color), champ('Ordre d\'affichage', pos)), s ? h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, actif, 'Actif') : ''),
      actions: [{ label: 'Annuler' }, { label: 'Enregistrer', primary: true, onClick: async () => { const d = { name: name.value, color: color.value, position: pos.value }; if (s) await patch(`/api/admin/services/${s.id}`, { ...d, active: actif.checked }); else await post('/api/admin/services', d); await reloadRef(); toast('Enregistré'); charger(); } }] });
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: S.label_services }), h('span', { class: 'muted', text: `Chaque ${S.label_service.toLowerCase()} a ses utilisateurs, ses ${S.label_sites.toLowerCase()} et son propre consolidé.` })), box);
  await charger();
}

export async function renderSites(root) {
  const S = state.S, P = state.perms;
  const box = h('div'); let services = [];
  async function charger() {
    const [list, sv] = await Promise.all([get('/api/manage/sites'), P.admin ? get('/api/admin/services') : Promise.resolve([])]);
    services = sv;
    clear(box).append(h('div', { class: 'barre' }, h('button', { class: 'btn', type: 'button', text: `＋ Nouveau ${S.label_site.toLowerCase()}`, onclick: () => form(null) })),
      tableau([
        { label: 'Nom', key: 'name', render: (s) => h('div', {}, h('b', { text: s.name }), s.ref ? h('small', { text: s.ref }) : '') }, { label: S.label_service, key: 'service_name', render: (s) => s.service_name || '—' },
        { label: 'Ouvert jusqu\'au', key: 'open_until', render: (s) => (s.open_until ? fr(s.open_until) : 'sans limite') }, { label: 'Rapports', key: 'rapports', sort: 'nombre' },
        { label: 'État', value: (s) => s.active, render: (s) => h('span', { class: 'badge ' + (s.active ? 'ok' : 'gris'), text: s.active ? 'actif' : 'clos' }) },
        { label: '', sort: false, render: (s) => h('div', { class: 'barre', style: { margin: 0, flexWrap: 'nowrap' } }, h('button', { class: 'btn sec petit', type: 'button', text: 'Modifier', onclick: () => form(s) }),
          !s.rapports ? h('button', { class: 'btn danger petit', type: 'button', text: '🗑', onclick: async () => { if (!(await confirmer(`Supprimer « ${s.name} » ?`, 'Supprimer', true))) return; try { await del(`/api/manage/sites/${s.id}`); charger(); } catch (e) { fail(e); } } }) : '') },
      ], list, { empty: `Aucun ${S.label_site.toLowerCase()}.`, defaut: { i: 0, desc: false } }));
  }
  function form(s) {
    const name = h('input', { value: s?.name || '', maxlength: 120, required: true }), ref = h('input', { value: s?.ref || '', maxlength: 60, placeholder: 'N° de contrat, code…' }), until = h('input', { type: 'date', value: s?.open_until || '' }), actif = h('input', { type: 'checkbox', checked: s ? !!s.active : true });
    const svc = P.admin ? h('select', {}, h('option', { value: '', text: '— aucun —' }), services.map((x) => h('option', { value: x.id, text: x.name, selected: x.id === s?.service_id }))) : null;
    modal({ title: s ? `Modifier ${s.name}` : `Nouveau ${S.label_site.toLowerCase()}`, content: h('div', {}, champ('Nom', name), champ('Référence', ref), svc ? champ(S.label_service, svc, `Le ${S.label_service.toLowerCase()} décide qui voit ce ${S.label_site.toLowerCase()} et dans quel consolidé il apparaît.`) : '',
      champ('Ouvert jusqu\'au (facultatif)', until, `Pour un ${S.label_site.toLowerCase()} temporaire : il se ferme seul après cette date.`), s ? h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, actif, 'Actif (saisie possible)') : ''),
      actions: [{ label: 'Annuler' }, { label: 'Enregistrer', primary: true, onClick: async () => { const d = { name: name.value, ref: ref.value, open_until: until.value || null, ...(svc ? { service_id: svc.value || null } : {}) }; if (s) await patch(`/api/manage/sites/${s.id}`, { ...d, active: actif.checked }); else await post('/api/manage/sites', d); await reloadRef(); toast('Enregistré'); charger(); } }] });
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: S.label_sites }), P.admin ? '' : h('span', { class: 'muted', text: `Limité à votre ${S.label_service.toLowerCase()}.` })), box);
  await charger();
}

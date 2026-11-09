import { h, clear, state, get, post, patch, del, toast, fail, modal, confirmer, champ, tableau, frTime, telecharger, pastilleService } from '../ui.js';

let roles = [], services = [], sites = [];
const motDePasse = (nom, email, pw) => modal({ title: 'Mot de passe temporaire', content: h('div', {}, h('p', { text: `Communiquez ce mot de passe à ${nom} (${email}). Il ne sera plus affiché ; la personne devra le remplacer à sa première connexion.` }), h('p', {}, h('span', { class: 'mono', text: pw }))), actions: [{ label: 'Copier', onClick: async () => { try { await navigator.clipboard.writeText(pw); toast('Copié'); } catch { /* ignoré */ } return false; } }, { label: 'Fermer', primary: true }] });

function formulaire(u) {
  const S = state.S, nouveau = !u;
  const name = h('input', { value: u?.name || '', required: true, maxlength: 80 }), email = h('input', { type: 'email', value: u?.email || '', required: true }), title = h('input', { value: u?.title || '', maxlength: 80 }), phone = h('input', { value: u?.phone || '', maxlength: 40 });
  const role = h('select', {}, roles.map((r) => h('option', { value: r.key, text: r.label, selected: r.key === (u?.role || 'agent') })));
  const svc = h('select', {}, h('option', { value: '', text: '— aucun —' }), services.map((s) => h('option', { value: s.id, text: s.name, selected: s.id === u?.service_id })));
  const extra = h('select', { multiple: true, size: 5 }, sites.map((s) => h('option', { value: s.id, text: s.name, selected: (u?.extra_sites || []).includes(s.id) })));
  const pw = h('input', { type: 'text', placeholder: 'Laisser vide : généré automatiquement', autocomplete: 'off' });
  const actif = h('input', { type: 'checkbox', checked: u ? u.active : true });
  const body = h('div', {}, h('div', { class: 'grid g2' }, champ('Nom complet', name), champ('Adresse e-mail', email)), h('div', { class: 'grid g2' }, champ('Fonction', title), champ('Téléphone', phone)),
    h('div', { class: 'grid g2' }, champ('Rôle', role), champ(S.label_service, svc, `Détermine les ${S.label_sites.toLowerCase()} visibles et le consolidé auquel la personne contribue.`)),
    champ(`${S.label_sites} supplémentaires`, extra, `Accès à des ${S.label_sites.toLowerCase()} d'autres ${S.label_services.toLowerCase()} (Ctrl/Cmd + clic pour en choisir plusieurs).`),
    nouveau ? champ('Mot de passe temporaire', pw) : h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, actif, 'Compte actif'));
  modal({ title: nouveau ? 'Nouvel utilisateur' : `Modifier ${u.name}`, content: body, actions: [{ label: 'Annuler' }, { label: 'Enregistrer', primary: true, onClick: async () => {
    const data = { name: name.value, email: email.value, title: title.value, phone: phone.value, role: role.value, service_id: svc.value ? Number(svc.value) : null, extra_sites: [...extra.selectedOptions].map((o) => Number(o.value)) };
    if (nouveau) { const r = await post('/api/admin/users', { ...data, password: pw.value || undefined }); setTimeout(() => motDePasse(data.name, data.email, r.password), 50); }
    else await patch(`/api/admin/users/${u.id}`, { ...data, active: actif.checked });
    toast('Enregistré'); render.reload();
  } }] });
}
function importer() {
  const ta = h('textarea', { style: { minHeight: '160px' }, placeholder: 'Nom ; e-mail ; rôle ; service ; fonction\nAli Benali ; ali@exemple.com ; agent ; Construction ; Technicien' });
  modal({ title: 'Importer des utilisateurs (CSV)', content: h('div', {}, h('p', { class: 'aide', text: 'Une personne par ligne : nom ; e-mail ; rôle (nom ou clé) ; service (nom exact) ; fonction. Séparateurs : ; , ou tabulation. Les mots de passe temporaires sont générés.' }), ta),
    actions: [{ label: 'Annuler' }, { label: 'Importer', primary: true, onClick: async () => {
      const r = await post('/api/admin/users/import', { csv: ta.value });
      const csv = '﻿nom;email;mot_de_passe_temporaire\r\n' + r.created.map((c) => `${c.name};${c.email};${c.password}`).join('\r\n');
      modal({ title: `${r.created.length} compte(s) créé(s)`, content: h('div', {}, r.errors.length ? h('div', { class: 'msg warn' }, r.errors.map((e) => h('div', { text: e }))) : '', h('p', { class: 'muted', text: 'Téléchargez la liste des mots de passe temporaires : elle ne sera plus disponible ensuite.' })), actions: [{ label: 'Fermer' }, { label: '⬇ Télécharger les accès', primary: true, onClick: () => { telecharger('acces-utilisateurs.csv', csv, 'text/csv'); return false; } }] });
      render.reload();
    } }] });
}

export async function render(root) {
  const S = state.S;
  render.reload = async () => {
    const [users, r, s, st] = await Promise.all([get('/api/admin/users'), get('/api/admin/roles'), get('/api/admin/services'), get('/api/manage/sites')]);
    roles = r; services = s; sites = st; draw(users);
  };
  const box = h('div'); let filtre = '';
  function draw(users) {
    const rl = Object.fromEntries(roles.map((r) => [r.key, r.label])), sv = Object.fromEntries(services.map((s) => [s.id, s]));
    clear(box);
    const vis = users.filter((u) => !filtre || `${u.name} ${u.email} ${rl[u.role]} ${sv[u.service_id]?.name || ''}`.toLowerCase().includes(filtre));
    box.append(h('div', { class: 'barre' }, h('input', { type: 'search', placeholder: '🔎 Rechercher…', value: filtre, oninput: (e) => { filtre = e.target.value.toLowerCase(); const p = e.target.selectionStart; draw(users); const i = box.querySelector('input'); i.focus(); i.setSelectionRange(p, p); } }),
      h('button', { class: 'btn', type: 'button', text: '＋ Nouvel utilisateur', onclick: () => formulaire(null) }), h('button', { class: 'btn sec', type: 'button', text: '⬆ Importer (CSV)', onclick: importer })),
    tableau([
      { label: 'Nom', key: 'name', render: (u) => h('div', {}, h('b', { text: u.name }), h('small', { text: u.email }), u.title ? h('small', { text: u.title }) : '') },
      { label: 'Rôle', value: (u) => rl[u.role], render: (u) => h('span', { class: 'badge' + (u.role === 'admin' ? ' warn' : ''), text: rl[u.role] || u.role }) },
      { label: S.label_service, value: (u) => sv[u.service_id]?.name || '', render: (u) => (sv[u.service_id] ? pastilleService(sv[u.service_id].name, sv[u.service_id].color) : '—') },
      { label: 'Rapports', key: 'rapports', sort: 'nombre' }, { label: 'Dernière connexion', key: 'last_login', render: (u) => (u.last_login ? frTime(u.last_login) : h('span', { class: 'muted', text: 'jamais' })) },
      { label: 'État', value: (u) => (u.active ? 1 : 0), render: (u) => h('span', { class: 'badge ' + (!u.active ? 'gris' : u.must_change ? 'warn' : 'ok'), text: !u.active ? 'désactivé' : u.must_change ? 'invité' : 'actif' }) },
      { label: '', sort: false, render: (u) => h('div', { class: 'barre', style: { margin: 0, flexWrap: 'nowrap' } },
        h('button', { class: 'btn sec petit', type: 'button', text: 'Modifier', onclick: () => formulaire(u) }),
        h('button', { class: 'btn sec petit', type: 'button', text: '🔑', title: 'Réinitialiser le mot de passe', onclick: async () => { if (!(await confirmer(`Réinitialiser le mot de passe de ${u.name} ?`))) return; try { const r = await post(`/api/admin/users/${u.id}/reset-password`); motDePasse(u.name, u.email, r.password); render.reload(); } catch (e) { fail(e); } } }),
        !u.rapports ? h('button', { class: 'btn danger petit', type: 'button', text: '🗑', title: 'Supprimer', onclick: async () => { if (!(await confirmer(`Supprimer ${u.name} ?`, 'Supprimer', true))) return; try { await del(`/api/admin/users/${u.id}`); render.reload(); } catch (e) { fail(e); } } }) : '') },
    ], vis, { empty: 'Aucun utilisateur.', defaut: { i: 0, desc: false } }));
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Utilisateurs' }), h('span', { class: 'muted', text: `Rattachés à un ${S.label_service.toLowerCase()} : ils y rapportent, le chef de service consolide.` })), box);
  await render.reload();
}

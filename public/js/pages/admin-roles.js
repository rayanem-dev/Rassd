import { h, clear, state, get, post, patch, del, toast, fail, modal, confirmer, champ } from '../ui.js';

const PORTEE = [['own', 'Ses propres rapports'], ['service', 'Ceux de son service'], ['all', 'Tous']];
const VISA = [['none', 'Ne vise pas'], ['service', 'Son service'], ['all', 'Tous']];
const SITES = [['none', 'Ne gère pas'], ['service', 'Ceux de son service'], ['all', 'Tous']];
const RECOIT = [['rien', 'Ne reçoit rien'], ['service', 'Rapport de son service'], ['complet', 'Consolidé complet']];

export async function render(root) {
  const S = state.S, box = h('div');
  async function charger() {
    const roles = await get('/api/admin/roles');
    clear(box).append(h('div', { class: 'barre' }, h('button', { class: 'btn', type: 'button', text: '＋ Nouveau rôle', onclick: () => nouveau() })), ...roles.map(carte));
  }
  function nouveau() {
    const label = h('input', { maxlength: 60, placeholder: 'ex. Superviseur HSE' });
    modal({ title: 'Nouveau rôle', content: champ('Nom du rôle', label, 'Il part avec les droits d\'un agent ; ajustez-les ensuite.'), actions: [{ label: 'Annuler' }, { label: 'Créer', primary: true, onClick: async () => { await post('/api/admin/roles', { label: label.value, perms: { write: true } }); charger(); } }] });
  }
  function carte(r) {
    const p = { ...r.perms }, locked = r.key === 'admin';
    const bool = (k, label, aide) => h('label', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '8px' } }, h('input', { type: 'checkbox', checked: p[k], disabled: locked, onchange: (e) => { p[k] = e.target.checked; } }), h('span', {}, h('b', { text: label }), aide ? h('div', { class: 'aide', text: aide }) : ''));
    const sel = (k, label, opts) => champ(label, h('select', { disabled: locked && k !== 'recoit', onchange: (e) => { p[k] = e.target.value; } }, opts.map(([v, t]) => h('option', { value: v, text: t, selected: p[k] === v }))));
    const days = h('input', { type: 'number', min: 0, max: 365, value: p.backdate_days, disabled: locked, onchange: (e) => { p.backdate_days = Number(e.target.value); } });
    const label = h('input', { value: r.label, maxlength: 60 });
    return h('div', { class: 'card' },
      h('div', { class: 'barre', style: { marginBottom: '6px' } }, h('h2', { style: { margin: 0, flex: 1 }, text: r.label }), h('span', { class: 'badge gris', text: `${r.utilisateurs} utilisateur(s)` }), r.builtin ? h('span', { class: 'badge', text: 'rôle de base' }) : ''),
      locked ? h('div', { class: 'msg', text: 'L\'administrateur dispose toujours de tous les droits (seule la règle d\'envoi peut être modifiée).' }) : '',
      h('div', { class: 'grid g3' },
        h('div', {}, h('h3', { text: 'Saisie et lecture' }), bool('write', 'Peut saisir des rapports'), sel('scope', 'Peut lire', PORTEE), champ('Jours de saisie en arrière', days, '0 = le jour même seulement')),
        h('div', {}, h('h3', { text: 'Validation et consolidation' }), sel('visa', 'Peut viser les rapports de', VISA), bool('consolide_service', `Consolide son ${S.label_service.toLowerCase()}`, 'Rédige la synthèse et valide (verrouille) le service.'), bool('consolide_global', 'Consolide l\'ensemble', 'Synthèse du jour, génération et envoi du consolidé général.')),
        h('div', {}, h('h3', { text: 'Pilotage et réglages' }), bool('stats', 'Statistiques et export'), sel('sites', `Gère les ${S.label_sites.toLowerCase()}`, SITES), bool('admin', 'Administration complète'), sel('recoit', 'Reçoit par e-mail chaque soir', RECOIT))),
      h('div', { class: 'barre', style: { marginTop: '8px', marginBottom: 0 } }, r.builtin ? '' : h('div', { style: { flex: 1, minWidth: '180px' } }, label),
        h('button', { class: 'btn', type: 'button', text: 'Enregistrer ce rôle', onclick: async () => { try { await patch(`/api/admin/roles/${r.key}`, { label: label.value, perms: p }); toast('Rôle enregistré'); charger(); } catch (e) { fail(e); } } }),
        !r.builtin ? h('button', { class: 'btn danger', type: 'button', text: 'Supprimer', onclick: async () => { if (!(await confirmer(`Supprimer le rôle « ${r.label} » ?`, 'Supprimer', true))) return; try { await del(`/api/admin/roles/${r.key}`); charger(); } catch (e) { fail(e); } } }) : ''));
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Rôles et droits' }), h('span', { class: 'muted', text: 'Définissez précisément ce que peut faire chaque rôle. Créez vos propres rôles si besoin.' })), box);
  await charger();
}

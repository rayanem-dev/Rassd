import { h, clear, state, get, post, put, patch, toast, fail, modal, champ, tableau, frTime, fr, apercuHtml, debounce } from '../ui.js';
import { rerender } from '../app.js';

/** Fabrique un formulaire de réglages à partir d'une description : [clé, libellé, type, aide, options] */
function formReglages(S, specs, onSaved) {
  const inputs = {};
  const rows = specs.map(([k, label, type, aide, opts]) => {
    let el;
    if (type === 'bool') el = h('input', { type: 'checkbox', checked: !!S[k] });
    else if (type === 'select') el = h('select', {}, opts.map(([v, t]) => h('option', { value: v, text: t, selected: String(S[k]) === String(v) })));
    else if (type === 'days') el = h('div', { class: 'barre', style: { margin: 0 } }, ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((j, i) => h('label', { style: { display: 'flex', gap: '4px', alignItems: 'center', fontSize: '13px' } }, h('input', { type: 'checkbox', checked: S[k].includes(i + 1), 'data-d': i + 1 }), j)));
    else if (type === 'lines') el = h('textarea', { placeholder: 'une adresse par ligne' }, (S[k] || []).join('\n'));
    else el = h('input', { type: type === 'color' ? 'color' : type === 'password' ? 'password' : type, value: S[k] ?? '', autocomplete: 'off', style: type === 'color' ? { height: '42px', padding: '2px', maxWidth: '120px' } : null, placeholder: type === 'password' && S[k] ? '(inchangé)' : '' });
    if (type === 'password' && S[k]) el.value = '';
    inputs[k] = [type, el];
    return type === 'bool' ? h('label', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '10px' } }, el, h('span', {}, h('b', { text: label }), aide ? h('div', { class: 'aide', text: aide }) : '')) : champ(label, el, aide);
  });
  const read = () => Object.fromEntries(Object.entries(inputs).map(([k, [type, el]]) => [k, type === 'bool' ? el.checked : type === 'days' ? [...el.querySelectorAll('input:checked')].map((i) => Number(i.dataset.d)) : type === 'lines' ? el.value.split(/\n/).map((x) => x.trim()).filter(Boolean) : el.value]));
  return { rows, read };
}
const enregistrer = async (read, apres) => { try { await put('/api/admin/settings', read()); toast('Réglages enregistrés'); await apres?.(); } catch (e) { fail(e); } };

export async function renderParametres(root) {
  const S = await get('/api/admin/settings');
  const a = formReglages(S, [
    ['org_name', 'Nom de l\'organisation', 'text'], ['org_tagline', 'Sous-titre', 'text', 'Affiché sous le nom dans l\'en-tête et sur l\'écran de connexion.'], ['brand_color', 'Couleur principale', 'color', 'Boutons, en-tête et rapports imprimés.'],
    ['tz', 'Fuseau horaire', 'text', 'Nom IANA, ex. Europe/Paris, Africa/Algiers, America/Montreal.'], ['base_url', 'Adresse publique de l\'application', 'text', 'Utilisée pour les liens dans les e-mails, ex. https://raasd.mon-entreprise.com'],
  ]);
  const b = formReglages(S, [
    ['label_site', 'Nom d\'un site (singulier)', 'text', 'Chantier, Site, Projet, Agence, Atelier…'], ['label_sites', 'Nom des sites (pluriel)', 'text'],
    ['label_service', 'Nom d\'un service (singulier)', 'text', 'Service, Département, Équipe, Direction…'], ['label_services', 'Nom des services (pluriel)', 'text'],
  ]);
  const c = formReglages(S, [
    ['work_days', 'Jours ouvrés', 'days', 'Sert aux statistiques, aux rappels et à la couverture.'],
    ['rep_require_effectif', 'Effectif obligatoire', 'bool'], ['rep_use_lignes', 'Avancement par ouvrage / zone', 'bool', 'Lignes détaillées dans le rapport.'], ['rep_use_avancement', 'Pourcentage d\'avancement', 'bool'],
    ['rep_use_difficultes', 'Champ « Difficultés / incidents »', 'bool'], ['rep_use_commentaire', 'Champ « Commentaire du jour »', 'bool'], ['rep_text_max', 'Longueur maximale des textes', 'number', '100 à 5000 caractères.'],
    ['media_enabled', 'Photos et vidéos', 'bool'], ['media_max_mb', 'Taille maximale d\'un média (Mo)', 'number'], ['media_max_count', 'Médias par rapport', 'number'],
    ['conso_validation', 'Validation des services avant le consolidé général', 'select', 'Que faire si un service n\'a pas encore validé son consolidé ?', [['ignorer', 'Ne rien dire'], ['avertir', 'Avertir (valable pour la génération manuelle)'], ['bloquer', 'Bloquer la génération manuelle']]],
  ]);
  const d = formReglages(S, [['pw_min', 'Longueur minimale des mots de passe', 'number'], ['session_hours', 'Durée d\'une session (heures)', 'number', '168 = 7 jours.']]);
  const carte = (titre, f, extra) => h('div', { class: 'card' }, h('h2', { text: titre }), ...f.rows, h('button', { class: 'btn', type: 'button', text: 'Enregistrer', onclick: () => enregistrer(f.read, async () => { await rerender(); }) }), extra || '');
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Paramètres' })),
    h('div', { class: 'grid g2' }, carte('Organisation et apparence', a), carte('Vocabulaire', b, h('p', { class: 'aide', text: 'Adaptez les mots à votre métier : toute l\'application les reprend.' }))),
    carte('Rapport journalier', c), h('div', { class: 'grid g2' }, carte('Sécurité', d),
      h('div', { class: 'card' }, h('h2', { text: 'Données' }), h('p', { class: 'muted', text: 'Téléchargez une copie complète de la base (utilisateurs, rapports, réglages). Les photos sont dans le dossier data/media du serveur.' }), h('a', { class: 'btn sec', href: '/api/admin/backup', text: '💾 Télécharger une sauvegarde' }))));
}

export async function renderEnvoi(root) {
  const S = await get('/api/admin/settings'), roles = await get('/api/admin/roles'), today = state.me.today;
  const LIB = [['rien', 'Ne reçoit rien'], ['service', 'Rapport de son service'], ['complet', 'Consolidé complet']];
  const tab = tableau([{ label: 'Rôle', key: 'label' }, { label: 'Utilisateurs', key: 'utilisateurs', sort: 'nombre' }, { label: 'Ce qu\'il reçoit chaque soir', sort: false, render: (r) => h('select', { onchange: async (e) => { try { await patch(`/api/admin/roles/${r.key}`, { perms: { recoit: e.target.value } }); toast('Règle enregistrée'); apercu(); } catch (x) { fail(x); } } }, LIB.map(([v, t]) => h('option', { value: v, text: t, selected: r.perms.recoit === v }))) }], roles, { defaut: { i: 0, desc: false } });
  const f = formReglages(S, [
    ['auto_active', 'Envoi automatique chaque soir', 'bool', 'Génère le consolidé et l\'envoie selon les règles ci-dessus. Aucun e-mail si aucun rapport ce jour-là.'], ['auto_hour', 'À partir de (heure locale)', 'number', '0 à 23, selon le fuseau horaire de l\'organisation.'],
    ['send_copies_service', 'Envoyer le rapport de service aux chefs de service', 'bool', 'Désactivé : seuls les rôles « consolidé complet » reçoivent un e-mail.'], ['extra_addresses', 'Adresses supplémentaires (consolidé complet)', 'lines', 'Clients, partenaires, direction générale…'],
    ['reminder_active', 'Rappel aux chefs de service', 'bool', 'E-mail aux chefs dont des rapports manquent, un jour ouvré.'], ['reminder_hour', 'Rappel à partir de (heure)', 'number'],
  ]);
  const smtp = formReglages(S, [['smtp_host', 'Serveur SMTP', 'text', 'ex. smtp.gmail.com, smtp.office365.com, smtp.brevo.com'], ['smtp_port', 'Port', 'number', '587 (STARTTLS) ou 465 (SSL).'], ['smtp_secure', 'SSL direct (port 465)', 'bool'], ['smtp_user', 'Identifiant', 'text'], ['smtp_pass', 'Mot de passe / clé d\'application', 'password'], ['smtp_from', 'Expéditeur', 'text', 'ex. Raasd <rapports@mon-entreprise.com>']]);
  const $apercu = h('div');
  async function apercu() {
    try { const { recipients } = await get('/api/send-preview?date=' + today); clear($apercu).append(h('h3', { text: `À qui irait l'envoi d'aujourd'hui (${fr(today)}) ?` }), recipients.length ? h('ul', {}, recipients.map((r) => h('li', {}, `${r.name} <${r.email}> — `, h('span', { class: 'badge ' + (r.kind === 'complet' ? 'ok' : ''), text: r.kind === 'complet' ? 'consolidé complet' : 'rapport de son service' })))) : h('p', { class: 'aide', text: 'Personne pour l\'instant (selon les rapports du jour et les règles).' })); } catch (e) { fail(e); }
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Règles d\'envoi' }), h('span', { class: 'muted', text: 'Qui reçoit quoi, quand, et par quel serveur de messagerie.' })),
    h('div', { class: 'card' }, h('h2', { text: 'Ce que reçoit chaque rôle' }), tab, $apercu),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h2', { text: 'Envoi automatique et rappels' }), ...f.rows, h('button', { class: 'btn', type: 'button', text: 'Enregistrer', onclick: () => enregistrer(f.read, apercu) })),
      h('div', { class: 'card' }, h('h2', { text: 'Serveur de messagerie (SMTP)' }), ...smtp.rows,
        h('div', { class: 'barre' }, h('button', { class: 'btn', type: 'button', text: 'Enregistrer', onclick: () => enregistrer(smtp.read) }),
          h('button', { class: 'btn sec', type: 'button', text: '✉ Envoyer un test', onclick: async () => { try { await put('/api/admin/settings', smtp.read()); const r = await post('/api/admin/smtp-test', { to: state.me.user.email }); toast(`Test envoyé à ${r.to}`); } catch (e) { fail(e); } } })),
        h('p', { class: 'aide', text: 'Sans SMTP, les e-mails restent en attente dans « Courriels » (rien n\'est perdu).' }))));
  await apercu();
}

export async function renderCourriels(root) {
  let statut = '';
  const box = h('div');
  async function charger() {
    const rows = await get('/api/admin/outbox' + (statut ? `?status=${statut}` : ''));
    const badge = (m) => h('span', { class: 'badge ' + (m.status === 'envoye' ? 'ok' : m.status === 'echec' ? 'err' : 'warn'), title: m.error, text: m.status === 'envoye' ? 'envoyé' : m.status === 'echec' ? 'échec' : 'en attente' });
    clear(box).append(h('div', { class: 'barre' }, h('select', { onchange: (e) => { statut = e.target.value; charger(); } }, [['', 'Tous'], ['en_attente', 'En attente'], ['echec', 'En échec'], ['envoye', 'Envoyés']].map(([v, t]) => h('option', { value: v, text: t, selected: v === statut }))),
      h('button', { class: 'btn sec', type: 'button', text: '↻ Relancer les échecs', onclick: async () => { try { const r = await post('/api/admin/outbox/retry'); toast(`${r.sent} envoyé(s), ${r.failed} échec(s)`, !!r.failed); charger(); } catch (e) { fail(e); } } })),
    tableau([{ label: 'Créé le', key: 'created_at', render: (m) => frTime(m.created_at) }, { label: 'Destinataire', key: 'to_addr' }, { label: 'Objet', key: 'subject' }, { label: 'Type', key: 'kind' }, { label: 'État', key: 'status', render: badge }, { label: 'Tentatives', key: 'attempts', sort: 'nombre' },
      { label: '', sort: false, render: (m) => h('button', { class: 'btn sec petit', type: 'button', text: 'Voir', onclick: async () => { try { const full = await get(`/api/admin/outbox/${m.id}`); apercuHtml(full.subject, full.body_html); } catch (e) { fail(e); } } }) }],
    rows, { empty: 'Aucun courriel.', defaut: { i: 0, desc: true } }));
  }
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Courriels' }), h('span', { class: 'muted', text: 'Tout ce que Raasd envoie (ou enverra) par e-mail.' })), box);
  await charger();
}

export async function renderAudit(root) {
  let q = '';
  const box = h('div');
  async function charger() { const rows = await get('/api/admin/audit' + (q ? `?q=${encodeURIComponent(q)}` : '')); clear(box).append(tableau([{ label: 'Date', key: 'at', render: (a) => frTime(a.at) }, { label: 'Utilisateur', key: 'user_name' }, { label: 'Action', key: 'action', render: (a) => h('span', { class: 'badge', text: a.action }) }, { label: 'Détail', key: 'detail' }], rows, { empty: 'Aucun événement.', defaut: { i: 0, desc: true } })); }
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Journal d\'audit' }), h('span', { class: 'muted', text: 'Qui a fait quoi (300 derniers événements).' })), h('div', { class: 'barre' }, h('input', { type: 'search', placeholder: '🔎 Filtrer…', oninput: debounce((e) => { q = e.target.value; charger(); }) })), box);
  await charger();
}

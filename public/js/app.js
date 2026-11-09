import { h, $, clear, state, api, get, post, toast, fail, modal, champ, fr } from './ui.js';

const app = document.getElementById('app');
let boot = null, footerOn = false;

// ---------- Marque blanche : couleur et nom de l'organisation ----------
function lighten(hex, k) { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * k)); return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''); }
function applyBrand(color, org, tagline) {
  const r = document.documentElement.style, c = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#E85D04';
  r.setProperty('--brand', c); r.setProperty('--brand-2', lighten(c, .22)); r.setProperty('--brand-soft', c + '1F');
  document.getElementById('meta-theme').setAttribute('content', c);
  document.title = `${org || 'Raasd'} — Rapports journaliers`;
}

// ---------- Pied de page (bibliothèque basdepage) + installation ----------
async function nouveautes() {
  const corps = h('div', {}, h('p', { class: 'aide', text: 'Chargement…' }));
  modal({ title: 'Nouveautés', content: corps, actions: [{ label: 'Fermer' }] });
  try {
    const l = await (await fetch('/changelog.json', { cache: 'no-store' })).json();
    clear(corps);
    (l || []).slice(0, 12).forEach((e) => corps.append(h('div', { style: { padding: '8px 0', borderBottom: '1px solid var(--border)' } }, h('b', { text: `${fr(e.date)} — ${e.title}` }), h('ul', { style: { margin: '4px 0 0 18px', padding: 0, fontSize: '13px' } }, (e.changes || []).map((x) => h('li', { text: x }))))));
    if (!l?.length) corps.append(h('p', { class: 'aide', text: 'Aucune nouveauté enregistrée.' }));
  } catch { corps.textContent = 'Historique indisponible.'; }
}
function mountFooter(org, version) {
  if (!window.BasDePage) return;
  window.BasDePage.monter({
    nom: org || 'Raasd', version, cle: 'raasd',
    surVersion: nouveautes, comparer: { urlSite: '/version.json' },
    copyright: '© 2026 JawlaDev — Tous droits réservés', copyrightLien: { texte: 'JawlaDev', href: 'https://rayanem-dev.github.io/JawlaDev/' },
    actualiser: () => location.reload(),
    langues: [['fr', 'Français']], langue: 'fr',
    surTheme: () => document.dispatchEvent(new Event('raasd-theme')),
  });
  if (!footerOn && window.BoutonInstaller) { window.BoutonInstaller.monter({ serviceWorker: '/sw.js', langue: 'fr' }); }
  footerOn = true;
}

// ---------- Aide contextuelle (bouton « ? ») ----------
const AIDE = {
  saisie: ['Saisir mon rapport', ['Choisissez le chantier, l\'effectif présent puis décrivez les travaux (une ligne par ouvrage/zone avec son avancement).', 'Commencez chaque point du texte libre par * pour obtenir des puces.', 'Le brouillon est gardé sur votre appareil ; « Reprendre le dernier rapport » recopie celui de la veille.', 'Photos : « Ajouter » ouvre l\'appareil photo ou la galerie / les fichiers.']],
  journal: ['Journal', ['Filtrez par période, chantier, agent ou mot-clé. Cochez « Tout l\'historique » pour chercher sans limite de dates.', 'Le bouton Imprimer produit une page propre ; Exporter donne un fichier tableur (CSV).']],
  service: ['Mon service', ['Visez les rapports de votre équipe, rédigez la synthèse du service puis « Valider et transmettre ».', 'Une fois validé, les agents ne peuvent plus modifier ce jour ; « Rouvrir » lève le verrou.']],
  synthese: ['Synthèse du jour', ['Vue de tous les services : rapports reçus, chantiers manquants, services validés.', '« Générer le consolidé » fige la version du jour ; « Envoyer » l\'adresse selon les règles d\'envoi.']],
};
function mountAide(route) {
  let b = document.querySelector('.aide-btn');
  const a = AIDE[route];
  if (!a) { b?.remove(); return; }
  if (!b) { b = h('button', { type: 'button', class: 'aide-btn', title: 'Aide', 'aria-label': 'Aide', text: '?' }); document.body.append(b); }
  b.onclick = () => modal({ title: a[0], content: h('ul', {}, a[1].map((x) => h('li', { text: x }))), actions: [{ label: 'Fermer' }] });
}

// ---------- Écrans d'accès ----------
function ecran(titre, sousTitre, corps) {
  clear(app).append(h('div', { class: 'ecran' }, h('div', { class: 'carte' }, h('div', { class: 'logo-g', text: (boot?.org_name || 'R').trim()[0].toUpperCase() }), h('h1', { text: titre }), h('p', { class: 'muted', text: sousTitre }), corps)));
}
function formLogin() {
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, autofocus: true }), pw = h('input', { type: 'password', autocomplete: 'current-password', required: true }), err = h('div', { class: 'msg err', hidden: true });
  const f = h('form', { onsubmit: async (ev) => { ev.preventDefault(); err.hidden = true; try { await post('/api/login', { email: email.value, password: pw.value }); await start(); } catch (e) { err.textContent = e.message; err.hidden = false; } } },
    champ('Adresse e-mail', email), champ('Mot de passe', pw), err, h('button', { class: 'btn', style: { width: '100%' }, text: 'Se connecter' }));
  ecran(boot.org_name, boot.org_tagline || 'Connexion', f);
}
function formSetup() {
  const v = (type, ph, extra = {}) => h('input', { type, placeholder: ph, ...extra });
  const org = v('text', 'Nom de votre organisation', { required: true }), name = v('text', 'Votre nom', { required: true }), email = v('email', 'vous@exemple.com', { required: true }), pw = v('password', 'Au moins 8 caractères', { required: true, autocomplete: 'new-password' });
  const tz = h('input', { type: 'text', value: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris' });
  const sv = h('input', { type: 'text', placeholder: 'ex. Construction, Maintenance, Logistique' }), err = h('div', { class: 'msg err', hidden: true });
  const f = h('form', { onsubmit: async (ev) => { ev.preventDefault(); err.hidden = true; try { await post('/api/setup', { org_name: org.value, name: name.value, email: email.value, password: pw.value, tz: tz.value, services: sv.value.split(',').map((x) => x.trim()).filter(Boolean) }); await start(); } catch (e) { err.textContent = e.message; err.hidden = false; } } },
    champ('Organisation', org), champ('Compte administrateur', h('div', { class: 'grid' }, name, email, pw)), champ('Fuseau horaire', tz, 'Sert à déterminer « aujourd\'hui » et l\'heure d\'envoi automatique.'),
    champ('Services (facultatif)', sv, 'Séparés par des virgules ; modifiables ensuite dans Administration.'), err, h('button', { class: 'btn', style: { width: '100%' }, text: 'Créer mon espace Raasd' }));
  ecran('Bienvenue sur Raasd', 'Configurez votre espace en une minute.', f);
}
function formPassword(forced) {
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true }), n1 = h('input', { type: 'password', autocomplete: 'new-password', required: true }), n2 = h('input', { type: 'password', autocomplete: 'new-password', required: true }), err = h('div', { class: 'msg err', hidden: true });
  const f = h('form', { onsubmit: async (ev) => { ev.preventDefault(); err.hidden = true; if (n1.value !== n2.value) { err.textContent = 'Les deux mots de passe ne correspondent pas.'; err.hidden = false; return; } try { await post('/api/me/password', { current: cur.value, next: n1.value }); toast('Mot de passe modifié'); await start(); } catch (e) { err.textContent = e.message; err.hidden = false; } } },
    champ(forced ? 'Mot de passe temporaire' : 'Mot de passe actuel', cur), champ('Nouveau mot de passe', n1), champ('Confirmer', n2), err, h('button', { class: 'btn', style: { width: '100%' }, text: 'Enregistrer' }));
  ecran('Choisissez votre mot de passe', 'Votre mot de passe a été défini par un administrateur : remplacez-le pour continuer.', f);
}

// ---------- Coque + routeur ----------
const ROUTES = () => {
  const p = state.perms, S = state.S;
  const sites = S.label_sites, svc = S.label_service;
  return [
    { id: 'saisie', label: 'Saisir mon rapport', ico: '✍️', show: p.write, load: () => import('./pages/saisie.js') },
    { id: 'journal', label: 'Journal', ico: '📒', show: true, load: () => import('./pages/journal.js') },
    { id: 'service', label: `Mon ${svc.toLowerCase()}`, ico: '👥', show: p.consolide_service, load: () => import('./pages/service.js') },
    { id: 'synthese', label: 'Synthèse du jour', ico: '📊', show: p.consolide_global || p.scope === 'all', load: () => import('./pages/synthese.js') },
    { id: 'stats', label: 'Statistiques', ico: '📈', show: p.stats, load: () => import('./pages/stats.js') },
    { grp: 'Administration', show: p.admin || p.sites !== 'none' },
    { id: 'utilisateurs', label: 'Utilisateurs', ico: '🧑‍💼', show: p.admin, load: () => import('./pages/admin-users.js') },
    { id: 'services', label: S.label_services, ico: '🏷️', show: p.admin, load: () => import('./pages/admin-structure.js').then((m) => ({ render: m.renderServices })) },
    { id: 'sites', label: sites, ico: '🏗️', show: p.sites !== 'none', load: () => import('./pages/admin-structure.js').then((m) => ({ render: m.renderSites })) },
    { id: 'roles', label: 'Rôles et droits', ico: '🔐', show: p.admin, load: () => import('./pages/admin-roles.js') },
    { id: 'envoi', label: 'Règles d\'envoi', ico: '📨', show: p.admin, load: () => import('./pages/admin-config.js').then((m) => ({ render: m.renderEnvoi })) },
    { id: 'parametres', label: 'Paramètres', ico: '⚙️', show: p.admin, load: () => import('./pages/admin-config.js').then((m) => ({ render: m.renderParametres })) },
    { id: 'courriels', label: 'Courriels', ico: '✉️', show: p.admin, load: () => import('./pages/admin-config.js').then((m) => ({ render: m.renderCourriels })) },
    { id: 'audit', label: 'Journal d\'audit', ico: '🧾', show: p.admin, load: () => import('./pages/admin-config.js').then((m) => ({ render: m.renderAudit })) },
    { grp: 'Compte', show: true },
    { id: 'profil', label: 'Mon profil', ico: '🙂', show: true, load: () => import('./pages/profil.js') },
  ].filter((r) => r.show);
};

let shell = null, currentRoute = null, token = 0;
function buildShell() {
  const { me, S } = state;
  const nav = h('nav', { class: 'nav', 'aria-label': 'Navigation' });
  const main = h('main', { class: 'page', id: 'page' });
  const top = h('header', { class: 'top' },
    h('button', { class: 'burger', type: 'button', 'aria-label': 'Menu', text: '☰', onclick: () => document.body.classList.toggle('nav-ouvert') }),
    h('div', { class: 'logo', text: S.org_name.trim()[0].toUpperCase() }),
    h('div', { class: 'titre' }, h('b', { text: S.org_name }), h('span', { text: S.org_tagline || 'Rapports journaliers' })),
    h('div', { class: 'qui' }, h('span', { class: 'nom', text: me.user.name }), h('button', { class: 'btn sec petit', type: 'button', text: 'Quitter', onclick: async () => { await post('/api/logout'); location.hash = ''; await start(); } })));
  clear(app).append(top, h('div', { class: 'coque' }, nav, main));
  nav.addEventListener('click', () => document.body.classList.remove('nav-ouvert'));
  shell = { nav, main };
}
function drawNav(active) {
  clear(shell.nav);
  for (const r of ROUTES()) {
    if (r.grp) shell.nav.append(h('div', { class: 'grp', text: r.grp }));
    else shell.nav.append(h('a', { href: '#/' + r.id, class: r.id === active ? 'actif' : '' }, h('span', { class: 'ico', text: r.ico }), r.label));
  }
}
async function route() {
  if (!state.me || !shell) return;
  const routes = ROUTES().filter((r) => r.id);
  const id = (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]) || routes[0].id;
  const r = routes.find((x) => x.id === id) || routes[0];
  const my = ++token; currentRoute = r.id;
  drawNav(r.id); mountAide(r.id);
  clear(shell.main).append(h('p', { class: 'muted', text: 'Chargement…' }));
  try {
    const mod = await r.load();
    if (my !== token) return;
    clear(shell.main);
    await mod.render(shell.main, { route: r, params: new URLSearchParams(location.hash.split('?')[1] || '') });
  } catch (e) { if (my === token) { clear(shell.main).append(h('div', { class: 'msg err', text: e.message })); } }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.addEventListener('raasd-theme', () => {});

export async function refreshSettings() { const me = await get('/api/me'); Object.assign(state, { me, perms: me.perms, S: me.settings }); state.S = { ...me.settings, org_name: me.settings.org_name }; applyBrand(state.S.brand_color, state.S.org_name); mountFooter(state.S.org_name, me.version); return me; }
export async function reloadRef(date) { state.ref = await get('/api/ref' + (date ? `?date=${date}` : '')); return state.ref; }
export async function rerender() { await refreshSettings(); buildShell(); await route(); }

async function start() {
  try {
    boot = await get('/api/boot');
    applyBrand(boot.brand_color, boot.org_name, boot.org_tagline);
    if (!boot.configured) { mountFooter(boot.org_name, boot.version); return formSetup(); }
    let me;
    try { me = await get('/api/me'); } catch (e) { mountFooter(boot.org_name, boot.version); state.me = null; shell = null; return formLogin(); }
    Object.assign(state, { me, perms: me.perms, S: me.settings });
    applyBrand(state.S.brand_color, state.S.org_name); mountFooter(state.S.org_name, me.version);
    if (me.user.must_change) { shell = null; return formPassword(true); }
    buildShell(); await reloadRef(); await route();
  } catch (e) { clear(app).append(h('div', { class: 'ecran' }, h('div', { class: 'carte' }, h('h1', { text: 'Raasd' }), h('div', { class: 'msg err', text: 'Impossible de joindre le serveur : ' + e.message }), h('button', { class: 'btn', text: 'Réessayer', onclick: start })))); }
}
state.onSession = () => { if (state.me) { state.me = null; shell = null; toast('Session expirée : reconnectez-vous', true); start(); } };
state.onMustChange = () => { shell = null; formPassword(true); };
start();

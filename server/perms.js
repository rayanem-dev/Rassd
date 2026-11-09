import { forbidden } from './util.js';

export const BASE = { write: false, scope: 'own', visa: 'none', consolide_service: false, consolide_global: false, stats: false, sites: 'none', admin: false, backdate_days: 0, recoit: 'rien' };
export const BUILTIN_ROLES = [
  { key: 'admin', label: 'Administrateur', perms: { write: true, scope: 'all', visa: 'all', consolide_service: true, consolide_global: true, stats: true, sites: 'all', admin: true, backdate_days: 60, recoit: 'complet' } },
  { key: 'direction', label: 'Direction', perms: { write: false, scope: 'all', visa: 'all', consolide_service: false, consolide_global: true, stats: true, sites: 'none', admin: false, backdate_days: 0, recoit: 'complet' } },
  { key: 'chef_service', label: 'Chef de service', perms: { write: true, scope: 'service', visa: 'service', consolide_service: true, consolide_global: false, stats: true, sites: 'service', admin: false, backdate_days: 2, recoit: 'service' } },
  { key: 'agent', label: 'Agent', perms: { write: true, scope: 'own', visa: 'none', consolide_service: false, consolide_global: false, stats: false, sites: 'none', admin: false, backdate_days: 0, recoit: 'rien' } },
];
export function seedRoles(db) {
  for (const r of BUILTIN_ROLES) db.run('INSERT OR IGNORE INTO roles(key,label,perms,builtin) VALUES(?,?,?,1)', r.key, r.label, JSON.stringify(r.perms));
}
export function normPerms(p, key) {
  const o = { ...BASE, ...(p || {}) };
  o.write = !!o.write; o.consolide_service = !!o.consolide_service; o.consolide_global = !!o.consolide_global; o.stats = !!o.stats; o.admin = !!o.admin;
  if (!['own', 'service', 'all'].includes(o.scope)) o.scope = 'own';
  if (!['none', 'service', 'all'].includes(o.visa)) o.visa = 'none';
  if (!['none', 'service', 'all'].includes(o.sites)) o.sites = 'none';
  if (!['rien', 'service', 'complet'].includes(o.recoit)) o.recoit = 'rien';
  o.backdate_days = Math.max(0, Math.min(365, Math.floor(Number(o.backdate_days) || 0)));
  if (key === 'admin') Object.assign(o, BUILTIN_ROLES[0].perms, { recoit: o.recoit }); // l'admin garde toujours tous les droits
  return o;
}
export function roleOf(db, key) {
  const r = db.get('SELECT * FROM roles WHERE key=?', key);
  return r ? { key: r.key, label: r.label, builtin: !!r.builtin, perms: normPerms(JSON.parse(r.perms), r.key) } : null;
}
export const permsOf = (db, user) => roleOf(db, user.role)?.perms ?? { ...BASE };
export function need(p, ...flags) { for (const f of flags) if (!p[f]) throw forbidden(); }

/** Un rapport (ou chantier) est dans la portée d'un utilisateur ? */
export function inScope(user, p, { user_id, service_id }) {
  if (p.scope === 'all') return true;
  if (user_id === user.id) return true;
  return p.scope === 'service' && service_id != null && service_id === user.service_id;
}
export function canVisa(user, p, report) {
  if (report.user_id === user.id || p.visa === 'none') return false;
  return p.visa === 'all' || (p.visa === 'service' && report.service_id != null && report.service_id === user.service_id);
}
export function siteIdsExtra(user) { try { return JSON.parse(user.extra_sites || '[]').map(Number); } catch { return []; } }
export function siteOpen(site, date) { return !!site.active && !(site.open_until && date > site.open_until); }
/** Chantiers où l'utilisateur peut saisir un rapport. */
export function writableSites(db, user, p, date) {
  if (!p.write) return [];
  const extra = siteIdsExtra(user);
  return db.all('SELECT s.*, sv.name AS service_name FROM sites s LEFT JOIN services sv ON sv.id=s.service_id ORDER BY s.name COLLATE NOCASE')
    .filter((s) => siteOpen(s, date) && (p.scope === 'all' || extra.includes(s.id) || (s.service_id != null && s.service_id === user.service_id)));
}

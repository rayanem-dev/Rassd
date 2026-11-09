import { bad } from './util.js';

export const DEFAULTS = {
  org_name: 'Mon organisation', org_tagline: 'Rapports journaliers', brand_color: '#E85D04', tz: 'Europe/Paris', base_url: '',
  label_site: 'Chantier', label_sites: 'Chantiers', label_service: 'Service', label_services: 'Services',
  work_days: [1, 2, 3, 4, 5],
  rep_require_effectif: true, rep_use_lignes: true, rep_use_avancement: true, rep_use_difficultes: true, rep_use_commentaire: true, rep_text_max: 1000,
  media_enabled: true, media_max_mb: 20, media_max_count: 20,
  conso_validation: 'avertir',
  auto_active: false, auto_hour: 19, send_copies_service: true, extra_addresses: [],
  reminder_active: false, reminder_hour: 16,
  smtp_host: '', smtp_port: 587, smtp_secure: false, smtp_user: '', smtp_pass: '', smtp_from: '',
  pw_min: 8, session_hours: 168,
};
const SECRET = new Set(['smtp_pass']);
const PRIVATE = new Set(['smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_pass', 'smtp_from', 'extra_addresses']);

const caches = new WeakMap();
export function getSettings(db) {
  let c = caches.get(db);
  if (c) return c;
  c = { ...DEFAULTS };
  for (const r of db.all('SELECT key,value FROM settings')) { if (r.key in DEFAULTS) { try { c[r.key] = JSON.parse(r.value); } catch { /* ignoré */ } } }
  caches.set(db, c);
  return c;
}
export function getState(db, key) { return db.get('SELECT value FROM settings WHERE key=?', '_' + key)?.value ?? null; }
export function setState(db, key, v) { db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', '_' + key, String(v)); }

function coerce(key, v) {
  const d = DEFAULTS[key];
  if (typeof d === 'boolean') return v === true || v === 'true' || v === 1 || v === '1';
  if (typeof d === 'number') { const n = Number(v); if (!isFinite(n)) throw bad(`Valeur numérique invalide : ${key}`); return n; }
  if (Array.isArray(d)) {
    const a = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/);
    return key === 'work_days' ? [...new Set(a.map(Number).filter((n) => n >= 1 && n <= 7))].sort() : a.map((x) => String(x).trim()).filter(Boolean);
  }
  return String(v ?? '').trim().slice(0, 300);
}
export function updateSettings(db, patch) {
  const out = {};
  for (const [k, raw] of Object.entries(patch || {})) {
    if (!(k in DEFAULTS)) continue;
    if (SECRET.has(k) && (raw === '' || raw == null || raw === '********')) continue; // inchangé
    const v = coerce(k, raw);
    if (k === 'brand_color' && !/^#[0-9a-fA-F]{6}$/.test(v)) throw bad('Couleur invalide (format #RRGGBB)');
    if (k === 'conso_validation' && !['ignorer', 'avertir', 'bloquer'].includes(v)) throw bad('Mode de validation invalide');
    if (k === 'auto_hour' || k === 'reminder_hour') { if (v < 0 || v > 23) throw bad('Heure entre 0 et 23'); }
    if (k === 'tz') { try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { throw bad('Fuseau horaire inconnu'); } }
    if (k === 'pw_min' && (v < 6 || v > 64)) throw bad('Longueur minimale du mot de passe : 6 à 64');
    if (k === 'media_max_mb' && (v < 1 || v > 200)) throw bad('Taille maximale des médias : 1 à 200 Mo');
    if (k === 'rep_text_max' && (v < 100 || v > 5000)) throw bad('Longueur des textes : 100 à 5000');
    out[k] = v;
  }
  db.tx(() => { for (const [k, v] of Object.entries(out)) db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v)); });
  caches.delete(db);
  return out;
}
/** Réglages envoyés au navigateur : les champs sensibles (SMTP, adresses) ne sortent que pour l'admin, mot de passe masqué. */
export function publicSettings(db, isAdmin) {
  const s = getSettings(db), o = {};
  for (const k of Object.keys(DEFAULTS)) {
    if (PRIVATE.has(k) && !isAdmin) continue;
    o[k] = SECRET.has(k) ? (s[k] ? '********' : '') : s[k];
  }
  return o;
}

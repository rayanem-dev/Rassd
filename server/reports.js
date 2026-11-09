import { mkdirSync, writeFileSync, readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { bad, forbidden, notFound, clean, isDate, addDays, todayIn, HttpError } from './util.js';
import { nowIso, audit } from './db.js';
import { getSettings } from './settings.js';
import { inScope, canVisa, siteOpen, siteIdsExtra } from './perms.js';

const num = (v, lo, hi, msg) => { const n = Number(v); if (!(n >= lo && n <= hi)) throw bad(msg); return n; };

/** Valide et nettoie un rapport selon la configuration de l'organisation. */
export function validateReport(body, S) {
  const max = S.rep_text_max;
  let eff = null;
  if (body.effectif === '' || body.effectif == null) { if (S.rep_require_effectif) throw bad('Effectif : nombre entier de 0 à 1000'); }
  else { eff = num(body.effectif, 0, 1000, 'Effectif : nombre entier de 0 à 1000'); if (!Number.isInteger(eff)) throw bad('Effectif : nombre entier de 0 à 1000'); }
  const lignes = [];
  if (S.rep_use_lignes && Array.isArray(body.lignes)) {
    for (const l of body.lignes.slice(0, 30)) {
      if (!l) continue;
      const zone = clean(l.zone, 120), texte = clean(l.texte, 600);
      let a = '';
      if (l.avancement !== '' && l.avancement != null) a = Math.round(num(l.avancement, 0, 100, 'Avancement d\'une ligne : entre 0 et 100 %') * 10) / 10;
      if (zone || texte || a !== '') { const g = { zone, texte, avancement: a }; if (l.routine === true || l.routine === 'true') g.routine = true; lignes.push(g); }
    }
  }
  let travaux = clean(body.travaux, max);
  if (travaux.length < 3 && !lignes.some((l) => l.texte.length >= 3)) throw bad('Décrivez les travaux réalisés');
  if (travaux.length < 3) travaux = lignes.map((l) => `* ${l.zone ? l.zone + ' : ' : ''}${l.texte}${l.avancement !== '' ? ` — ${l.avancement} %` : ''}`).join('\n').slice(0, 3000);
  let av = null;
  if (S.rep_use_avancement) {
    if (body.avancement !== '' && body.avancement != null) av = Math.round(num(body.avancement, 0, 100, 'Avancement : entre 0 et 100 %') * 10) / 10;
    else { const v = lignes.map((l) => l.avancement).filter((x) => x !== ''); if (v.length) av = Math.round(v.reduce((t, x) => t + x, 0) / v.length * 10) / 10; }
  }
  return {
    effectif: eff, avancement: av, travaux, lignes,
    difficultes: S.rep_use_difficultes ? clean(body.difficultes, max) : '', commentaire: S.rep_use_commentaire ? clean(body.commentaire, max) : '',
  };
}

export function isLocked(db, date, serviceId) {
  return serviceId != null && !!db.get("SELECT 1 FROM service_conso WHERE date=? AND service_id=? AND status='valide'", date, serviceId);
}
/** Peut-on modifier ce rapport / saisir à cette date ? (fenêtre de saisie + verrou de consolidation du service) */
export function editError(db, user, p, date, serviceId) {
  const today = todayIn(getSettings(db).tz);
  if (!isDate(date)) return 'Date invalide';
  if (date > today) return 'La date ne peut pas être dans le futur';
  if (date < addDays(today, -p.backdate_days)) return p.backdate_days ? `Saisie possible jusqu'à ${p.backdate_days} jour(s) en arrière seulement` : 'Un rapport ne peut être établi ou modifié que le jour même';
  if (isLocked(db, date, serviceId) && !(p.consolide_service && (p.scope === 'all' || user.service_id === serviceId))) return 'Le consolidé du service est validé pour ce jour : demandez au chef de service de le rouvrir.';
  return null;
}

export function upsertReport(db, user, p, body) {
  if (!p.write) throw forbidden('Votre rôle ne permet pas de saisir des rapports');
  const S = getSettings(db);
  const date = String(body.date || '');
  const site = db.get('SELECT * FROM sites WHERE id=?', Number(body.site_id));
  if (!site) throw bad(`${S.label_site} inconnu`);
  const extra = siteIdsExtra(user);
  if (!(p.scope === 'all' || extra.includes(site.id) || (site.service_id != null && site.service_id === user.service_id))) throw forbidden(`Ce ${S.label_site.toLowerCase()} n'est pas dans votre périmètre`);
  if (!siteOpen(site, date)) throw bad(`Ce ${S.label_site.toLowerCase()} est fermé à cette date`);
  const err = editError(db, user, p, date, site.service_id);
  if (err) throw new HttpError(err.startsWith('Le consolidé') ? 423 : 400, err);
  const r = validateReport(body, S), t = nowIso();
  const ex = db.get('SELECT id FROM reports WHERE date=? AND site_id=? AND user_id=?', date, site.id, user.id);
  if (ex) {
    db.run('UPDATE reports SET effectif=?,avancement=?,travaux=?,lignes=?,difficultes=?,commentaire=?,visa_by=NULL,visa_at=NULL,visa_note=\'\',updated_at=? WHERE id=?',
      r.effectif, r.avancement, r.travaux, JSON.stringify(r.lignes), r.difficultes, r.commentaire, t, ex.id);
    audit(db, user, 'rapport.modifie', `${date} · ${site.name}`);
    return { id: ex.id, created: false };
  }
  const id = db.run('INSERT INTO reports(date,site_id,user_id,effectif,avancement,travaux,lignes,difficultes,commentaire,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    date, site.id, user.id, r.effectif, r.avancement, r.travaux, JSON.stringify(r.lignes), r.difficultes, r.commentaire, t, t).id;
  audit(db, user, 'rapport.cree', `${date} · ${site.name}`);
  return { id, created: true };
}

const SELECT = `SELECT r.*, s.name AS site_name, s.ref AS site_ref, s.service_id AS service_id, sv.name AS service_name, sv.color AS service_color,
  u.name AS user_name, u.title AS user_title, v.name AS visa_name
  FROM reports r JOIN sites s ON s.id=r.site_id JOIN users u ON u.id=r.user_id
  LEFT JOIN services sv ON sv.id=s.service_id LEFT JOIN users v ON v.id=r.visa_by`;

export function decorate(db, rows, user, p) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const media = db.all(`SELECT id,report_id,kind,mime,size,name FROM media WHERE report_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids);
  const by = {};
  media.forEach((m) => (by[m.report_id] = by[m.report_id] || []).push(m));
  return rows.map((r) => {
    let lignes = []; try { lignes = JSON.parse(r.lignes); } catch { /* ignoré */ }
    const own = r.user_id === user.id;
    return { ...r, lignes, media: by[r.id] || [], mine: own, can_visa: canVisa(user, p, r), can_edit: own && p.write && !editError(db, user, p, r.date, r.service_id) };
  });
}
/** Liste filtrée et limitée à la portée de l'utilisateur. */
export function listReports(db, user, p, q = {}) {
  const w = [], a = [];
  if (q.from && isDate(q.from)) { w.push('r.date>=?'); a.push(q.from); }
  if (q.to && isDate(q.to)) { w.push('r.date<=?'); a.push(q.to); }
  if (q.date && isDate(q.date)) { w.push('r.date=?'); a.push(q.date); }
  if (q.site) { w.push('r.site_id=?'); a.push(Number(q.site)); }
  if (q.user) { w.push('r.user_id=?'); a.push(Number(q.user)); }
  if (q.service) { w.push('s.service_id=?'); a.push(Number(q.service)); }
  if (q.mine) { w.push('r.user_id=?'); a.push(user.id); }
  if (q.q) {
    const like = `%${String(q.q).toLowerCase().replace(/[%_]/g, '')}%`;
    w.push('(lower(r.travaux) LIKE ? OR lower(r.difficultes) LIKE ? OR lower(r.commentaire) LIKE ? OR lower(r.lignes) LIKE ? OR lower(s.name) LIKE ? OR lower(u.name) LIKE ?)');
    a.push(like, like, like, like, like, like);
  }
  if (p.scope === 'own') { w.push('r.user_id=?'); a.push(user.id); }
  else if (p.scope === 'service') { w.push('(r.user_id=? OR s.service_id=?)'); a.push(user.id, user.service_id ?? -1); }
  const lim = Math.min(Number(q.limit) || 300, 1000);
  const rows = db.all(`${SELECT}${w.length ? ' WHERE ' + w.join(' AND ') : ''} ORDER BY r.date DESC, s.name COLLATE NOCASE, u.name COLLATE NOCASE LIMIT ${lim}`, ...a);
  return decorate(db, rows, user, p);
}
export function getReport(db, id) { return db.get(`${SELECT} WHERE r.id=?`, id); }

export function setVisa(db, user, p, id, body) {
  const r = getReport(db, id);
  if (!r) throw notFound('Rapport introuvable');
  if (!canVisa(user, p, r)) throw forbidden('Vous ne pouvez pas viser ce rapport');
  if (body.retirer) db.run('UPDATE reports SET visa_by=NULL,visa_at=NULL,visa_note=\'\' WHERE id=?', id);
  else db.run('UPDATE reports SET visa_by=?,visa_at=?,visa_note=? WHERE id=?', user.id, nowIso(), clean(body.note, 300), id);
  audit(db, user, body.retirer ? 'rapport.visa_retire' : 'rapport.vise', `${r.date} · ${r.site_name} · ${r.user_name}`);
}
export function deleteReport(db, user, p, id, dataDir) {
  const r = getReport(db, id);
  if (!r) throw notFound('Rapport introuvable');
  const isAdmin = p.admin;
  if (!isAdmin) {
    if (r.user_id !== user.id) throw forbidden();
    const err = editError(db, user, p, r.date, r.service_id);
    if (err) throw bad(err);
  }
  for (const m of db.all('SELECT * FROM media WHERE report_id=?', id)) removeFile(dataDir, m.path);
  db.run('DELETE FROM reports WHERE id=?', id);
  audit(db, user, 'rapport.supprime', `${r.date} · ${r.site_name} · ${r.user_name}`);
}

// ---------- Médias (photos / vidéos) ----------
const MIME = { 'image/jpeg': ['jpg', 'image'], 'image/png': ['png', 'image'], 'image/webp': ['webp', 'image'], 'video/mp4': ['mp4', 'video'], 'video/webm': ['webm', 'video'], 'video/quicktime': ['mov', 'video'] };
function magicOk(mime, b) {
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (mime === 'image/png') return b.subarray(1, 4).toString() === 'PNG';
  if (mime === 'image/webp') return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP';
  if (mime === 'video/webm') return b[0] === 0x1a && b[1] === 0x45;
  return b.subarray(4, 8).toString() === 'ftyp'; // mp4 / mov
}
export function addMedia(db, user, p, reportId, buf, mime, name, dataDir) {
  const S = getSettings(db);
  if (!S.media_enabled) throw bad('Les photos et vidéos sont désactivées');
  const r = getReport(db, reportId);
  if (!r) throw notFound('Rapport introuvable');
  if (r.user_id !== user.id && !p.admin) throw forbidden();
  const err = editError(db, user, p, r.date, r.service_id);
  if (err && !p.admin) throw bad(err);
  const kind = MIME[mime];
  if (!kind) throw bad('Format non pris en charge (JPEG, PNG, WebP, MP4, WebM, MOV)');
  if (!buf.length || !magicOk(mime, buf)) throw bad('Le fichier ne correspond pas au format annoncé');
  if (buf.length > S.media_max_mb * 1048576) throw bad(`Fichier trop lourd (${S.media_max_mb} Mo au plus)`);
  if (db.get('SELECT COUNT(*) AS n FROM media WHERE report_id=?', reportId).n >= S.media_max_count) throw bad(`${S.media_max_count} médias au plus par rapport`);
  const rel = join('media', r.date, `${randomBytes(10).toString('hex')}.${kind[0]}`);
  mkdirSync(join(dataDir, 'media', r.date), { recursive: true });
  writeFileSync(join(dataDir, rel), buf);
  const id = db.run('INSERT INTO media(report_id,user_id,kind,mime,size,name,path,created_at) VALUES(?,?,?,?,?,?,?,?)', reportId, user.id, kind[1], mime, buf.length, clean(name, 120), rel, nowIso()).id;
  return { id, kind: kind[1], mime, size: buf.length, name: clean(name, 120) };
}
export function removeFile(dataDir, rel) { try { const f = join(dataDir, rel); if (existsSync(f)) unlinkSync(f); } catch { /* ignoré */ } }
export function removeMedia(db, user, p, id, dataDir) {
  const m = db.get('SELECT m.*, r.date, s.service_id FROM media m JOIN reports r ON r.id=m.report_id JOIN sites s ON s.id=r.site_id WHERE m.id=?', id);
  if (!m) throw notFound();
  if (m.user_id !== user.id && !p.admin) throw forbidden();
  const err = editError(db, user, p, m.date, m.service_id);
  if (err && !p.admin) throw bad(err);
  removeFile(dataDir, m.path);
  db.run('DELETE FROM media WHERE id=?', id);
}
export function readMedia(db, user, p, id, dataDir) {
  const m = db.get('SELECT m.*, r.user_id AS owner, s.service_id FROM media m JOIN reports r ON r.id=m.report_id JOIN sites s ON s.id=r.site_id WHERE m.id=?', id);
  if (!m) throw notFound();
  if (!inScope(user, p, { user_id: m.owner, service_id: m.service_id })) throw forbidden();
  return { mime: m.mime, name: m.name, data: readFileSync(join(dataDir, m.path)) };
}

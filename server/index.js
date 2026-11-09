import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, createReadStream, unlinkSync } from 'node:fs';
import { join, resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { HttpError, bad, forbidden, notFound, clean, isDate, todayIn, esc, addDays, dateLongue } from './util.js';
import { openDb, nowIso, audit } from './db.js';
import { getSettings, updateSettings, publicSettings } from './settings.js';
import { hashPassword, checkPassword, genPassword, createSession, userFromToken, destroySession, destroyUserSessions, destroyOtherSessions, parseCookies, checkLock, noteFail, clearFails, checkPasswordPolicy } from './auth.js';
import { seedRoles, roleOf, permsOf, normPerms, writableSites, siteIdsExtra, BASE } from './perms.js';
import { upsertReport, listReports, getReport, setVisa, deleteReport, addMedia, removeMedia, readMedia } from './reports.js';
import { buildSnapshot, filterService, getServiceConso, saveServiceConso, generateConso, renderConso } from './conso.js';
import { sendDaily, recipients, startScheduler } from './notify.js';
import { smtpSend, processOutbox } from './mailer.js';
import { computeStats } from './stats.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = resolve(HERE, '../public');
const PKG = JSON.parse(readFileSync(resolve(HERE, '../package.json'), 'utf8'));
const CHANGELOG = resolve(HERE, '../changelog.json');
const MIMES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const COOKIE = 'raasd_sid';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createApp({ dbFile = process.env.RAASD_DB || './data/raasd.db', dataDir = process.env.RAASD_DATA || './data', scheduler = false } = {}) {
  dataDir = resolve(dataDir);
  mkdirSync(dataDir, { recursive: true });
  const db = openDb(dbFile === ':memory:' ? dbFile : resolve(dbFile));
  seedRoles(db);
  const routes = [];
  /** guard : null = public, 'user' = connecté, ou fonction (p, user) qui lève une erreur si refus */
  const R = (method, path, guard, fn, opts) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), guard, fn, opts });
  const needAdmin = (p) => { if (!p.admin) throw forbidden(); };
  const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, title: u.title, phone: u.phone, role: u.role, service_id: u.service_id, must_change: !!u.must_change };
  const today = () => todayIn(getSettings(db).tz);
  const dateParam = (v) => { const d = v || today(); if (!isDate(d)) throw bad('Date invalide'); return d; };
  const num = (v, msg) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw bad(msg); return n; };
  const htmlOf = (snap, extra = {}) => { const S = getSettings(db); return renderConso(snap, { org: S.org_name, color: S.brand_color, labels: { site: S.label_site, sites: S.label_sites, service: S.label_service }, ...extra }); };

  // ================= Amorçage / session =================
  R('GET', '/api/boot', null, () => {
    const S = getSettings(db);
    return { configured: !!db.get('SELECT 1 FROM users LIMIT 1'), org_name: S.org_name, org_tagline: S.org_tagline, brand_color: S.brand_color, version: PKG.version };
  });
  R('POST', '/api/setup', null, ({ body, res, req }) => {
    if (db.get('SELECT 1 FROM users LIMIT 1')) throw forbidden('Déjà configuré');
    const email = clean(body.email, 120), name = clean(body.name, 80);
    if (!EMAIL_RE.test(email) || !name) throw bad('Nom et e-mail valides requis');
    checkPasswordPolicy(db, body.password);
    updateSettings(db, { org_name: clean(body.org_name, 80) || 'Mon organisation', tz: body.tz || 'Europe/Paris' });
    const id = db.run('INSERT INTO users(email,name,role,pass_hash,must_change,created_at) VALUES(?,?,?,?,0,?)', email, name, 'admin', hashPassword(body.password), nowIso()).id;
    // services de départ (modifiables)
    if (Array.isArray(body.services)) body.services.map((s) => clean(s, 60)).filter(Boolean).slice(0, 20).forEach((s, i) => db.run('INSERT OR IGNORE INTO services(name,position) VALUES(?,?)', s, i));
    const user = db.get('SELECT * FROM users WHERE id=?', id);
    audit(db, user, 'installation', 'Première configuration');
    return startSession(res, req, user);
  });
  function startSession(res, req, user) {
    const { token, maxAge } = createSession(db, user.id, req.headers['user-agent']);
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
    db.run('UPDATE users SET last_login=? WHERE id=?', nowIso(), user.id);
    return { ok: true, user: publicUser(user) };
  }
  R('POST', '/api/login', null, ({ body, res, req }) => {
    const email = clean(body.email, 120).toLowerCase(), key = `${req.socket.remoteAddress}|${email}`;
    checkLock(key);
    const u = db.get('SELECT * FROM users WHERE email=? AND active=1', email);
    if (!u || !checkPassword(String(body.password ?? ''), u.pass_hash)) { noteFail(key); throw new HttpError(401, 'E-mail ou mot de passe incorrect'); }
    clearFails(key);
    audit(db, u, 'connexion');
    return startSession(res, req, u);
  });
  R('POST', '/api/logout', null, ({ req, res }) => {
    const t = parseCookies(req.headers.cookie)[COOKIE]; if (t) destroySession(db, t);
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
    return { ok: true };
  });
  R('GET', '/api/me', 'user', ({ user, p }) => {
    const role = roleOf(db, user.role);
    return { user: publicUser(user), role: { key: role.key, label: role.label }, perms: p, settings: publicSettings(db, p.admin), today: today(), version: PKG.version, service: user.service_id ? db.get('SELECT id,name FROM services WHERE id=?', user.service_id) : null };
  });
  R('PATCH', '/api/me', 'user', ({ user, body }) => {
    const name = clean(body.name, 80); if (!name) throw bad('Nom requis');
    db.run('UPDATE users SET name=?,phone=?,title=? WHERE id=?', name, clean(body.phone, 40), clean(body.title, 80), user.id);
    return { ok: true };
  });
  R('POST', '/api/me/password', 'user', ({ user, body, req }) => {
    if (!checkPassword(String(body.current ?? ''), user.pass_hash)) throw bad('Mot de passe actuel incorrect');
    checkPasswordPolicy(db, body.next);
    db.run('UPDATE users SET pass_hash=?,must_change=0 WHERE id=?', hashPassword(body.next), user.id);
    destroyOtherSessions(db, user.id, parseCookies(req.headers.cookie)[COOKIE]);
    audit(db, user, 'mot_de_passe.change');
    return { ok: true };
  });

  // ================= Référentiels =================
  R('GET', '/api/ref', 'user', ({ user, p, q }) => {
    const date = dateParam(q.date), extra = siteIdsExtra(user);
    const sv = db.all('SELECT id,name,color,active FROM services ORDER BY position,name COLLATE NOCASE');
    const sites = db.all('SELECT s.*, sv.name AS service_name FROM sites s LEFT JOIN services sv ON sv.id=s.service_id ORDER BY s.name COLLATE NOCASE')
      .filter((s) => p.scope === 'all' || extra.includes(s.id) || (s.service_id != null && s.service_id === user.service_id));
    const users = db.all('SELECT id,name,service_id,title FROM users WHERE active=1 ORDER BY name COLLATE NOCASE')
      .filter((u) => p.scope === 'all' || u.id === user.id || (p.scope === 'service' && u.service_id === user.service_id));
    return { services: sv, sites, users, writable: writableSites(db, user, p, date).map((s) => s.id) };
  });

  // ================= Rapports =================
  R('GET', '/api/reports', 'user', ({ user, p, q }) => listReports(db, user, p, q));
  R('GET', '/api/reports/last', 'user', ({ user, q }) => {
    const r = db.get('SELECT * FROM reports WHERE site_id=? AND user_id=? AND date<? ORDER BY date DESC LIMIT 1', num(q.site, 'Chantier requis'), user.id, dateParam(q.date));
    if (!r) return { report: null };
    return { report: { ...r, lignes: JSON.parse(r.lignes) } };
  });
  R('POST', '/api/reports', 'user', ({ user, p, body }) => upsertReport(db, user, p, body));
  R('DELETE', '/api/reports/:id', 'user', ({ user, p, params }) => { deleteReport(db, user, p, Number(params.id), dataDir); return { ok: true }; });
  R('POST', '/api/reports/:id/visa', 'user', ({ user, p, params, body }) => { setVisa(db, user, p, Number(params.id), body); return { ok: true }; });
  R('POST', '/api/reports/:id/media', 'user', ({ user, p, params, q, raw, req }) =>
    addMedia(db, user, p, Number(params.id), raw, String(req.headers['content-type'] || '').split(';')[0], q.name, dataDir), { raw: true });
  R('GET', '/api/media/:id', 'user', ({ user, p, params, res }) => {
    const m = readMedia(db, user, p, Number(params.id), dataDir);
    res.writeHead(200, { 'Content-Type': m.mime, 'Content-Length': m.data.length, 'Cache-Control': 'private, max-age=3600', 'Content-Disposition': `inline; filename="${encodeURIComponent(m.name || 'media')}"` });
    res.end(m.data); return null;
  });
  R('DELETE', '/api/media/:id', 'user', ({ user, p, params }) => { removeMedia(db, user, p, Number(params.id), dataDir); return { ok: true }; });

  // ================= Consolidation par service (chef de service) =================
  const serviceTarget = (user, p, q) => {
    if (!(p.consolide_service || p.scope === 'all')) throw forbidden();
    const id = Number(q.service || user.service_id);
    if (!id) throw bad(`Aucun ${getSettings(db).label_service.toLowerCase()} sélectionné`);
    if (p.scope !== 'all' && id !== user.service_id) throw forbidden();
    return id;
  };
  R('GET', '/api/service-conso', 'user', ({ user, p, q }) => {
    const date = dateParam(q.date), sid = serviceTarget(user, p, q), c = getServiceConso(db, date, sid);
    const reports = listReports(db, user, p, { date, service: sid, limit: 1000 });
    return { ...c, reports, can_validate: p.consolide_service && (p.scope === 'all' || sid === user.service_id) };
  });
  R('PUT', '/api/service-conso', 'user', ({ user, p, body }) => {
    if (!p.consolide_service) throw forbidden();
    const sid = num(body.service_id, 'Service requis');
    if (p.scope !== 'all' && sid !== user.service_id) throw forbidden();
    saveServiceConso(db, user, dateParam(body.date), sid, body);
    return { ok: true };
  });
  R('GET', '/api/service-conso/html', 'user', ({ user, p, q }) => {
    const date = dateParam(q.date), sid = serviceTarget(user, p, q), s = filterService(buildSnapshot(db, date), sid);
    return { html: htmlOf(s, { photos: true, title: `Rapport du service ${s.services[0]?.name || ''}` }) };
  });

  // ================= Synthèse générale / consolidés (direction) =================
  const needGlobal = (p) => { if (!(p.consolide_global || p.scope === 'all')) throw forbidden(); };
  R('GET', '/api/synthese', needGlobal, ({ q }) => buildSnapshot(db, dateParam(q.date)));
  R('GET', '/api/synthese/html', needGlobal, ({ q }) => ({ html: htmlOf(buildSnapshot(db, dateParam(q.date)), { photos: true, title: 'Rapport journalier (aperçu)' }) }));
  R('GET', '/api/consolides', needGlobal, ({ q }) => db.all('SELECT id,date,version,kind,generated_by,generated_at,sent_at FROM consolides WHERE (?1 IS NULL OR date=?1) ORDER BY date DESC, version DESC LIMIT 100', q.date && isDate(q.date) ? q.date : null));
  R('POST', '/api/consolides', (p) => { if (!p.consolide_global) throw forbidden(); }, ({ user, body }) => generateConso(db, user, dateParam(body.date), 'manuel', { force: !!body.force }));
  R('GET', '/api/consolides/:id/html', needGlobal, ({ params }) => {
    const c = db.get('SELECT * FROM consolides WHERE id=?', Number(params.id));
    if (!c) throw notFound();
    return { html: htmlOf(JSON.parse(c.data), { photos: true, title: `Rapport journalier consolidé — v${c.version}` }), meta: { id: c.id, date: c.date, version: c.version } };
  });
  R('GET', '/api/send-preview', needGlobal, ({ q }) => { const d = dateParam(q.date); return { date: d, recipients: recipients(db, d) }; });
  R('POST', '/api/consolides/send', (p) => { if (!p.consolide_global) throw forbidden(); }, async ({ user, body }) => sendDaily(db, dateParam(body.date), user, 'manuel'));

  // ================= Statistiques / export =================
  R('GET', '/api/stats', (p) => { if (!p.stats) throw forbidden(); }, ({ user, p, q }) => computeStats(db, user, p, q));
  R('GET', '/api/export/reports.csv', (p) => { if (!(p.stats || p.admin)) throw forbidden(); }, ({ user, p, q, res }) => {
    const rows = listReports(db, user, p, { ...q, limit: 1000 });
    const S = getSettings(db), cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const head = ['Date', S.label_service, S.label_site, 'Agent', 'Effectif', 'Avancement %', 'Travaux', 'Difficultés', 'Commentaire', 'Visa'];
    const csv = '﻿' + [head, ...rows.map((r) => [r.date, r.service_name, r.site_name, r.user_name, r.effectif, r.avancement, r.travaux, r.difficultes, r.commentaire, r.visa_name || ''])].map((l) => l.map(cell).join(';')).join('\r\n');
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="rapports.csv"' }); res.end(csv); return null;
  });

  // ================= Chantiers (admin, ou chef de service pour son service) =================
  const needSites = (p) => { if (p.sites === 'none') throw forbidden(); };
  const siteBody = (user, p, b, cur) => {
    const name = clean(b.name, 120); if (!name) throw bad('Nom requis');
    let service_id = b.service_id ? Number(b.service_id) : null;
    if (p.sites === 'service') service_id = user.service_id;
    if (service_id && !db.get('SELECT 1 FROM services WHERE id=?', service_id)) throw bad('Service inconnu');
    const open_until = b.open_until ? (isDate(b.open_until) ? b.open_until : (() => { throw bad('Date de fermeture invalide'); })()) : null;
    return { name, ref: clean(b.ref, 60), service_id, open_until, active: b.active === undefined ? (cur ? cur.active : 1) : (b.active ? 1 : 0) };
  };
  R('GET', '/api/manage/sites', needSites, ({ user, p }) => db.all('SELECT s.*, sv.name AS service_name, (SELECT COUNT(*) FROM reports r WHERE r.site_id=s.id) AS rapports FROM sites s LEFT JOIN services sv ON sv.id=s.service_id ORDER BY s.name COLLATE NOCASE')
    .filter((s) => p.sites === 'all' || s.service_id === user.service_id));
  R('POST', '/api/manage/sites', needSites, ({ user, p, body }) => {
    const s = siteBody(user, p, body);
    const id = db.run('INSERT INTO sites(name,ref,service_id,active,open_until,created_at) VALUES(?,?,?,?,?,?)', s.name, s.ref, s.service_id, s.active, s.open_until, nowIso()).id;
    audit(db, user, 'site.cree', s.name); return { id };
  });
  R('PATCH', '/api/manage/sites/:id', needSites, ({ user, p, params, body }) => {
    const cur = db.get('SELECT * FROM sites WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    if (p.sites === 'service' && cur.service_id !== user.service_id) throw forbidden();
    const s = siteBody(user, p, { ...cur, ...body }, cur);
    db.run('UPDATE sites SET name=?,ref=?,service_id=?,active=?,open_until=? WHERE id=?', s.name, s.ref, s.service_id, s.active, s.open_until, cur.id);
    audit(db, user, 'site.modifie', s.name); return { ok: true };
  });
  R('DELETE', '/api/manage/sites/:id', needSites, ({ user, p, params }) => {
    const cur = db.get('SELECT * FROM sites WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    if (p.sites === 'service' && cur.service_id !== user.service_id) throw forbidden();
    if (db.get('SELECT 1 FROM reports WHERE site_id=?', cur.id)) throw bad('Des rapports existent : désactivez-le plutôt que de le supprimer.');
    db.run('DELETE FROM sites WHERE id=?', cur.id); audit(db, user, 'site.supprime', cur.name); return { ok: true };
  });

  // ================= Administration =================
  const A = needAdmin;
  const userRow = (u) => ({ id: u.id, name: u.name, email: u.email, title: u.title, phone: u.phone, role: u.role, service_id: u.service_id, active: !!u.active, must_change: !!u.must_change, extra_sites: siteIdsExtra(u), last_login: u.last_login, rapports: u.rapports });
  const adminsLeft = (exceptId) => db.get("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1 AND id<>?", exceptId).n;
  function userInput(b, cur) {
    const email = clean(b.email ?? cur?.email, 120).toLowerCase(), name = clean(b.name ?? cur?.name, 80);
    if (!EMAIL_RE.test(email)) throw bad('E-mail invalide'); if (!name) throw bad('Nom requis');
    const role = b.role ?? cur?.role; if (!roleOf(db, role)) throw bad('Rôle inconnu');
    const service_id = (b.service_id === undefined ? cur?.service_id : b.service_id) || null;
    if (service_id && !db.get('SELECT 1 FROM services WHERE id=?', Number(service_id))) throw bad('Service inconnu');
    const extra = Array.isArray(b.extra_sites) ? b.extra_sites.map(Number).filter(Boolean) : (cur ? siteIdsExtra(cur) : []);
    return { email, name, role, service_id: service_id ? Number(service_id) : null, title: clean(b.title ?? cur?.title, 80), phone: clean(b.phone ?? cur?.phone, 40), extra_sites: JSON.stringify(extra) };
  }
  R('GET', '/api/admin/users', A, () => db.all('SELECT u.*, (SELECT COUNT(*) FROM reports r WHERE r.user_id=u.id) AS rapports FROM users u ORDER BY u.active DESC, u.name COLLATE NOCASE').map(userRow));
  R('POST', '/api/admin/users', A, ({ user, body }) => {
    const u = userInput(body), pw = body.password ? String(body.password) : genPassword();
    checkPasswordPolicy(db, pw);
    if (db.get('SELECT 1 FROM users WHERE email=?', u.email)) throw bad('Cet e-mail existe déjà');
    const id = db.run('INSERT INTO users(email,name,title,phone,role,service_id,extra_sites,pass_hash,must_change,created_at) VALUES(?,?,?,?,?,?,?,?,1,?)', u.email, u.name, u.title, u.phone, u.role, u.service_id, u.extra_sites, hashPassword(pw), nowIso()).id;
    audit(db, user, 'utilisateur.cree', `${u.name} (${u.role})`);
    return { id, password: pw };
  });
  R('PATCH', '/api/admin/users/:id', A, ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM users WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    const u = userInput(body, cur), active = body.active === undefined ? cur.active : (body.active ? 1 : 0);
    if (db.get('SELECT 1 FROM users WHERE email=? AND id<>?', u.email, cur.id)) throw bad('Cet e-mail existe déjà');
    if (cur.role === 'admin' && (u.role !== 'admin' || !active) && !adminsLeft(cur.id)) throw bad('Il doit rester au moins un administrateur actif');
    if (cur.id === user.id && !active) throw bad('Vous ne pouvez pas désactiver votre propre compte');
    db.run('UPDATE users SET email=?,name=?,title=?,phone=?,role=?,service_id=?,extra_sites=?,active=? WHERE id=?', u.email, u.name, u.title, u.phone, u.role, u.service_id, u.extra_sites, active, cur.id);
    if (!active) destroyUserSessions(db, cur.id);
    audit(db, user, 'utilisateur.modifie', `${u.name} (${u.role})${active ? '' : ' · désactivé'}`);
    return { ok: true };
  });
  R('POST', '/api/admin/users/:id/reset-password', A, ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM users WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    const pw = body.password ? String(body.password) : genPassword(); checkPasswordPolicy(db, pw);
    db.run('UPDATE users SET pass_hash=?,must_change=1 WHERE id=?', hashPassword(pw), cur.id); destroyUserSessions(db, cur.id);
    audit(db, user, 'utilisateur.mot_de_passe_reinitialise', cur.name); return { password: pw };
  });
  R('DELETE', '/api/admin/users/:id', A, ({ user, params }) => {
    const cur = db.get('SELECT * FROM users WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    if (cur.id === user.id) throw bad('Vous ne pouvez pas supprimer votre propre compte');
    if (cur.role === 'admin' && !adminsLeft(cur.id)) throw bad('Il doit rester au moins un administrateur');
    if (db.get('SELECT 1 FROM reports WHERE user_id=?', cur.id)) throw bad('Cet utilisateur a des rapports : désactivez-le plutôt que de le supprimer.');
    db.run('DELETE FROM users WHERE id=?', cur.id); audit(db, user, 'utilisateur.supprime', cur.name); return { ok: true };
  });
  /** Import CSV : « nom;e-mail;rôle;service;fonction » (une ligne par personne, en-tête facultative). Mots de passe générés, renvoyés une seule fois. */
  R('POST', '/api/admin/users/import', A, ({ user, body }) => {
    const lines = String(body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500), out = { created: [], errors: [] };
    const roles = Object.fromEntries(db.all('SELECT key,label FROM roles').flatMap((r) => [[r.key.toLowerCase(), r.key], [r.label.toLowerCase(), r.key]]));
    const sv = Object.fromEntries(db.all('SELECT id,name FROM services').map((s) => [s.name.toLowerCase(), s.id]));
    lines.forEach((line, i) => {
      const c = line.split(/[;\t,]/).map((x) => x.trim());
      if (i === 0 && /mail/i.test(c[1] || '') && !EMAIL_RE.test(c[1])) return;
      try {
        const role = roles[(c[2] || 'agent').toLowerCase()]; if (!role) throw bad(`rôle « ${c[2]} » inconnu`);
        const sid = c[3] ? sv[c[3].toLowerCase()] : null; if (c[3] && !sid) throw bad(`service « ${c[3]} » inconnu`);
        const u = userInput({ name: c[0], email: c[1], role, service_id: sid, title: c[4] }), pw = genPassword();
        if (db.get('SELECT 1 FROM users WHERE email=?', u.email)) throw bad('e-mail déjà utilisé');
        db.run('INSERT INTO users(email,name,title,role,service_id,pass_hash,must_change,created_at) VALUES(?,?,?,?,?,?,1,?)', u.email, u.name, u.title, u.role, u.service_id, hashPassword(pw), nowIso());
        out.created.push({ name: u.name, email: u.email, password: pw });
      } catch (e) { out.errors.push(`Ligne ${i + 1} : ${e.message}`); }
    });
    audit(db, user, 'utilisateur.import', `${out.created.length} créé(s)`);
    return out;
  });

  R('GET', '/api/admin/services', A, () => db.all('SELECT s.*, (SELECT COUNT(*) FROM users u WHERE u.service_id=s.id AND u.active=1) AS utilisateurs, (SELECT COUNT(*) FROM sites x WHERE x.service_id=s.id) AS sites FROM services s ORDER BY position,name COLLATE NOCASE'));
  const svcInput = (b) => { const name = clean(b.name, 60); if (!name) throw bad('Nom requis'); const color = /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : '#E85D04'; return { name, color, position: Math.max(0, Math.floor(Number(b.position) || 0)) }; };
  R('POST', '/api/admin/services', A, ({ user, body }) => {
    const s = svcInput(body); if (db.get('SELECT 1 FROM services WHERE name=?', s.name)) throw bad('Ce nom existe déjà');
    const id = db.run('INSERT INTO services(name,color,position) VALUES(?,?,?)', s.name, s.color, s.position).id; audit(db, user, 'service.cree', s.name); return { id };
  });
  R('PATCH', '/api/admin/services/:id', A, ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM services WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    const s = svcInput({ ...cur, ...body }); if (db.get('SELECT 1 FROM services WHERE name=? AND id<>?', s.name, cur.id)) throw bad('Ce nom existe déjà');
    db.run('UPDATE services SET name=?,color=?,position=?,active=? WHERE id=?', s.name, s.color, s.position, body.active === undefined ? cur.active : (body.active ? 1 : 0), cur.id);
    audit(db, user, 'service.modifie', s.name); return { ok: true };
  });
  R('DELETE', '/api/admin/services/:id', A, ({ user, params }) => {
    const cur = db.get('SELECT * FROM services WHERE id=?', Number(params.id)); if (!cur) throw notFound();
    if (db.get('SELECT 1 FROM users WHERE service_id=?', cur.id) || db.get('SELECT 1 FROM sites WHERE service_id=?', cur.id)) throw bad('Des utilisateurs ou des chantiers y sont rattachés : déplacez-les d\'abord.');
    db.run('DELETE FROM services WHERE id=?', cur.id); audit(db, user, 'service.supprime', cur.name); return { ok: true };
  });

  R('GET', '/api/admin/roles', A, () => db.all('SELECT * FROM roles ORDER BY builtin DESC, label COLLATE NOCASE').map((r) => ({ key: r.key, label: r.label, builtin: !!r.builtin, perms: normPerms(JSON.parse(r.perms), r.key), utilisateurs: db.get('SELECT COUNT(*) AS n FROM users WHERE role=?', r.key).n })));
  R('POST', '/api/admin/roles', A, ({ user, body }) => {
    const label = clean(body.label, 60); if (!label) throw bad('Nom requis');
    const key = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    if (!key || db.get('SELECT 1 FROM roles WHERE key=?', key)) throw bad('Un rôle de ce nom existe déjà');
    db.run('INSERT INTO roles(key,label,perms) VALUES(?,?,?)', key, label, JSON.stringify(normPerms(body.perms, key))); audit(db, user, 'role.cree', label); return { key };
  });
  R('PATCH', '/api/admin/roles/:key', A, ({ user, params, body }) => {
    const cur = db.get('SELECT * FROM roles WHERE key=?', params.key); if (!cur) throw notFound();
    const label = clean(body.label ?? cur.label, 60) || cur.label;
    db.run('UPDATE roles SET label=?,perms=? WHERE key=?', label, JSON.stringify(normPerms({ ...JSON.parse(cur.perms), ...(body.perms || {}) }, cur.key)), cur.key);
    audit(db, user, 'role.modifie', label); return { ok: true };
  });
  R('DELETE', '/api/admin/roles/:key', A, ({ user, params }) => {
    const cur = db.get('SELECT * FROM roles WHERE key=?', params.key); if (!cur) throw notFound();
    if (cur.builtin) throw bad('Un rôle de base ne peut pas être supprimé'); if (db.get('SELECT 1 FROM users WHERE role=?', cur.key)) throw bad('Des utilisateurs ont ce rôle');
    db.run('DELETE FROM roles WHERE key=?', cur.key); audit(db, user, 'role.supprime', cur.label); return { ok: true };
  });

  R('GET', '/api/admin/settings', A, () => publicSettings(db, true));
  R('PUT', '/api/admin/settings', A, ({ user, body }) => { const o = updateSettings(db, body); audit(db, user, 'parametres.modifie', Object.keys(o).filter((k) => k !== 'smtp_pass').join(', ')); return publicSettings(db, true); });
  R('POST', '/api/admin/smtp-test', A, async ({ body, user }) => {
    const to = clean(body.to || user.email, 120); if (!EMAIL_RE.test(to)) throw bad('Adresse invalide');
    try { await smtpSend(getSettings(db), { to, subject: 'Test Raasd', html: '<p>Si vous lisez ce message, l\'envoi d\'e-mails fonctionne ✔</p>' }); } catch (e) { throw bad(e.message); }
    return { ok: true, to };
  });
  R('GET', '/api/admin/outbox', A, ({ q }) => db.all('SELECT id,to_addr,subject,kind,status,error,attempts,created_at,sent_at FROM outbox WHERE (?1 IS NULL OR status=?1) ORDER BY id DESC LIMIT 200', q.status || null));
  R('GET', '/api/admin/outbox/:id', A, ({ params }) => { const m = db.get('SELECT * FROM outbox WHERE id=?', Number(params.id)); if (!m) throw notFound(); return m; });
  R('POST', '/api/admin/outbox/retry', A, async () => { db.run("UPDATE outbox SET status='en_attente',attempts=0 WHERE status='echec'"); return processOutbox(db); });
  R('GET', '/api/admin/audit', A, ({ q }) => {
    const like = q.q ? `%${String(q.q).toLowerCase()}%` : null;
    return db.all('SELECT * FROM audit WHERE (?1 IS NULL OR lower(action||detail||user_name) LIKE ?1) ORDER BY id DESC LIMIT 300', like);
  });
  R('GET', '/api/admin/backup', A, ({ user, res }) => {
    const tmp = join(tmpdir(), `raasd-backup-${Date.now()}.db`);
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    audit(db, user, 'sauvegarde.telechargee');
    const size = statSync(tmp).size;
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size, 'Content-Disposition': `attachment; filename="raasd-${todayIn(getSettings(db).tz)}.db"` });
    const s = createReadStream(tmp); s.pipe(res); s.on('close', () => { try { unlinkSync(tmp); } catch { /* ignoré */ } }); return null;
  });

  // ================= Dispatch =================
  const send = (res, status, data, headers = {}) => { const b = typeof data === 'string' ? data : JSON.stringify(data); res.writeHead(status, { 'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(b); };
  const readBody = (req, limit) => new Promise((ok, ko) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { ko(new HttpError(413, 'Fichier trop volumineux')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', ko);
  });

  async function handleApi(req, res, url) {
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) throw notFound('Route inconnue');
    const params = { ...url.pathname.match(r.re).groups }, q = Object.fromEntries(url.searchParams);
    let user = null, p = null;
    if (r.guard) {
      user = userFromToken(db, parseCookies(req.headers.cookie)[COOKIE]);
      if (!user) throw new HttpError(401, 'Session expirée', 'SESSION');
      p = permsOf(db, user);
      if (typeof r.guard === 'function') r.guard(p, user);
    }
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'raasd') throw forbidden('Requête non autorisée');
    let body = {}, raw = null;
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      if (r.opts?.raw) raw = await readBody(req, (getSettings(db).media_max_mb + 1) * 1048576);
      else { const buf = await readBody(req, 2 * 1048576); if (buf.length) { try { body = JSON.parse(buf.toString('utf8')); } catch { throw bad('JSON invalide'); } } }
    }
    if (user?.must_change && !['/api/me', '/api/me/password', '/api/logout'].includes(url.pathname)) throw new HttpError(403, 'Changez d\'abord votre mot de passe', 'MUST_CHANGE');
    const out = await r.fn({ req, res, db, user, p, q, params, body, raw });
    if (out === null) return;
    send(res, 200, out ?? { ok: true });
  }

  function serveStatic(req, res, url) {
    if (url.pathname === '/version.json') return send(res, 200, { version: PKG.version });
    if (url.pathname === '/changelog.json') return send(res, 200, existsSync(CHANGELOG) ? JSON.parse(readFileSync(CHANGELOG, 'utf8')) : []);
    let f = resolve(PUBLIC, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!f.startsWith(PUBLIC) || !existsSync(f) || !statSync(f).isFile()) f = join(PUBLIC, 'index.html');
    const ext = extname(f);
    res.writeHead(200, { 'Content-Type': MIMES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=86400' });
    createReadStream(f).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url); else serveStatic(req, res, url);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof HttpError) send(res, e.status, { error: e.message, code: e.code });
      else { console.error('[raasd]', e); send(res, 500, { error: 'Erreur interne' }); }
    }
  });
  if (scheduler) startScheduler(db);
  return { server, db, dataDir };
}

// Lancement direct : node server/index.js
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '0.0.0.0';
  const { server } = createApp({ scheduler: true });
  server.listen(port, host, () => console.log(`Raasd ${PKG.version} — http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`));
}

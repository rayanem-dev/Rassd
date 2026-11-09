import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { tick } from '../server/notify.js';

const dir = mkdtempSync(join(tmpdir(), 'raasd-'));
const { server, db } = createApp({ dbFile: ':memory:', dataDir: dir });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function client() {
  let cookie = '';
  const call = async (method, path, body, opts = {}) => {
    const res = await fetch(base + path, { method, headers: { 'x-requested-with': 'raasd', cookie, ...(body && !opts.raw ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) }, body: opts.raw ? body : body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data };
  };
  return call;
}
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.data)); return r.data; };

// faux serveur SMTP : mémorise les messages
const mails = [];
const smtp = net.createServer((s) => {
  let data = false, cur = '', rcpt = '';
  s.write('220 fake\r\n');
  let buf = '';
  s.on('data', (d) => {
    buf += d.toString();
    if (data) { if (buf.endsWith('\r\n.\r\n')) { mails.push({ rcpt, raw: buf }); buf = ''; data = false; s.write('250 ok\r\n'); } return; }
    let i; while ((i = buf.indexOf('\r\n')) >= 0 && !data) {
      const l = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^EHLO/.test(l)) s.write('250-fake\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/.test(l)) s.write('235 ok\r\n');
      else if (/^MAIL/.test(l)) s.write('250 ok\r\n');
      else if (/^RCPT/.test(l)) { rcpt = l.match(/<(.+)>/)[1]; s.write('250 ok\r\n'); }
      else if (/^DATA/.test(l)) { s.write('354 go\r\n'); data = true; cur = ''; if (buf.endsWith('\r\n.\r\n')) { mails.push({ rcpt, raw: buf }); buf = ''; data = false; s.write('250 ok\r\n'); } }
      else if (/^QUIT/.test(l)) s.end('221 bye\r\n');
    }
  });
});
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));

const admin = client(), agent = client(), chef = client(), dir_ = client();
let today, ids = {};

test('installation puis connexion obligatoire', async () => {
  assert.equal(ok(await admin('GET', '/api/boot')).configured, false);
  assert.equal((await admin('GET', '/api/me')).status, 401);
  ok(await admin('POST', '/api/setup', { org_name: 'Acme BTP', tz: 'UTC', name: 'Alice Admin', email: 'alice@acme.test', password: 'motdepasse1', services: ['Construction', 'Maintenance'] }));
  assert.equal(ok(await admin('GET', '/api/boot')).configured, true);
  assert.equal((await admin('POST', '/api/setup', { name: 'x', email: 'x@x.xx', password: 'motdepasse1' })).status, 403);
  const me = ok(await admin('GET', '/api/me'));
  today = me.today; assert.equal(me.role.key, 'admin'); assert.equal(me.perms.admin, true);
});

test('CSRF : une requête sans en-tête est refusée', async () => {
  const r = await fetch(base + '/api/logout', { method: 'POST' });
  assert.equal(r.status, 403);
});

test('l\'admin configure services, utilisateurs et chantiers', async () => {
  const services = ok(await admin('GET', '/api/admin/services')); assert.equal(services.length, 2);
  ids.cons = services.find((s) => s.name === 'Construction').id; ids.maint = services.find((s) => s.name === 'Maintenance').id;
  const u1 = ok(await admin('POST', '/api/admin/users', { name: 'Ali Agent', email: 'ali@acme.test', role: 'agent', service_id: ids.cons, password: 'agentpass1' }));
  const u2 = ok(await admin('POST', '/api/admin/users', { name: 'Chloé Chef', email: 'chloe@acme.test', role: 'chef_service', service_id: ids.cons, password: 'chefpass12' }));
  ok(await admin('POST', '/api/admin/users', { name: 'Denis Direction', email: 'denis@acme.test', role: 'direction', password: 'dirpass123' }));
  ok(await admin('POST', '/api/admin/users', { name: 'Doublon', email: 'ALI@acme.test', role: 'agent' }), 400);
  ids.agent = u1.id; ids.chef = u2.id;
  ids.s1 = ok(await admin('POST', '/api/manage/sites', { name: 'Pont Nord', service_id: ids.cons })).id;
  ids.s2 = ok(await admin('POST', '/api/manage/sites', { name: 'Atelier', service_id: ids.maint })).id;
  for (const [c, e, p] of [[agent, 'ali@acme.test', 'agentpass1'], [chef, 'chloe@acme.test', 'chefpass12'], [dir_, 'denis@acme.test', 'dirpass123']]) { ok(await c('POST', '/api/login', { email: e, password: p })); ok(await c('POST', '/api/me/password', { current: p, next: p + 'X1' })); }
});

test('mot de passe temporaire : changement exigé', async () => {
  const c = client();
  const u = ok(await admin('POST', '/api/admin/users', { name: 'Tmp', email: 'tmp@acme.test', role: 'agent' }));
  ok(await c('POST', '/api/login', { email: 'tmp@acme.test', password: u.password }));
  assert.equal((await c('GET', '/api/ref')).data.code, 'MUST_CHANGE');
  ok(await c('POST', '/api/me/password', { current: u.password, next: 'nouveau-mdp-1' }));
});

test('l\'agent ne voit que son périmètre et saisit un rapport', async () => {
  const ref = ok(await agent('GET', `/api/ref?date=${today}`));
  assert.deepEqual(ref.sites.map((s) => s.name), ['Pont Nord']);
  assert.equal((await agent('POST', '/api/reports', { date: today, site_id: ids.s2, effectif: 3, travaux: 'Hors périmètre' })).status, 403);
  assert.equal((await agent('POST', '/api/reports', { date: today, site_id: ids.s1, effectif: 3, travaux: '' })).status, 400);
  const r = ok(await agent('POST', '/api/reports', { date: today, site_id: ids.s1, effectif: 12, travaux: '* Coulage dalle\n* Ferraillage', lignes: [{ zone: 'Culée A', texte: 'Coulage', avancement: 40 }, { zone: 'Culée B', texte: 'Ferraillage', avancement: 60 }], difficultes: 'Pluie' }));
  ids.report = r.id;
  const again = ok(await agent('POST', '/api/reports', { date: today, site_id: ids.s1, effectif: 14, travaux: 'Mise à jour du rapport' }));
  assert.equal(again.id, r.id); assert.equal(again.created, false);
  const yesterday = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10);
  assert.equal((await agent('POST', '/api/reports', { date: yesterday, site_id: ids.s1, effectif: 1, travaux: 'Hier' })).status, 400);
  assert.equal(ok(await agent('GET', `/api/reports?from=${today}&to=${today}`)).length, 1);
});

test('médias : format vérifié, accès limité', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const m = ok(await agent('POST', `/api/reports/${ids.report}/media?name=photo.jpg`, jpeg, { raw: true, headers: { 'content-type': 'image/jpeg' } }));
  assert.equal(m.kind, 'image');
  assert.equal((await agent('POST', `/api/reports/${ids.report}/media?name=x.jpg`, Buffer.from('pas une image'), { raw: true, headers: { 'content-type': 'image/jpeg' } })).status, 400);
  const got = await agent('GET', `/api/media/${m.id}`); assert.equal(got.status, 200);
  assert.equal((await chef('GET', `/api/media/${m.id}`)).status, 200); // chef du même service
  assert.equal((await client()('GET', `/api/media/${m.id}`)).status, 401);
});

test('le chef de service vise, consolide et verrouille', async () => {
  assert.equal((await agent('GET', `/api/service-conso?date=${today}`)).status, 403);
  const sc = ok(await chef('GET', `/api/service-conso?date=${today}`));
  assert.equal(sc.reports.length, 1); assert.equal(sc.reports[0].can_visa, true);
  ok(await chef('POST', `/api/reports/${ids.report}/visa`, { note: 'OK' }));
  assert.equal((await agent('POST', `/api/reports/${ids.report}/visa`, {})).status, 403);
  ok(await chef('PUT', '/api/service-conso', { date: today, service_id: ids.cons, note: '* Journée productive', status: 'valide' }));
  // verrou : l'agent ne peut plus modifier
  assert.equal((await agent('POST', '/api/reports', { date: today, site_id: ids.s1, effectif: 15, travaux: 'Après validation' })).status, 423);
  // le chef ne peut pas toucher un autre service
  assert.equal((await chef('PUT', '/api/service-conso', { date: today, service_id: ids.maint, note: '', status: 'valide' })).status, 403);
  // réouverture
  ok(await chef('PUT', '/api/service-conso', { date: today, service_id: ids.cons, note: 'x', status: 'brouillon' }));
  ok(await agent('POST', '/api/reports', { date: today, site_id: ids.s1, effectif: 15, travaux: 'Après réouverture' }));
  ok(await chef('PUT', '/api/service-conso', { date: today, service_id: ids.cons, note: '* Journée productive', status: 'valide' }));
});

test('la direction voit la synthèse, génère le consolidé', async () => {
  const s = ok(await dir_('GET', `/api/synthese?date=${today}`));
  assert.equal(s.totals.reports, 1); assert.equal(s.totals.services_validated, 1);
  const maint = s.services.find((x) => x.name === 'Maintenance'); assert.equal(maint.reported, 0);
  assert.equal((await agent('GET', `/api/synthese?date=${today}`)).status, 403);
  assert.equal((await chef('GET', `/api/synthese?date=${today}`)).status, 403);
  const g = ok(await dir_('POST', '/api/consolides', { date: today }));
  const h = ok(await dir_('GET', `/api/consolides/${g.id}/html`)).html;
  assert.match(h, /Pont Nord/); assert.match(h, /Coulage dalle|Après réouverture/); assert.match(h, /Journée productive/);
  assert.equal(ok(await dir_('GET', `/api/consolides?date=${today}`)).length, 1);
});

test('règles d\'envoi + SMTP : consolidé complet / copie de service', async () => {
  const prev = ok(await admin('GET', `/api/send-preview?date=${today}`)).recipients;
  assert.deepEqual(prev.map((r) => [r.email, r.kind]).sort(), [['alice@acme.test', 'complet'], ['chloe@acme.test', 'service'], ['denis@acme.test', 'complet']]);
  ok(await admin('PUT', '/api/admin/settings', { smtp_host: '127.0.0.1', smtp_port: smtp.address().port, smtp_from: 'Raasd <noreply@acme.test>', smtp_user: 'u', smtp_pass: 'p', extra_addresses: 'externe@client.test' }));
  assert.equal(ok(await admin('GET', '/api/admin/settings')).smtp_pass, '********');
  assert.equal((await dir_('GET', '/api/admin/settings')).status, 403);
  const r = ok(await dir_('POST', '/api/consolides/send', { date: today }));
  assert.equal(r.sent, 4); assert.equal(r.sent === 4 && r.failed, 0);
  assert.equal(mails.length, 4);
  const body = (m) => Buffer.from(m.raw.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString();
  const chefMail = mails.find((m) => m.rcpt === 'chloe@acme.test');
  assert.match(body(chefMail), /Pont Nord/); assert.doesNotMatch(body(chefMail), /Atelier/);
  assert.ok(mails.some((m) => m.rcpt === 'externe@client.test'));
});

test('envoi automatique du soir, une seule fois par jour', async () => {
  ok(await admin('PUT', '/api/admin/settings', { auto_active: true, auto_hour: 0, extra_addresses: [] }));
  const n0 = mails.length;
  const r = await tick(db); assert.equal(r.auto.sent, 3);
  assert.equal(mails.length, n0 + 3);
  const r2 = await tick(db); assert.equal(r2.auto, undefined);
});

test('statistiques, export CSV, rôles personnalisés, sécurité admin', async () => {
  const st = ok(await chef('GET', `/api/stats?from=${today}&to=${today}`));
  assert.equal(st.totals.rapports, 1); assert.equal((await agent('GET', '/api/stats')).status, 403);
  const csv = (await chef('GET', `/api/export/reports.csv?from=${today}&to=${today}`)).data.toString();
  assert.match(csv, /Pont Nord/);
  const role = ok(await admin('POST', '/api/admin/roles', { label: 'Superviseur HSE', perms: { write: true, scope: 'all', stats: true } }));
  assert.equal(role.key, 'superviseur_hse');
  ok(await admin('PATCH', '/api/admin/roles/chef_service', { perms: { stats: false } }));
  assert.equal((await chef('GET', '/api/stats')).status, 403);
  ok(await admin('PATCH', '/api/admin/roles/admin', { perms: { admin: false } }));
  assert.equal(ok(await admin('GET', '/api/me')).perms.admin, true); // l'admin garde ses droits
  const me = ok(await admin('GET', '/api/me'));
  assert.equal((await admin('PATCH', `/api/admin/users/${me.user.id}`, { role: 'agent' })).status, 400); // dernier admin
  assert.equal((await admin('DELETE', `/api/admin/users/${ids.agent}`)).status, 400); // a des rapports
  assert.ok(ok(await admin('GET', '/api/admin/audit')).length > 5);
  assert.equal((await admin('GET', '/api/admin/backup')).data.subarray(0, 6).toString(), 'SQLite');
});

test('import CSV d\'utilisateurs', async () => {
  const r = ok(await admin('POST', '/api/admin/users/import', { csv: 'nom;email;rôle;service\nZoé Z;zoe@acme.test;agent;Maintenance\nBad;pas-un-mail;agent;\nQ;q@acme.test;inconnu;' }));
  assert.equal(r.created.length, 1); assert.equal(r.errors.length, 2);
});

test('fichiers statiques et pas de traversée de chemin', async () => {
  assert.equal((await fetch(base + '/version.json')).status, 200);
  const t = await fetch(base + '/..%2F..%2Fetc%2Fpasswd'); assert.notEqual(await t.text(), '');
  assert.ok(!(await (await fetch(base + '/..%2Fpackage.json')).text()).includes('"raasd"'));
});

test.after(() => { server.close(); smtp.close(); });

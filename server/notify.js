import { getSettings, getState, setState } from './settings.js';
import { buildSnapshot, filterService, generateConso, renderConso } from './conso.js';
import { queueMail, processOutbox } from './mailer.js';
import { normPerms } from './perms.js';
import { esc, todayIn, hourIn, isoWeekday, dateLongue } from './util.js';
import { nowIso, audit } from './db.js';

function renderOpts(db, extra = {}) {
  const S = getSettings(db);
  return { org: S.org_name, color: S.brand_color, labels: { site: S.label_site, sites: S.label_sites, service: S.label_service }, ...extra };
}
/** Qui reçoit quoi pour un jour donné, selon les règles par rôle (Administration › Règles d'envoi). */
export function recipients(db, date, snap = buildSnapshot(db, date)) {
  const S = getSettings(db), map = new Map();
  const users = db.all('SELECT u.id,u.email,u.name,u.service_id,r.perms,r.key AS rkey FROM users u JOIN roles r ON r.key=u.role WHERE u.active=1');
  for (const u of users) {
    const recoit = normPerms(JSON.parse(u.perms), u.rkey).recoit;
    const em = u.email.toLowerCase();
    if (recoit === 'complet') map.set(em, { email: u.email, name: u.name, kind: 'complet' });
    else if (recoit === 'service' && S.send_copies_service && u.service_id != null && snap.services.some((s) => s.id === u.service_id && s.sites.some((x) => x.reported))) {
      if (!map.has(em)) map.set(em, { email: u.email, name: u.name, kind: 'service', service_id: u.service_id });
    }
  }
  for (const a of S.extra_addresses) if (!map.has(a.toLowerCase())) map.set(a.toLowerCase(), { email: a, name: a, kind: 'complet' });
  return [...map.values()];
}

/** Génère le consolidé du jour puis met en file les e-mails (complet / par service). */
export async function sendDaily(db, date, user, kind = 'manuel') {
  const snap = buildSnapshot(db, date);
  if (!snap.totals.reports) return { sent: 0, reason: 'Aucun rapport ce jour-là : aucun e-mail envoyé.' };
  const gen = generateConso(db, user, date, kind, { force: true });
  const S = getSettings(db), to = recipients(db, date, snap), base = renderOpts(db, { photos: false, appUrl: S.base_url });
  const fullHtml = renderConso(snap, { ...base, title: `Rapport journalier — ${S.org_name}` });
  const subject = `Rapport journalier du ${dateLongue(date)} — ${S.org_name}`;
  for (const r of to) {
    if (r.kind === 'complet') queueMail(db, { to: r.email, subject, html: fullHtml, kind: 'consolide' });
    else {
      const f = filterService(snap, r.service_id);
      queueMail(db, { to: r.email, subject: `${subject} (${f.services[0]?.name || ''})`, html: renderConso(f, { ...base, title: `Rapport du service ${f.services[0]?.name || ''}` }), kind: 'service' });
    }
  }
  db.run('UPDATE consolides SET sent_at=? WHERE id=?', nowIso(), gen.id);
  audit(db, user, 'consolide.envoye', `${date} · ${to.length} destinataire(s)`);
  const res = await processOutbox(db);
  return { sent: to.length, consolide: gen, ...res };
}

/** Rappel : un e-mail aux chefs des services qui n'ont encore aucun rapport aujourd'hui. */
export async function sendReminders(db, date) {
  const S = getSettings(db), snap = buildSnapshot(db, date);
  const chefs = db.all('SELECT u.*, r.perms, r.key AS rkey FROM users u JOIN roles r ON r.key=u.role WHERE u.active=1 AND u.service_id IS NOT NULL');
  let n = 0;
  for (const g of snap.services.filter((x) => x.id != null && x.expected && x.reported < x.expected)) {
    const manquants = g.sites.filter((s) => !s.reported).map((s) => s.name);
    for (const c of chefs.filter((u) => u.service_id === g.id && normPerms(JSON.parse(u.perms), u.rkey).consolide_service)) {
      const html = `<p>Bonjour ${esc(c.name)},</p><p>Il manque des rapports pour <b>${esc(g.name)}</b> aujourd'hui (${esc(dateLongue(date))}) :</p><ul>${manquants.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>${S.base_url ? `<p><a href="${esc(S.base_url)}">Ouvrir ${esc(S.org_name)}</a></p>` : ''}`;
      queueMail(db, { to: c.email, subject: `Rappel : rapports manquants — ${g.name}`, html, kind: 'rappel' }); n += 1;
    }
  }
  await processOutbox(db);
  return { reminders: n };
}

/** Tâche de fond (chaque minute) : envoi automatique du soir, rappel, relance des e-mails en échec. */
export async function tick(db, now = new Date()) {
  const S = getSettings(db), today = todayIn(S.tz, now), hour = hourIn(S.tz, now);
  const out = {};
  if (S.reminder_active && hour >= S.reminder_hour && getState(db, 'last_reminder') !== today && S.work_days.includes(isoWeekday(today))) {
    setState(db, 'last_reminder', today);
    out.reminder = await sendReminders(db, today);
  }
  if (S.auto_active && hour >= S.auto_hour && getState(db, 'last_auto') !== today) {
    setState(db, 'last_auto', today);
    out.auto = await sendDaily(db, today, null, 'auto');
  }
  out.outbox = await processOutbox(db);
  return out;
}
export function startScheduler(db) {
  const t = setInterval(() => { tick(db).catch((e) => console.error('[raasd] tâche planifiée :', e.message)); }, 60000);
  t.unref();
  return t;
}

import { esc, dateLongue, fmtNum, bad, clean, notFound } from './util.js';
import { nowIso, audit } from './db.js';
import { getSettings } from './settings.js';
import { siteOpen } from './perms.js';

const avg = (a) => { const v = a.filter((x) => x != null && x !== ''); return v.length ? Math.round(v.reduce((t, x) => t + Number(x), 0) / v.length * 10) / 10 : null; };

/** Instantané du jour : par service → par chantier → rapports. Sert à la synthèse, aux consolidés, aux e-mails. */
export function buildSnapshot(db, date) {
  const S = getSettings(db);
  const services = db.all('SELECT * FROM services ORDER BY position, name COLLATE NOCASE');
  const sites = db.all('SELECT * FROM sites ORDER BY name COLLATE NOCASE');
  const rows = db.all(`SELECT r.*, u.name AS user_name, u.title AS user_title, v.name AS visa_name FROM reports r JOIN users u ON u.id=r.user_id LEFT JOIN users v ON v.id=r.visa_by WHERE r.date=? ORDER BY u.name COLLATE NOCASE`, date);
  const media = rows.length ? db.all(`SELECT id,report_id,kind,name FROM media WHERE report_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`, ...rows.map((r) => r.id)) : [];
  const conso = Object.fromEntries(db.all('SELECT c.*, u.name AS validated_name FROM service_conso c LEFT JOIN users u ON u.id=c.validated_by WHERE c.date=?', date).map((c) => [c.service_id, c]));
  const repBySite = {};
  for (const r of rows) {
    let lignes = []; try { lignes = JSON.parse(r.lignes); } catch { /* ignoré */ }
    (repBySite[r.site_id] = repBySite[r.site_id] || []).push({
      id: r.id, agent: r.user_name, titre: r.user_title, effectif: r.effectif, avancement: r.avancement, travaux: r.travaux, lignes,
      difficultes: r.difficultes, commentaire: r.commentaire, visa: r.visa_at ? { par: r.visa_name, le: r.visa_at, note: r.visa_note } : null,
      media: media.filter((m) => m.report_id === r.id).map((m) => ({ id: m.id, kind: m.kind, name: m.name })),
    });
  }
  const groups = services.map((s) => ({ id: s.id, name: s.name, color: s.color, active: !!s.active }));
  groups.push({ id: null, name: `Sans ${S.label_service.toLowerCase()}`, color: '#6B7280', active: true });
  const out = groups.map((g) => {
    const list = sites.filter((s) => (s.service_id ?? null) === g.id && (siteOpen(s, date) || repBySite[s.id]));
    const c = g.id != null ? conso[g.id] : null;
    const sitesOut = list.map((s) => {
      const reports = repBySite[s.id] || [];
      return { id: s.id, name: s.name, ref: s.ref, reported: reports.length > 0, effectif: reports.reduce((t, r) => t + (r.effectif || 0), 0), avancement: avg(reports.map((r) => r.avancement)), reports };
    });
    return {
      id: g.id, name: g.name, color: g.color, sites: sitesOut,
      reported: sitesOut.filter((s) => s.reported).length, expected: sitesOut.length,
      effectif: sitesOut.reduce((t, s) => t + s.effectif, 0), avancement: avg(sitesOut.map((s) => s.avancement)),
      status: c ? c.status : (sitesOut.some((s) => s.reported) ? 'brouillon' : 'vide'), note: c ? c.note : '',
      validated_by: c?.validated_name || null, validated_at: c?.validated_at || null,
    };
  }).filter((g) => g.sites.length && (g.id != null || g.sites.some((s) => s.reported) || g.expected));
  const reportsN = rows.length, sitesAll = out.flatMap((g) => g.sites);
  return {
    date, generated_at: nowIso(),
    totals: { reports: reportsN, effectif: sitesAll.reduce((t, s) => t + s.effectif, 0), sites_expected: sitesAll.length, sites_reported: sitesAll.filter((s) => s.reported).length, avancement: avg(sitesAll.map((s) => s.avancement)), services_validated: out.filter((g) => g.status === 'valide').length, services: out.length },
    services: out,
  };
}
export const filterService = (snap, serviceId) => {
  const services = snap.services.filter((s) => s.id === serviceId);
  const sites = services.flatMap((s) => s.sites);
  return { ...snap, services, totals: { ...snap.totals, reports: sites.reduce((t, s) => t + s.reports.length, 0), effectif: sites.reduce((t, s) => t + s.effectif, 0), sites_expected: sites.length, sites_reported: sites.filter((s) => s.reported).length, avancement: avg(sites.map((s) => s.avancement)), services_validated: services.filter((s) => s.status === 'valide').length, services: services.length } };
};

// ---------- Consolidation par service (chef de service) ----------
export function getServiceConso(db, date, serviceId) {
  const snap = filterService(buildSnapshot(db, date), serviceId);
  const row = db.get('SELECT c.*, u.name AS validated_name FROM service_conso c LEFT JOIN users u ON u.id=c.validated_by WHERE c.date=? AND c.service_id=?', date, serviceId);
  return { snapshot: snap, conso: row || { date, service_id: serviceId, note: '', status: 'brouillon' } };
}
export function saveServiceConso(db, user, date, serviceId, { note, status }) {
  const sv = db.get('SELECT * FROM services WHERE id=?', serviceId);
  if (!sv) throw notFound('Service inconnu');
  if (!['brouillon', 'valide'].includes(status)) throw bad('Statut invalide');
  const t = nowIso(), cur = db.get('SELECT * FROM service_conso WHERE date=? AND service_id=?', date, serviceId);
  if (status === 'valide' && !db.get('SELECT 1 FROM reports r JOIN sites s ON s.id=r.site_id WHERE r.date=? AND s.service_id=?', date, serviceId)) throw bad('Aucun rapport à consolider pour ce service ce jour-là');
  const vb = status === 'valide' ? user.id : null, va = status === 'valide' ? t : null;
  if (cur) db.run('UPDATE service_conso SET note=?,status=?,validated_by=?,validated_at=?,updated_at=? WHERE id=?', clean(note, 3000), status, vb, va, t, cur.id);
  else db.run('INSERT INTO service_conso(date,service_id,note,status,validated_by,validated_at,updated_at) VALUES(?,?,?,?,?,?,?)', date, serviceId, clean(note, 3000), status, vb, va, t);
  audit(db, user, status === 'valide' ? 'service.valide' : 'service.brouillon', `${date} · ${sv.name}`);
}

// ---------- Consolidé général (direction) ----------
export function generateConso(db, user, date, kind = 'manuel', { force = false } = {}) {
  const S = getSettings(db), snap = buildSnapshot(db, date);
  if (!snap.totals.reports) throw bad('Aucun rapport enregistré pour ce jour');
  const pending = snap.services.filter((s) => s.status !== 'valide' && s.sites.some((x) => x.reported));
  if (S.conso_validation === 'bloquer' && pending.length && !force && kind === 'manuel') throw bad(`Services non validés : ${pending.map((s) => s.name).join(', ')}. Les chefs de service doivent valider leur consolidé.`);
  const version = (db.get('SELECT MAX(version) AS v FROM consolides WHERE date=?', date).v || 0) + 1;
  const name = user?.name || 'Envoi automatique';
  const id = db.run('INSERT INTO consolides(date,version,kind,data,generated_by,generated_at) VALUES(?,?,?,?,?,?)', date, version, kind, JSON.stringify(snap), name, nowIso()).id;
  audit(db, user, 'consolide.genere', `${date} · v${version}`);
  return { id, version, pending: pending.map((s) => s.name) };
}

// ---------- Rendu HTML (écran, impression, e-mail) ----------
const texteLibre = (t) => {
  const lines = String(t || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let h = '', ul = false;
  for (const l of lines) {
    const m = l.match(/^[*•\-]\s*(.*)$/);
    if (m) { if (!ul) { h += '<ul>'; ul = true; } h += `<li>${esc(m[1])}</li>`; }
    else { if (ul) { h += '</ul>'; ul = false; } h += `<p>${esc(l)}</p>`; }
  }
  return h + (ul ? '</ul>' : '');
};
const STATUT = { valide: ['Validé par le chef de service', '#166534', '#DCFCE7'], brouillon: ['En attente de validation', '#92400E', '#FEF3C7'], vide: ['Aucun rapport', '#6B7280', '#F3F4F6'] };

export function renderConso(snap, { org = '', color = '#E85D04', photos = true, title = '', labels = {}, appUrl = '' } = {}) {
  const lsite = labels.site || 'Chantier', lsites = labels.sites || 'Chantiers', lserv = labels.service || 'Service';
  const t = snap.totals;
  const css = `*{box-sizing:border-box}body{font:13px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;margin:0;padding:18px;background:#fff}
.tete{display:flex;justify-content:space-between;gap:12px;border-bottom:3px solid ${esc(color)};padding-bottom:8px;margin-bottom:10px}.tete h1{font-size:18px;margin:0 0 2px}.tete .d{text-transform:capitalize;font-weight:700}
.res{background:#f3f4f6;border-radius:8px;padding:8px 12px;margin:0 0 12px;display:flex;gap:18px;flex-wrap:wrap}.res b{font-size:16px}
h2{font-size:14px;margin:16px 0 6px;padding:5px 9px;border-left:5px solid #999;background:#f9fafb;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.pastille{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px}.note{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:6px 10px;margin:6px 0}
.chan{border:1px solid #d1d5db;border-radius:8px;margin:0 0 9px;break-inside:avoid}.chan-t{display:flex;justify-content:space-between;gap:8px;background:#f3f4f6;padding:5px 9px;border-bottom:1px solid #d1d5db;border-radius:8px 8px 0 0}
.rap{padding:6px 10px;border-top:1px dashed #cbd5e1}.rap:first-of-type{border-top:0}.par{font-size:11.5px;color:#4b5563;margin-bottom:2px}p{margin:2px 0}ul{margin:2px 0 2px 18px;padding:0}
.diff{color:#991b1b}.visa{font-style:italic;font-size:11.5px;color:#166534}.sans{color:#991b1b;padding:6px 10px}.med img{width:170px;max-height:170px;object-fit:cover;margin:4px 6px 0 0;border:1px solid #cbd5e1;border-radius:6px}.med{font-size:11.5px;color:#4b5563}
.l td,.l th{border-bottom:1px solid #e5e7eb;padding:2px 6px;text-align:left;font-size:12px}.l{border-collapse:collapse;margin:3px 0}.pied{margin-top:18px;font-size:11px;color:#6b7280}
@media print{body{padding:0}@page{size:A4;margin:12mm}.med img{width:55mm}}`;
  const body = snap.services.map((g) => {
    const st = STATUT[g.status] || STATUT.vide;
    const sites = g.sites.map((s) => {
      const reps = s.reports.map((r) => {
        const lg = r.lignes.length ? `<table class="l">${r.lignes.map((l) => `<tr><td>${l.routine ? '↻ ' : ''}${esc(l.zone)}</td><td>${esc(l.texte)}</td><td>${l.avancement !== '' && l.avancement != null ? esc(fmtNum(l.avancement)) + ' %' : ''}</td></tr>`).join('')}</table>` : '';
        const med = r.media.length ? (photos ? `<div class="med">${r.media.filter((m) => m.kind === 'image').map((m) => `<img src="${esc(appUrl)}/api/media/${m.id}" alt="${esc(m.name)}" loading="lazy">`).join('')}${r.media.filter((m) => m.kind === 'video').map((m) => `<div>🎞 <a href="${esc(appUrl)}/api/media/${m.id}">${esc(m.name || 'Vidéo')}</a></div>`).join('')}</div>` : `<div class="med">📎 ${r.media.length} photo(s)/vidéo(s) à voir dans l'application</div>`) : '';
        return `<div class="rap"><div class="par"><b>${esc(r.agent)}</b>${r.titre ? ' · ' + esc(r.titre) : ''} — effectif : <b>${r.effectif ?? '—'}</b>${r.avancement != null ? ' — avancement : <b>' + esc(fmtNum(r.avancement)) + ' %</b>' : ''}</div>
          ${lg}${texteLibre(r.travaux)}${r.difficultes ? `<p class="diff"><b>Difficultés :</b> ${esc(r.difficultes)}</p>` : ''}${r.commentaire ? `<p><b>Commentaire :</b> ${esc(r.commentaire)}</p>` : ''}${med}${r.visa ? `<div class="visa">✔ Visé par ${esc(r.visa.par || '')}${r.visa.note ? ' — ' + esc(r.visa.note) : ''}</div>` : ''}</div>`;
      }).join('');
      return `<div class="chan"><div class="chan-t"><b>${esc(s.name)}${s.ref ? ' <span style="font-weight:400;color:#6b7280">· ' + esc(s.ref) + '</span>' : ''}</b><span>${s.reported ? `effectif ${s.effectif}${s.avancement != null ? ' · ' + esc(fmtNum(s.avancement)) + ' %' : ''}` : ''}</span></div>${s.reported ? reps : `<div class="sans">Aucun rapport reçu ce jour.</div>`}</div>`;
    }).join('');
    return `<h2 style="border-left-color:${esc(g.color)}"><span>${esc(g.name)}</span><span class="pastille" style="color:${st[1]};background:${st[2]}">${st[0]}</span></h2>
      ${g.note ? `<div class="note"><b>Synthèse du chef de service${g.validated_by ? ' (' + esc(g.validated_by) + ')' : ''} :</b>${texteLibre(g.note)}</div>` : ''}${sites}`;
  }).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title || 'Rapport journalier')}</title><style>${css}</style></head><body>
<div class="tete"><div><div style="font-weight:700">${esc(org)}</div><div style="color:#6b7280">Rapport journalier consolidé</div></div><div style="text-align:right"><h1>${esc(title || 'Rapport journalier')}</h1><div class="d">${esc(dateLongue(snap.date))}</div></div></div>
<div class="res"><div><b>${t.reports}</b><br>rapport(s)</div><div><b>${t.sites_reported}/${t.sites_expected}</b><br>${esc(lsites.toLowerCase())} renseigné(s)</div><div><b>${t.effectif}</b><br>effectif cumulé</div><div><b>${t.avancement != null ? esc(fmtNum(t.avancement)) + ' %' : '—'}</b><br>avancement moyen</div><div><b>${t.services_validated}/${t.services}</b><br>${esc(lserv.toLowerCase())}(s) validé(s)</div></div>
${body}<div class="pied">Généré le ${esc(new Date(snap.generated_at).toLocaleString('fr-FR'))} — Raasd</div></body></html>`;
}

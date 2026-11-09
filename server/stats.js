import { addDays, isDate, isoWeekday, bad } from './util.js';
import { getSettings } from './settings.js';

const round1 = (n) => Math.round(n * 10) / 10;
export function computeStats(db, user, p, q) {
  const S = getSettings(db);
  const to = isDate(q.to) ? q.to : new Date().toISOString().slice(0, 10);
  const from = isDate(q.from) ? q.from : addDays(to, -29);
  if (from > to) throw bad('Période invalide');
  if ((new Date(to) - new Date(from)) / 864e5 > 366) throw bad('Période limitée à 366 jours');
  const w = ['r.date>=?', 'r.date<=?'], a = [from, to];
  if (p.scope === 'own') { w.push('r.user_id=?'); a.push(user.id); }
  else if (p.scope === 'service') { w.push('(r.user_id=? OR s.service_id=?)'); a.push(user.id, user.service_id ?? -1); }
  const rows = db.all(`SELECT r.date,r.effectif,r.avancement,r.site_id,r.user_id,s.name AS site,s.service_id,sv.name AS service,u.name AS agent
    FROM reports r JOIN sites s ON s.id=r.site_id JOIN users u ON u.id=r.user_id LEFT JOIN services sv ON sv.id=s.service_id WHERE ${w.join(' AND ')} ORDER BY r.date`, ...a);
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, ouvre: S.work_days.includes(isoWeekday(d)), rapports: 0, effectif: 0, chantiers: new Set() });
  const byDay = Object.fromEntries(days.map((d) => [d.date, d]));
  const ouvres = days.filter((d) => d.ouvre).length;
  const svc = {}, site = {}, agent = {};
  for (const r of rows) {
    const d = byDay[r.date]; d.rapports += 1; d.effectif += r.effectif || 0; d.chantiers.add(r.site_id);
    const sk = r.service_id ?? 0;
    const sv = (svc[sk] = svc[sk] || { id: r.service_id, name: r.service || 'Sans service', rapports: 0, jours: new Set(), eff: {}, av: [] });
    sv.rapports += 1; sv.jours.add(r.date); sv.eff[r.date] = (sv.eff[r.date] || 0) + (r.effectif || 0); if (r.avancement != null) sv.av.push(r.avancement);
    const st = (site[r.site_id] = site[r.site_id] || { id: r.site_id, name: r.site, service: r.service || '', rapports: 0, jours: new Set(), last: null });
    st.rapports += 1; st.jours.add(r.date); if (!st.last || r.date >= st.last.date) st.last = { date: r.date, avancement: r.avancement };
    const ag = (agent[r.user_id] = agent[r.user_id] || { id: r.user_id, name: r.agent, rapports: 0, jours: new Set() });
    ag.rapports += 1; ag.jours.add(r.date);
  }
  const taux = (n) => (ouvres ? Math.min(100, round1((n / ouvres) * 100)) : 0);
  return {
    from, to, jours_ouvres: ouvres,
    totals: { rapports: rows.length, effectif_moy: days.filter((d) => d.rapports).length ? round1(days.reduce((t, d) => t + d.effectif, 0) / days.filter((d) => d.rapports).length) : 0, jours_avec_rapport: days.filter((d) => d.rapports).length, taux: taux(days.filter((d) => d.rapports && d.ouvre).length) },
    days: days.map((d) => ({ date: d.date, ouvre: d.ouvre, rapports: d.rapports, effectif: d.effectif, chantiers: d.chantiers.size })),
    services: Object.values(svc).map((s) => ({ id: s.id, name: s.name, rapports: s.rapports, jours: s.jours.size, taux: taux(s.jours.size), effectif_moy: s.jours.size ? round1(Object.values(s.eff).reduce((t, x) => t + x, 0) / s.jours.size) : 0, avancement_moy: s.av.length ? round1(s.av.reduce((t, x) => t + x, 0) / s.av.length) : null })).sort((x, y) => y.rapports - x.rapports),
    sites: Object.values(site).map((s) => ({ id: s.id, name: s.name, service: s.service, rapports: s.rapports, jours: s.jours.size, taux: taux(s.jours.size), dernier: s.last })).sort((x, y) => y.rapports - x.rapports),
    agents: Object.values(agent).map((s) => ({ id: s.id, name: s.name, rapports: s.rapports, jours: s.jours.size, taux: taux(s.jours.size) })).sort((x, y) => y.rapports - x.rapports),
  };
}

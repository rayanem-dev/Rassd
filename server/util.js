// Utilitaires communs : erreurs HTTP, dates (fuseau configurable), échappement HTML.
export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const bad = (m) => new HttpError(400, m);
export const forbidden = (m = 'Droits insuffisants') => new HttpError(403, m);
export const notFound = (m = 'Introuvable') => new HttpError(404, m);

export const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const norm = (s) => String(s ?? '').trim().toLowerCase();
export const clean = (s, max = 1000) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !isNaN(new Date(s + 'T00:00:00Z'));
export function todayIn(tz, now = new Date()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}
export function hourIn(tz, now = new Date()) {
  try { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(now)) % 24; }
  catch { return now.getUTCHours(); }
}
export function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** 1 = lundi … 7 = dimanche */
export function isoWeekday(iso) { const d = new Date(iso + 'T00:00:00Z').getUTCDay(); return d === 0 ? 7 : d; }
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export function dateLongue(iso) { const d = new Date(iso + 'T00:00:00Z'); const p = iso.split('-'); return `${JOURS[d.getUTCDay()]} ${p[2]}/${p[1]}/${p[0]}`; }
export const fmtNum = (n) => (n == null || n === '' ? '—' : String(Math.round(Number(n) * 10) / 10).replace('.', ','));

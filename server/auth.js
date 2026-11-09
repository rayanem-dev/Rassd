import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { nowIso } from './db.js';
import { getSettings } from './settings.js';
import { HttpError } from './util.js';

export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 32).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const a = scryptSync(String(pw), salt, 32), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
export const genPassword = () => randomBytes(9).toString('base64url');
const sha = (t) => createHash('sha256').update(t).digest('hex');

export function createSession(db, userId, ua = '') {
  const token = randomBytes(32).toString('base64url');
  const hours = getSettings(db).session_hours;
  db.run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at,ua) VALUES(?,?,?,?,?)', sha(token), userId, nowIso(), new Date(Date.now() + hours * 3600e3).toISOString(), String(ua).slice(0, 200));
  return { token, maxAge: hours * 3600 };
}
export function userFromToken(db, token) {
  if (!token) return null;
  const s = db.get('SELECT * FROM sessions WHERE token_hash=?', sha(token));
  if (!s) return null;
  if (s.expires_at < nowIso()) { db.run('DELETE FROM sessions WHERE token_hash=?', s.token_hash); return null; }
  return db.get('SELECT * FROM users WHERE id=? AND active=1', s.user_id) || null;
}
export const destroySession = (db, token) => db.run('DELETE FROM sessions WHERE token_hash=?', sha(token));
export const destroyUserSessions = (db, userId) => db.run('DELETE FROM sessions WHERE user_id=?', userId);
export const destroyOtherSessions = (db, userId, token) => db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', userId, sha(token || ''));
export function parseCookies(h) {
  const o = {};
  String(h || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}

// Anti force-brute : 6 échecs par (IP + e-mail) → blocage 5 minutes.
const fails = new Map();
export function checkLock(key) {
  const f = fails.get(key);
  if (f && f.n >= 6 && Date.now() < f.until) throw new HttpError(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
}
export function noteFail(key) { const f = fails.get(key) || { n: 0, until: 0 }; f.n += 1; if (f.n >= 6) f.until = Date.now() + 5 * 60e3; fails.set(key, f); }
export const clearFails = (key) => fails.delete(key);

export function checkPasswordPolicy(db, pw) {
  const min = getSettings(db).pw_min;
  if (String(pw || '').length < min) throw new HttpError(400, `Le mot de passe doit contenir au moins ${min} caractères.`);
}

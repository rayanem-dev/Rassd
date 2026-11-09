import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, color TEXT NOT NULL DEFAULT '#E85D04',
  active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS roles (key TEXT PRIMARY KEY, label TEXT NOT NULL, perms TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
  pass_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  extra_sites TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, last_login TEXT);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ua TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1, open_until TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, effectif INTEGER, avancement REAL, travaux TEXT NOT NULL DEFAULT '',
  lignes TEXT NOT NULL DEFAULT '[]', difficultes TEXT NOT NULL DEFAULT '', commentaire TEXT NOT NULL DEFAULT '',
  visa_by INTEGER REFERENCES users(id) ON DELETE SET NULL, visa_at TEXT, visa_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(date, site_id, user_id));
CREATE INDEX IF NOT EXISTS ix_reports_date ON reports(date);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', path TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS service_conso (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'brouillon', validated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  validated_at TEXT, updated_at TEXT NOT NULL, UNIQUE(date, service_id));
CREATE TABLE IF NOT EXISTS consolides (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'manuel',
  data TEXT NOT NULL, generated_by TEXT NOT NULL DEFAULT '', generated_at TEXT NOT NULL, sent_at TEXT);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body_html TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'en_attente', error TEXT NOT NULL DEFAULT '', attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, sent_at TEXT);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id INTEGER, user_name TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
`;

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const cache = new Map();
  const stmt = (sql) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const nn = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  db.all = (sql, ...p) => stmt(sql).all(...nn(p));
  db.get = (sql, ...p) => stmt(sql).get(...nn(p));
  db.run = (sql, ...p) => { const r = stmt(sql).run(...nn(p)); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };
  db.tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  return db;
}
export const nowIso = () => new Date().toISOString();
export function audit(db, user, action, detail = '') {
  db.run('INSERT INTO audit(at,user_id,user_name,action,detail) VALUES(?,?,?,?,?)', nowIso(), user?.id ?? null, user?.name ?? 'système', action, String(detail).slice(0, 500));
}

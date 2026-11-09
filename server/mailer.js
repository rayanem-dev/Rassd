import net from 'node:net';
import tls from 'node:tls';
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';
import { nowIso } from './db.js';
import { getSettings } from './settings.js';

/** Client SMTP minimal (SSL direct ou STARTTLS, AUTH PLAIN/LOGIN). Sans dépendance. */
function reader(sock) {
  let buf = '', waiting = null, error = null;
  const lines = [];
  const pump = () => {
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 2); }
    if (waiting) {
      const last = lines[lines.length - 1];
      if (error) { const w = waiting; waiting = null; w.reject(error); }
      else if (last && /^\d{3} /.test(last)) { const w = waiting; waiting = null; const all = lines.splice(0); w.resolve({ code: Number(last.slice(0, 3)), text: all.join('\n') }); }
    }
  };
  sock.on('data', (d) => { buf += d.toString('utf8'); pump(); });
  sock.on('error', (e) => { error = e; pump(); });
  sock.on('close', () => { if (!error) error = new Error('Connexion SMTP fermée'); pump(); });
  return () => new Promise((resolve, reject) => { waiting = { resolve, reject }; pump(); });
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const addrOf = (s) => (String(s).match(/<([^>]+)>/)?.[1] || String(s)).trim();
const wrap = (s) => s.replace(/(.{76})/g, '$1\r\n');

export function buildMessage({ from, to, subject, html }) {
  return [
    `From: ${from}`, `To: ${to}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${hostname()}>`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    wrap(b64(html)),
  ].join('\r\n');
}

export async function smtpSend(cfg, { to, subject, html }) {
  if (!cfg.smtp_host) throw new Error('SMTP non configuré');
  const from = cfg.smtp_from || cfg.smtp_user;
  if (!from) throw new Error('Adresse expéditrice manquante');
  let sock = await new Promise((resolve, reject) => {
    const opts = { host: cfg.smtp_host, port: cfg.smtp_port, servername: cfg.smtp_host };
    const s = cfg.smtp_secure ? tls.connect(opts, () => resolve(s)) : net.connect(opts, () => resolve(s));
    s.setTimeout(25000, () => { s.destroy(new Error('Délai SMTP dépassé')); });
    s.once('error', reject);
  });
  let read = reader(sock);
  const send = async (line, ok) => { sock.write(line + '\r\n'); const r = await read(); if (!ok.includes(r.code)) throw new Error(`SMTP : ${r.text.split('\n').pop()}`); return r; };
  try {
    let r = await read();
    if (r.code !== 220) throw new Error(`SMTP : ${r.text}`);
    const me = hostname() || 'localhost';
    r = await send(`EHLO ${me}`, [250]);
    if (!cfg.smtp_secure && /STARTTLS/i.test(r.text)) {
      await send('STARTTLS', [220]);
      sock.removeAllListeners('data'); sock.removeAllListeners('error'); sock.removeAllListeners('close');
      sock = await new Promise((resolve, reject) => { const t = tls.connect({ socket: sock, servername: cfg.smtp_host }, () => resolve(t)); t.once('error', reject); });
      read = reader(sock);
      r = await send(`EHLO ${me}`, [250]);
    }
    if (cfg.smtp_user) {
      if (/AUTH[^\n]*PLAIN/i.test(r.text) || !/AUTH/i.test(r.text)) await send(`AUTH PLAIN ${b64(`\0${cfg.smtp_user}\0${cfg.smtp_pass}`)}`, [235]);
      else { await send('AUTH LOGIN', [334]); await send(b64(cfg.smtp_user), [334]); await send(b64(cfg.smtp_pass), [235]); }
    }
    await send(`MAIL FROM:<${addrOf(from)}>`, [250]);
    await send(`RCPT TO:<${addrOf(to)}>`, [250, 251]);
    await send('DATA', [354]);
    sock.write(buildMessage({ from, to, subject, html }) + '\r\n.\r\n');
    const fin = await read();
    if (fin.code !== 250) throw new Error(`SMTP : ${fin.text}`);
    try { sock.write('QUIT\r\n'); } catch { /* ignoré */ }
  } finally { sock.destroy(); }
}

export function queueMail(db, { to, subject, html, kind = '' }) {
  return db.run('INSERT INTO outbox(to_addr,subject,body_html,kind,created_at) VALUES(?,?,?,?,?)', to, subject, html, kind, nowIso()).id;
}
let busy = false;
/** Envoie les messages en attente (3 essais au plus). Sans SMTP configuré, ils restent en attente et consultables. */
export async function processOutbox(db, limit = 30) {
  const S = getSettings(db);
  if (busy || !S.smtp_host) return { sent: 0, failed: 0 };
  busy = true;
  let sent = 0, failed = 0;
  try {
    const rows = db.all("SELECT * FROM outbox WHERE status IN ('en_attente','echec') AND attempts<3 ORDER BY id LIMIT ?", limit);
    for (const m of rows) {
      try {
        await smtpSend(S, { to: m.to_addr, subject: m.subject, html: m.body_html });
        db.run("UPDATE outbox SET status='envoye',sent_at=?,error='',attempts=attempts+1 WHERE id=?", nowIso(), m.id); sent += 1;
      } catch (e) {
        db.run("UPDATE outbox SET status='echec',error=?,attempts=attempts+1 WHERE id=?", String(e.message).slice(0, 300), m.id); failed += 1;
      }
    }
  } finally { busy = false; }
  return { sent, failed };
}

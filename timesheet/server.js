/**
 * Timesheet: tablet time clock for employees and visitors + admin panel.
 * Zero dependencies: Node's built-in http server and node:sqlite (Node 22.5+).
 *   npm start   ->  http://localhost:3000        (kiosk)
 *                   http://localhost:3000/admin  (admin panel)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.PORT) || 3000;
const ROOT = import.meta.dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });

/* ---------- database ---------- */

const db = new DatabaseSync(path.join(DATA, 'timesheet.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('employee','visitor')),
    employee_id INTEGER REFERENCES employees(id),
    name TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    host TEXT NOT NULL DEFAULT '',
    check_in INTEGER NOT NULL,
    check_out INTEGER,
    missed INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS entries_in ON entries(check_in);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const getSetting = (k, d = '') => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? d;
const setSetting = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

const hashPin = (pin) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pin, salt, 32).toString('hex')}`;
};
const checkPin = (pin, stored) => {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pin, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
if (!getSetting('pin') && process.env.ADMIN_PIN) setSetting('pin', hashPin(process.env.ADMIN_PIN));

/* ---------- helpers ---------- */

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const clean = (v, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const need = (v, msg) => { if (!v) throw new HttpError(400, msg); return v; };
const int = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : NaN; };
const maxOpenMs = () => (Number(getSetting('max_open_hours', '16')) || 16) * 3600_000;

/** A check-in that was never closed after N hours is closed at zero length and flagged for the admin to fix. */
function sweep() {
  db.prepare('UPDATE entries SET check_out = check_in, missed = 1 WHERE check_out IS NULL AND check_in < ?').run(Date.now() - maxOpenMs());
}

const onSite = () => db.prepare('SELECT * FROM entries WHERE check_out IS NULL ORDER BY check_in').all();

/* ---------- kiosk API (open on the local network) ---------- */

const kiosk = {
  'GET /state'() {
    sweep();
    const open = onSite();
    const inIds = new Map(open.filter((e) => e.kind === 'employee').map((e) => [e.employee_id, e.check_in]));
    return {
      company: getSetting('company', 'Timesheet'),
      employees: db.prepare('SELECT id, name FROM employees WHERE active=1 ORDER BY name').all()
        .map((e) => ({ ...e, since: inIds.get(e.id) ?? null })),
      visitors: open.filter((e) => e.kind === 'visitor').map((e) => ({ id: e.id, name: e.name, company: e.company, host: e.host, since: e.check_in })),
      now: Date.now(),
    };
  },
  'POST /employee'(b) {
    sweep();
    const emp = db.prepare('SELECT * FROM employees WHERE id=? AND active=1').get(int(b.id));
    if (!emp) throw new HttpError(404, 'Unknown employee');
    const now = Date.now();
    const open = db.prepare("SELECT * FROM entries WHERE kind='employee' AND employee_id=? AND check_out IS NULL").get(emp.id);
    if (open) {
      db.prepare('UPDATE entries SET check_out=? WHERE id=?').run(now, open.id);
      return { action: 'out', id: open.id, name: emp.name, at: now, since: open.check_in };
    }
    const r = db.prepare("INSERT INTO entries(kind, employee_id, name, check_in) VALUES('employee', ?, ?, ?)").run(emp.id, emp.name, now);
    return { action: 'in', id: Number(r.lastInsertRowid), name: emp.name, at: now };
  },
  'POST /visitor/in'(b) {
    const name = need(clean(b.name), 'Please enter your name');
    const host = need(clean(b.host), 'Please enter who you are visiting');
    const company = need(clean(b.company), 'Please enter your company');
    const now = Date.now();
    const r = db.prepare("INSERT INTO entries(kind, name, company, host, check_in) VALUES('visitor', ?, ?, ?, ?)").run(name, company, host, now);
    return { action: 'in', id: Number(r.lastInsertRowid), name, at: now };
  },
  'POST /visitor/out'(b) {
    const open = db.prepare("SELECT * FROM entries WHERE id=? AND kind='visitor' AND check_out IS NULL").get(int(b.id));
    if (!open) throw new HttpError(404, 'Already checked out');
    const now = Date.now();
    db.prepare('UPDATE entries SET check_out=? WHERE id=?').run(now, open.id);
    return { action: 'out', id: open.id, name: open.name, at: now, since: open.check_in };
  },
  /** "Oops": reverse the last action, only within one minute. */
  'POST /undo'(b) {
    const e = db.prepare('SELECT * FROM entries WHERE id=?').get(int(b.id));
    if (!e) throw new HttpError(404, 'Not found');
    if (b.action === 'in' && e.check_in > Date.now() - 60_000) db.prepare('DELETE FROM entries WHERE id=?').run(e.id);
    else if (b.action === 'out' && e.check_out && e.check_out > Date.now() - 60_000) db.prepare('UPDATE entries SET check_out=NULL WHERE id=?').run(e.id);
    else throw new HttpError(400, 'Too late to undo');
    return { ok: true };
  },
};

/* ---------- admin API (PIN protected) ---------- */

const sessions = new Map(); // token -> expiry
const fails = { count: 0, until: 0 };
const SESSION_MS = 12 * 3600_000;

const entryFields = (b) => {
  const kind = b.kind === 'visitor' ? 'visitor' : 'employee';
  const check_in = int(b.check_in);
  const check_out = b.check_out == null || b.check_out === '' ? null : int(b.check_out);
  if (!Number.isFinite(check_in)) throw new HttpError(400, 'Check-in time is required');
  if (check_out !== null && (!Number.isFinite(check_out) || check_out < check_in)) throw new HttpError(400, 'Check-out must be after check-in');
  let employee_id = null;
  let name = clean(b.name);
  if (kind === 'employee') {
    const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(int(b.employee_id));
    if (!emp) throw new HttpError(400, 'Choose an employee');
    employee_id = emp.id; name = emp.name;
  } else need(name, 'Visitor name is required');
  return { kind, employee_id, name, company: kind === 'visitor' ? clean(b.company) : '', host: kind === 'visitor' ? clean(b.host) : '', check_in, check_out, missed: 0, note: clean(b.note, 200) };
};

const admin = {
  'GET /status'(_b, _q, ctx) { return { needsSetup: !getSetting('pin'), authed: ctx.authed }; },
  'POST /setup'(b) {
    if (getSetting('pin')) throw new HttpError(403, 'Already set up');
    if (!/^\d{4,12}$/.test(String(b.pin))) throw new HttpError(400, 'PIN must be 4 to 12 digits');
    setSetting('pin', hashPin(String(b.pin)));
    return { ok: true };
  },
  'POST /login'(b, _q, ctx) {
    if (Date.now() < fails.until) throw new HttpError(429, 'Too many attempts. Wait a minute.');
    const stored = getSetting('pin');
    if (!stored || !checkPin(String(b.pin ?? ''), stored)) {
      if (++fails.count >= 5) { fails.count = 0; fails.until = Date.now() + 60_000; }
      throw new HttpError(401, 'Wrong PIN');
    }
    fails.count = 0;
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    ctx.setCookie = `ts_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`;
    return { ok: true };
  },
  'POST /logout'(_b, _q, ctx) {
    sessions.delete(ctx.token);
    ctx.setCookie = 'ts_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0';
    return { ok: true };
  },
  'GET /entries'(_b, q) {
    sweep();
    const from = Number(q.get('from')) || 0;
    const to = Number(q.get('to')) || Date.now() + 86400_000;
    const kind = q.get('kind');
    const text = `%${clean(q.get('q'))}%`;
    const rows = db.prepare(`SELECT * FROM entries WHERE check_in >= ? AND check_in < ?
      AND (? = '' OR kind = ?) AND (name LIKE ? OR company LIKE ? OR host LIKE ?)
      ORDER BY check_in DESC LIMIT 20000`).all(from, to, kind || '', kind || '', text, text, text);
    return { entries: rows, now: Date.now() };
  },
  'POST /entries'(b) {
    const f = entryFields(b);
    const r = db.prepare('INSERT INTO entries(kind, employee_id, name, company, host, check_in, check_out, missed, note) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(f.kind, f.employee_id, f.name, f.company, f.host, f.check_in, f.check_out, f.missed, f.note);
    return { id: Number(r.lastInsertRowid) };
  },
  'PUT /entries/:id'(b, _q, ctx) {
    const f = entryFields(b);
    const r = db.prepare('UPDATE entries SET kind=?, employee_id=?, name=?, company=?, host=?, check_in=?, check_out=?, missed=?, note=? WHERE id=?')
      .run(f.kind, f.employee_id, f.name, f.company, f.host, f.check_in, f.check_out, 0, f.note, int(ctx.id));
    if (!r.changes) throw new HttpError(404, 'Not found');
    return { ok: true };
  },
  'DELETE /entries/:id'(_b, _q, ctx) { db.prepare('DELETE FROM entries WHERE id=?').run(int(ctx.id)); return { ok: true }; },
  'POST /entries/:id/checkout'(_b, _q, ctx) {
    db.prepare('UPDATE entries SET check_out=?, missed=0 WHERE id=? AND check_out IS NULL').run(Date.now(), int(ctx.id));
    return { ok: true };
  },
  'GET /employees'() {
    sweep();
    return { employees: db.prepare(`SELECT e.id, e.name, e.active,
      (SELECT check_in FROM entries x WHERE x.employee_id=e.id AND x.check_out IS NULL) AS since,
      (SELECT COUNT(*) FROM entries x WHERE x.employee_id=e.id) AS entries FROM employees e ORDER BY e.active DESC, e.name`).all() };
  },
  'POST /employees'(b) {
    // Several names at once: one per line.
    const names = String(b.names ?? b.name ?? '').split(/[\n;,]+/).map((n) => clean(n)).filter(Boolean);
    need(names.length, 'Enter at least one name');
    const ins = db.prepare('INSERT INTO employees(name) VALUES(?) ON CONFLICT(name) DO UPDATE SET active=1');
    for (const n of names) ins.run(n);
    return { added: names.length };
  },
  'PUT /employees/:id'(b, _q, ctx) {
    const id = int(ctx.id);
    if (b.name !== undefined) {
      const name = need(clean(b.name), 'Name is required');
      try { db.prepare('UPDATE employees SET name=? WHERE id=?').run(name, id); } catch { throw new HttpError(409, 'That name already exists'); }
      db.prepare("UPDATE entries SET name=? WHERE employee_id=? AND kind='employee'").run(name, id);
    }
    if (b.active !== undefined) db.prepare('UPDATE employees SET active=? WHERE id=?').run(b.active ? 1 : 0, id);
    return { ok: true };
  },
  'DELETE /employees/:id'(_b, _q, ctx) {
    const id = int(ctx.id);
    const used = db.prepare('SELECT COUNT(*) c FROM entries WHERE employee_id=?').get(id).c;
    if (used) { db.prepare('UPDATE employees SET active=0 WHERE id=?').run(id); return { archived: true }; }
    db.prepare('DELETE FROM employees WHERE id=?').run(id);
    return { deleted: true };
  },
  'GET /settings'() { return { company: getSetting('company', 'Timesheet'), max_open_hours: Number(getSetting('max_open_hours', '16')) }; },
  'PUT /settings'(b) {
    if (b.company !== undefined) setSetting('company', clean(b.company, 60) || 'Timesheet');
    if (b.max_open_hours !== undefined) {
      const h = int(b.max_open_hours);
      if (!(h >= 1 && h <= 72)) throw new HttpError(400, 'Hours must be between 1 and 72');
      setSetting('max_open_hours', h);
    }
    return { ok: true };
  },
  'POST /pin'(b) {
    if (!checkPin(String(b.current ?? ''), getSetting('pin'))) throw new HttpError(401, 'Current PIN is wrong');
    if (!/^\d{4,12}$/.test(String(b.pin))) throw new HttpError(400, 'PIN must be 4 to 12 digits');
    setSetting('pin', hashPin(String(b.pin)));
    return { ok: true };
  },
};

/* ---------- routing ---------- */

const OPEN = new Set(['GET /status', 'POST /setup', 'POST /login', 'POST /logout']);

function route(table, method, sub) {
  for (const key of Object.keys(table)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const pp = pattern.split('/');
    const sp = sub.split('/');
    if (pp.length !== sp.length) continue;
    let id = null;
    const ok = pp.every((seg, i) => (seg === ':id' ? ((id = sp[i]), true) : seg === sp[i]));
    if (ok) return { handler: table[key], id, open: OPEN.has(key) };
  }
  return null;
}

const cookieToken = (req) => /(?:^|;\s*)ts_admin=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';

async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 100_000) throw new HttpError(413, 'Too large'); chunks.push(c); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

const send = (res, status, body, headers = {}) => {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers }).end(data);
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };

function serveStatic(res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname === '/admin' ? '/admin.html' : pathname;
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  try {
    const m = /^\/api\/(kiosk|admin)(\/.*)$/.exec(url.pathname);
    if (!m) return serveStatic(res, decodeURIComponent(url.pathname));
    if (req.method !== 'GET' && !String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'JSON only');
    const table = m[1] === 'kiosk' ? kiosk : admin;
    const hit = route(table, req.method ?? 'GET', m[2]);
    if (!hit) throw new HttpError(404, 'Not found');
    const token = cookieToken(req);
    const authed = (sessions.get(token) ?? 0) > Date.now();
    if (m[1] === 'admin' && !hit.open && !authed) throw new HttpError(401, 'Sign in required');
    const ctx = { authed, token, id: hit.id, setCookie: '' };
    const body = req.method === 'GET' ? {} : await readJson(req);
    const result = hit.handler(body, url.searchParams, ctx);
    send(res, 200, result, { 'Content-Type': 'application/json', ...(ctx.setCookie ? { 'Set-Cookie': ctx.setCookie } : {}) });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    send(res, status, { error: status === 500 ? 'Server error' : e.message }, { 'Content-Type': 'application/json' });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Timesheet running:\n  Kiosk  http://localhost:${PORT}\n  Admin  http://localhost:${PORT}/admin`);
});

// Index planner server. No packages to install: uses only what ships with Node 22.13 or newer.
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const { randomBytes, randomInt, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { EMAIL_DOMAIN, checkPassword, checkEmail } = require('./public/rules.js');

const env = process.env,
  PROD = env.NODE_ENV === 'production',
  PORT = +env.PORT || 3000;
if (PROD && !(env.RESEND_API_KEY && env.MAIL_FROM)) {
  console.error('Set RESEND_API_KEY and MAIL_FROM so the app can email verification codes.');
  process.exit(1);
}
const db = new DatabaseSync(env.DB_FILE || path.join(__dirname, 'planner.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, plan TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS codes(id TEXT PRIMARY KEY, kind TEXT NOT NULL, email TEXT NOT NULL, name TEXT, hash TEXT, code TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL);`);
const get = (q, ...a) => db.prepare(q).get(...a),
  run = (q, ...a) => db.prepare(q).run(...a);

const MIN = 60e3,
  DAY = 864e5,
  SESSION = 30 * DAY;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('hex');
const same = (a, b) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const kdf = (pw, salt) =>
  new Promise((ok, no) =>
    scrypt(pw, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 256 * 2 ** 20 }, (e, k) =>
      e ? no(e) : ok(k.toString('hex')),
    ),
  );
const hashPw = async (pw) => {
  const s = randomBytes(16).toString('hex');
  return s + ':' + (await kdf(pw, s));
};
const checkPw = async (pw, h) => {
  const [s, k] = h.split(':');
  return same(await kdf(pw, s), k);
};
const NOBODY = '00'.repeat(16) + ':' + '00'.repeat(32); // compared when an email has no account, so timing gives nothing away

class Fail extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(),
    h = hits.get(key);
  if (!h || h.until < now) {
    hits.set(key, { n: 1, until: now + ms });
    return;
  }
  if (++h.n > max) throw new Fail(429, 'Too many attempts. Please wait a while and try again.');
}
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (h.until < now) hits.delete(k);
  run('DELETE FROM codes WHERE expires<?', now);
  run('DELETE FROM sessions WHERE expires<?', now);
}, 10 * MIN).unref();

async function mail(to, subject, text) {
  if (!env.RESEND_API_KEY)
    return console.log(`\n--- Email to ${to} (test mode, not sent) ---\n${subject}\n${text}\n`);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to, subject, text }),
  });
  if (!r.ok) console.error('Email failed:', r.status, await r.text());
}
const send = (...a) => {
  mail(...a).catch((e) => console.error('Email failed:', e.message));
};
function newCode(kind, email, name = null, hash = null) {
  const id = token(),
    code = String(randomInt(1e6)).padStart(6, '0');
  run(
    'INSERT INTO codes(id,kind,email,name,hash,code,expires) VALUES(?,?,?,?,?,?,?)',
    id,
    kind,
    email,
    name,
    hash,
    sha(id + code),
    Date.now() + 15 * MIN,
  );
  return { id, code };
}
function useCode(kind, id, code) {
  const bad = new Fail(400, 'That code is wrong or has expired.');
  const c = get('SELECT * FROM codes WHERE id=? AND kind=? AND expires>?', String(id), kind, Date.now());
  if (!c || c.tries >= 5) throw bad;
  run('UPDATE codes SET tries=tries+1 WHERE id=?', c.id);
  if (!same(c.code, sha(c.id + String(code).trim()))) throw bad;
  run('DELETE FROM codes WHERE id=?', c.id);
  return c;
}
const cookie = (v, age) =>
  `sid=${v}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${PROD ? '; Secure' : ''}`;
function signIn(res, userId) {
  const t = token();
  run('INSERT INTO sessions VALUES(?,?,?)', sha(t), userId, Date.now() + SESSION);
  res.setHeader('Set-Cookie', cookie(t, SESSION / 1000));
}
const sid = (req) => (/(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1];
function me(req) {
  const t = sid(req),
    u =
      t &&
      get(
        'SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',
        sha(t),
        Date.now(),
      );
  if (!u) throw new Fail(401, 'Please sign in.');
  return u;
}
const need = (msg) => {
  if (msg) throw new Fail(400, msg);
};
const cleanEmail = (b) => {
  const e = String(b.email || '')
    .trim()
    .toLowerCase();
  need(checkEmail(e));
  return e;
};
const profile = (u) => ({ name: u.name, email: u.email, plan: u.plan ? JSON.parse(u.plan) : null });

const api = {
  'GET /api/me': (req) => profile(me(req)),
  async 'POST /api/signup'(req, res, b, ip) {
    limit('signup ' + ip, 20, 60 * MIN);
    const email = cleanEmail(b),
      name = String(b.name || '')
        .trim()
        .slice(0, 60),
      pw = String(b.password || '');
    need(name ? '' : 'Enter your name.');
    need(checkPassword(pw));
    limit('mail ' + email, 5, 60 * MIN);
    // The password stays with this one code, so nobody can slip their own password into your sign-up.
    const { id, code } = newCode('signup', email, name, await hashPw(pw));
    if (get('SELECT 1 FROM users WHERE email=?', email)) {
      run('DELETE FROM codes WHERE id=?', id);
      send(
        email,
        'You already have an Index planner profile',
        'Someone tried to sign up with this email. You already have a profile, so sign in instead, or use "Forgot password". If this wasn\'t you, ignore this email.',
      );
    } else
      send(
        email,
        'Your Index planner code',
        `Your code is ${code}. It works for 15 minutes. If you didn't ask for it, ignore this email.`,
      );
    return { id };
  },
  'POST /api/verify'(req, res, b, ip) {
    limit('code ' + ip, 40, 60 * MIN);
    const c = useCode('signup', b.id, b.code);
    if (get('SELECT 1 FROM users WHERE email=?', c.email))
      throw new Fail(400, 'This email already has a profile. Sign in instead.');
    signIn(
      res,
      run('INSERT INTO users(email,name,hash,created) VALUES(?,?,?,?)', c.email, c.name, c.hash, Date.now())
        .lastInsertRowid,
    );
    return { ok: true };
  },
  async 'POST /api/login'(req, res, b, ip) {
    const email = cleanEmail(b);
    limit('login ' + ip, 40, 15 * MIN);
    limit('login ' + email, 10, 15 * MIN);
    const u = get('SELECT * FROM users WHERE email=?', email),
      ok = await checkPw(String(b.password || '').slice(0, 200), u ? u.hash : NOBODY);
    if (!u || !ok) throw new Fail(400, 'Email or password is incorrect.');
    signIn(res, u.id);
    return { ok: true };
  },
  'POST /api/forgot'(req, res, b, ip) {
    limit('forgot ' + ip, 20, 60 * MIN);
    const email = cleanEmail(b);
    limit('mail ' + email, 5, 60 * MIN);
    if (!get('SELECT 1 FROM users WHERE email=?', email)) return { id: token() }; // same answer either way
    const { id, code } = newCode('reset', email);
    send(
      email,
      'Reset your Index planner password',
      `Your code is ${code}. It works for 15 minutes. If you didn't ask for it, ignore this email.`,
    );
    return { id };
  },
  async 'POST /api/reset'(req, res, b, ip) {
    limit('code ' + ip, 40, 60 * MIN);
    const pw = String(b.password || '');
    need(checkPassword(pw));
    const c = useCode('reset', b.id, b.code),
      hash = await hashPw(pw),
      u = get('SELECT id FROM users WHERE email=?', c.email);
    if (!u) throw new Fail(400, 'That code is wrong or has expired.');
    run('UPDATE users SET hash=? WHERE id=?', hash, u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
    signIn(res, u.id);
    return { ok: true };
  },
  'POST /api/logout'(req, res) {
    const t = sid(req);
    if (t) run('DELETE FROM sessions WHERE token=?', sha(t));
    res.setHeader('Set-Cookie', cookie('', 0));
    return { ok: true };
  },
  'PUT /api/plan'(req, res, b) {
    const u = me(req);
    need(
      Array.isArray(b.mods) && b.prefs && typeof b.prefs === 'object' ? '' : 'That plan could not be read.',
    );
    run('UPDATE users SET plan=? WHERE id=?', JSON.stringify(b), u.id);
    return { ok: true };
  },
  async 'POST /api/delete'(req, res, b) {
    const u = me(req);
    limit('login ' + u.email, 10, 15 * MIN);
    if (!(await checkPw(String(b.password || '').slice(0, 200), u.hash)))
      throw new Fail(400, 'Password is incorrect.');
    run('DELETE FROM codes WHERE email=?', u.email);
    run('DELETE FROM users WHERE id=?', u.id);
    res.setHeader('Set-Cookie', cookie('', 0));
    return { ok: true };
  },
};
async function body(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Fail(415, 'Send JSON.');
  let n = 0;
  const parts = [];
  for await (const c of req) {
    if ((n += c.length) > 5e5) throw new Fail(413, 'That is too large to save.');
    parts.push(c);
  }
  try {
    const b = JSON.parse(Buffer.concat(parts));
    if (b && typeof b === 'object') return b;
  } catch {}
  throw new Fail(400, 'That request could not be read.');
}
const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/logic.js': ['logic.js', 'text/javascript'],
  '/rules.js': ['rules.js', 'text/javascript'],
};
const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0],
    json = (s, o) => {
      res.writeHead(s, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(o));
    };
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    const f = req.method === 'GET' && FILES[url];
    if (f) {
      res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', f[0])));
    }
    const h = api[req.method + ' ' + url];
    if (!h) throw new Fail(404, 'Not found.');
    let b;
    if (req.method !== 'GET') {
      let from = null;
      try {
        from = new URL(req.headers.origin).host;
      } catch {}
      if (from !== req.headers.host) throw new Fail(403, 'Request blocked.'); // stops other sites acting as you
      b = await body(req);
    }
    const ip = env.TRUST_PROXY
      ? String(req.headers['x-forwarded-for'] || '')
          .split(',')
          .pop()
          .trim()
      : req.socket.remoteAddress;
    json(200, await h(req, res, b, ip));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (!res.headersSent)
      json(e.status || 500, {
        error: e instanceof Fail ? e.message : 'Something went wrong. Please try again.',
      });
  }
});
server.listen(PORT, env.HOST || (PROD ? '0.0.0.0' : '127.0.0.1'), () =>
  console.log(
    `Index planner is running at http://localhost:${PORT}\nOnly @${EMAIL_DOMAIN} emails can sign up.${env.RESEND_API_KEY ? '' : '\nTest mode: verification codes appear here instead of being emailed.'}`,
  ),
);

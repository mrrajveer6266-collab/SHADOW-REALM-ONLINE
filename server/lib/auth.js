// Secure auth: scrypt password hashing, HMAC-signed expiring tokens, rate limits.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { q } = require('./db');

let SECRET = process.env.AUTH_SECRET;
if (!SECRET) {
  const f = path.join(__dirname, '..', '..', 'data', '.secret');
  try { SECRET = fs.readFileSync(f, 'utf8'); } catch {
    SECRET = crypto.randomBytes(32).toString('hex');
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, SECRET, { mode: 0o600 }); } catch {}
  }
}
const TTL = 7 * 24 * 3600 * 1000;
const NAME_RE = /^[A-Za-z0-9_]{3,14}$/;

function hashPw(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString('hex'); }
function sign(payload) { return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('hex'); }
function makeToken(id) { return Buffer.from(sign(id + ':' + (Date.now() + TTL))).toString('base64url'); }
function verifyToken(tok) {
  try {
    const s = Buffer.from(String(tok), 'base64url').toString();
    const i = s.lastIndexOf('.'); const payload = s.slice(0, i), mac = s.slice(i + 1);
    const good = crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
    if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
    const [id, exp] = payload.split(':').map(Number);
    return exp > Date.now() ? id : null;
  } catch { return null; }
}

// per-IP sliding window limiter for auth attempts
const attempts = new Map();
function limited(ip, max = 8, win = 60000) {
  const now = Date.now(); const a = (attempts.get(ip) || []).filter(t => now - t < win);
  a.push(now); attempts.set(ip, a); return a.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of attempts) if (!v.some(t => now - t < 60000)) attempts.delete(k); }, 60000).unref();

function register(name, pw, ip) {
  if (limited(ip)) return { err: 'Too many attempts, wait a minute' };
  name = String(name || ''); pw = String(pw || '');
  if (!NAME_RE.test(name)) return { err: 'Name: 3-14 letters/numbers/_' };
  if (pw.length < 6 || pw.length > 64) return { err: 'Password: 6-64 characters' };
  if (q.userByName.get(name)) return { err: 'Name already taken' };
  const salt = crypto.randomBytes(16).toString('hex');
  const r = q.addUser.run(name, salt, hashPw(pw, salt), Date.now());
  return { id: Number(r.lastInsertRowid), name, token: makeToken(Number(r.lastInsertRowid)) };
}
function login(name, pw, ip) {
  if (limited(ip)) return { err: 'Too many attempts, wait a minute' };
  const u = q.userByName.get(String(name || ''));
  const salt = u ? u.salt : 'x'.repeat(32);
  const h = hashPw(String(pw || ''), salt);
  if (!u || h.length !== u.hash.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(u.hash))) return { err: 'Wrong name or password' };
  return { id: u.id, name: u.name, token: makeToken(u.id) };
}
module.exports = { register, login, verifyToken, limited };

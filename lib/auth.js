import crypto from 'node:crypto';
import { ready } from './db.js';

const COOKIE = 'gp_session';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sign = (secret, value) => crypto.createHmac('sha256', secret).update(value).digest('hex');

// One password for the whole dashboard. Either DASHBOARD_PASSWORD is set, or the first password
// entered becomes the owner's password (stored as a scrypt hash); after that, others are refused.
async function owner() {
  if (process.env.DASHBOARD_PASSWORD) {
    return { mode: 'env', secret: process.env.SESSION_SECRET || `pw:${process.env.DASHBOARD_PASSWORD}` };
  }
  const pool = await ready();
  const { rows } = await pool.query('SELECT password_hash, session_secret FROM owner WHERE id = 1');
  return rows[0] ? { mode: 'db', hash: rows[0].password_hash, secret: rows[0].session_secret } : { mode: 'unset' };
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}
function verifyHash(pw, stored) {
  const [salt, hex] = stored.split(':');
  const want = Buffer.from(hex, 'hex');
  const got = crypto.scryptSync(pw, salt, want.length);
  return crypto.timingSafeEqual(got, want);
}

// A deployed copy is public, so "first password wins" would let a stranger claim it.
// On Vercel (it always sets VERCEL=1) or with REQUIRE_DASHBOARD_PASSWORD=1, DASHBOARD_PASSWORD is required;
// first-sign-in setup only works on a machine you run yourself.
const deployed = () => Boolean(process.env.VERCEL) || process.env.REQUIRE_DASHBOARD_PASSWORD === '1';

export async function passwordState() {
  const mode = (await owner()).mode;
  if (mode !== 'unset') return 'ready';
  return deployed() ? 'unconfigured' : 'setup';
}

// Returns a session token on success, or null.
export async function login(input) {
  if (typeof input !== 'string' || input.length < 8 || input.length > 200) return null;
  let o = await owner();
  if (o.mode === 'env') {
    if (!crypto.timingSafeEqual(sha(input), sha(process.env.DASHBOARD_PASSWORD))) return null;
  } else if (o.mode === 'unset') {
    if (deployed()) return null;
    const pool = await ready();
    // ON CONFLICT: if two first sign-ins race, only one password is kept; the other is checked against it.
    await pool.query(
      'INSERT INTO owner (id, password_hash, session_secret) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
      [hashPassword(input), crypto.randomBytes(32).toString('hex')],
    );
    o = await owner();
    if (!verifyHash(input, o.hash)) return null;
  } else if (!verifyHash(input, o.hash)) {
    return null;
  }
  const exp = String(Date.now() + WEEK_MS);
  return `${exp}.${sign(o.secret, exp)}`;
}

export async function validToken(token, now = Date.now()) {
  if (typeof token !== 'string') return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < now) return false;
  const o = await owner();
  if (!o.secret) return false;
  const expected = sign(o.secret, exp);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export function readCookie(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(token, secure) {
  const maxAge = token ? WEEK_MS / 1000 : 0;
  return `${COOKIE}=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export const isAuthed = (req) => validToken(readCookie(req));

// Vercel cron sends "Authorization: Bearer $CRON_SECRET".
export function cronAllowed(req) {
  const s = process.env.CRON_SECRET;
  if (!s) return false;
  return crypto.timingSafeEqual(sha(req.headers.authorization || ''), sha(`Bearer ${s}`));
}

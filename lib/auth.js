import crypto from 'node:crypto';

const COOKIE = 'gp_session';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
// Changing DASHBOARD_PASSWORD (or SESSION_SECRET) signs everyone out.
const secret = () => process.env.SESSION_SECRET || `pw:${process.env.DASHBOARD_PASSWORD || ''}`;
const sign = (value) => crypto.createHmac('sha256', secret()).update(value).digest('hex');

export const passwordConfigured = () => Boolean(process.env.DASHBOARD_PASSWORD);

export function checkPassword(input) {
  const real = process.env.DASHBOARD_PASSWORD;
  if (!real || typeof input !== 'string' || !input) return false;
  return crypto.timingSafeEqual(sha(input), sha(real));
}

export function makeToken(now = Date.now()) {
  const exp = String(now + WEEK_MS);
  return `${exp}.${sign(exp)}`;
}

export function validToken(token, now = Date.now()) {
  if (!passwordConfigured() || typeof token !== 'string') return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < now) return false;
  const expected = sign(exp);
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
  const got = sha(req.headers.authorization || '');
  return crypto.timingSafeEqual(got, sha(`Bearer ${s}`));
}

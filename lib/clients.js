import { validWebhook } from './notifications.js';

// Clients of an agency. Each monitor can belong to one client (monitors.client_id) or to none.
export const slugify = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

// Validates a client form. `partial` allows edits that send only some fields.
export function validateClient(input, partial = false) {
  const out = {};
  const errors = [];
  const has = (k) => input[k] !== undefined;
  if (!partial || has('name')) {
    const name = String(input.name ?? '').trim();
    if (!name || name.length > 120) errors.push('Name is required (up to 120 characters)');
    out.name = name;
  }
  if (!partial || has('slug')) {
    const slug = String(input.slug ?? '').trim() ? String(input.slug).trim().toLowerCase() : slugify(out.name);
    if (!slug && ((partial && !has('name')) || (out.name && out.name.length <= 120))) errors.push('Enter a Slug using a-z, 0-9 and dashes; this name cannot generate one automatically');
    else if (slug && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60)) errors.push('Slug uses a-z, 0-9 and dashes (up to 60)');
    out.slug = slug;
  }
  if (!partial || has('logo_url')) {
    const v = String(input.logo_url ?? '').trim();
    if (v) { let ok = false; try { ok = new URL(v).protocol === 'https:'; } catch {} if (!ok) errors.push('Logo URL must start with https://'); }
    out.logo_url = v || null;
  }
  if (!partial || has('accent')) {
    const v = String(input.accent ?? '').trim();
    if (v && !/^#[0-9a-fA-F]{6}$/.test(v)) errors.push('Accent colour must look like #0F7A57');
    out.accent = v ? v.toUpperCase() : null;
  }
  if (!partial || has('contact_email')) {
    const v = String(input.contact_email ?? '').trim();
    if (v && (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) errors.push('Contact email is not valid');
    out.contact_email = v || null;
  }
  if (has('webhook_url')) {
    const v = String(input.webhook_url ?? '').trim();
    if (v && !validWebhook(v)) errors.push('Webhook must be a Slack or Discord HTTPS webhook URL');
    out.webhook_url = v || null;
  }
  return { value: out, errors };
}

// null / '' means "No client"; otherwise a positive whole number.
export function parseClientId(v) {
  if (v === null || v === '' || v === undefined) return { value: null };
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? { value: n } : { error: 'Client is not valid' };
}

const dbError = (e) => {
  if (e.code === '23505') return Object.assign(new Error('That slug is already used by another client'), { status: 409 });
  if (e.code === '23503') return Object.assign(new Error('Client not found'), { status: 400 });
  return e;
};

export async function listClients(pool) {
  const { rows } = await pool.query(
    `SELECT c.*, (SELECT count(*)::int FROM monitors m WHERE m.client_id = c.id) AS monitor_count
     FROM clients c ORDER BY lower(c.name), c.id`);
  return rows;
}

export async function createClient(pool, value) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO clients (name, slug, logo_url, accent, contact_email, webhook_url) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [value.name, value.slug, value.logo_url, value.accent, value.contact_email, value.webhook_url ?? null]);
    return rows[0];
  } catch (e) { throw dbError(e); }
}

export async function updateClient(pool, id, value) {
  const keys = Object.keys(value);
  if (!keys.length) throw Object.assign(new Error('Nothing to change'), { status: 400 });
  try {
    const { rows } = await pool.query(
      `UPDATE clients SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...keys.map((k) => value[k])]);
    return rows[0] || null;
  } catch (e) { throw dbError(e); }
}

// Deletes the client; its monitors stay and move to "No client". Returns how many moved, or null if not found.
export async function deleteClient(pool, id) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const moved = await c.query('UPDATE monitors SET client_id = NULL WHERE client_id = $1', [id]);
    const del = await c.query('DELETE FROM clients WHERE id = $1', [id]);
    await c.query('COMMIT');
    return del.rowCount ? moved.rowCount : null;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

export { dbError as clientDbError };

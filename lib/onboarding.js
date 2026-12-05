// Demo records are paused and have no invented checks, incidents or alert destinations.
// A transaction lock serializes double taps and is released if the worker stops.
export async function loadDemoData(pool) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(73106, 1)');
    const existing = await db.query('SELECT 1 FROM monitors LIMIT 1');
    if (existing.rowCount) {
      await db.query('COMMIT');
      return { created: false };
    }
    const client = await db.query(`INSERT INTO clients(name, slug)
      VALUES ('Demo · Example Studio', 'ghostpulse-demo') ON CONFLICT (slug) DO NOTHING RETURNING id`);
    if (!client.rowCount) throw Object.assign(new Error('Demo client already exists. Add a monitor manually.'), { status: 409 });
    await db.query(`INSERT INTO monitors(name, url, client_id, paused)
      VALUES ('Demo · Example website (paused)', 'https://example.com/', $1, true)`, [client.rows[0].id]);
    await db.query('COMMIT');
    return { created: true };
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

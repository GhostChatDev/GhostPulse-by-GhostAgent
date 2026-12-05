import { randomUUID } from 'node:crypto';

// Give this suite its own namespace, even if DATABASE_URL points to a populated database.
export async function isolateClientDatabase(connectionString, admin) {
  const schema = `client_test_${randomUUID().replaceAll('-', '')}`;
  const scoped = new URL(connectionString);
  // Do not inherit a search_path that could expose application tables to destructive SQL.
  scoped.searchParams.set('options', `-c search_path=${schema}`);
  await admin.query(`CREATE SCHEMA "${schema}"`);
  return {
    connectionString: scoped.toString(),
    async cleanup() {
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    },
  };
}

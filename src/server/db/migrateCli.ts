import { getDb } from './client.ts';
import { runMigrations } from './migrate.ts';

async function main() {
  const db = getDb();
  await runMigrations(db);
  console.log(`Database schema migrated successfully (${db.dialect}).`);
  await db.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

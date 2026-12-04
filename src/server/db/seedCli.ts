import { getDb } from './client.ts';
import { seedDemoData } from './seed.ts';

async function main() {
  const db = getDb();
  await seedDemoData(db);
  console.log('Demonstration data seeded successfully.');
  await db.close();
}

main().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});

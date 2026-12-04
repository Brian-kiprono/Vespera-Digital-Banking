import type { Request, Response } from 'express';
import { getDb } from '../src/server/db/client.ts';
import { runMigrations } from '../src/server/db/migrate.ts';
import { seedDemoData } from '../src/server/db/seed.ts';
import { createExpressApp } from '../src/server/app.ts';

let initialized = false;

export default async function handler(req: Request, res: Response) {
  const db = getDb();
  if (!initialized) {
    await runMigrations(db);
    await seedDemoData(db);
    initialized = true;
  }
  const app = createExpressApp(db);
  return app(req, res);
}

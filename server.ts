import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { getServerConfig } from './src/server/config/env.ts';
import { getDb } from './src/server/db/client.ts';
import { runMigrations } from './src/server/db/migrate.ts';
import { seedDemoData } from './src/server/db/seed.ts';
import { createExpressApp } from './src/server/app.ts';

async function startServer() {
  const cfg = getServerConfig();
  const db = getDb();

  await runMigrations(db);
  await seedDemoData(db);

  const app = createExpressApp(db);

  if (!cfg.isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          maxAge: '1h',
          index: false,
        })
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(cfg.port, '0.0.0.0', () => {
    console.log(
      `Vespera Digital Banking listening on http://localhost:${cfg.port} (${cfg.nodeEnv}, db=${db.dialect})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Vespera Digital Banking server:', err);
  process.exit(1);
});

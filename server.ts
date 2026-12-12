import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createDatabase, seedDemoWorkspaceIfEmpty } from './src/server/db/database.ts';
import { createApiApp } from './src/server/app.ts';
import { logStructured } from './src/server/common/errors.ts';

async function startServer() {
  const db = createDatabase();
  seedDemoWorkspaceIfEmpty(db);

  const app = createApiApp(db);
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    logStructured('info', 'server_started', { port, mode: isProd ? 'production' : 'development' });
  });
}

startServer().catch((err) => {
  console.error('Failed to start MTAANEX server:', err);
  process.exit(1);
});

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerTalkoAiRoutes } from './server/talkoAi.ts';
import { registerSparkInternalRoutes } from './server/sparkConfigService.ts';
import { registerStaffChatLogRoutes } from './server/staffChatLogs.ts';
import { registerStaffModerationRoutes } from './server/staffModeration.ts';
import { registerGroupManagementRoutes } from './server/groupManagement.ts';
import { registerProfileStatusRoutes } from './server/profileStatus.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.get(['/health', '/api/health'], (_req, res) => {
    res.status(200).json({ ok: true, status: 'ok' });
  });

  registerTalkoAiRoutes(app);
  registerSparkInternalRoutes(app);
  registerStaffChatLogRoutes(app);
  registerStaffModerationRoutes(app);
  registerGroupManagementRoutes(app);
  registerProfileStatusRoutes(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir) && fs.existsSync(indexPath)) {
      app.use(express.static(distDir));
      app.use((req, res) => {
        if (req.path.startsWith('/api/') || req.path === '/health') {
          res.status(404).json({ error: 'Bulunamadı.' });
          return;
        }
        res.sendFile(indexPath);
      });
    } else {
      console.error('Production build not found at dist/index.html. Run npm run build first.');
      app.use((_req, res) => {
        res.status(503).json({ error: 'Uygulama derlemesi (dist) bulunamadı.' });
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Talko server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });

  // Render reverse proxy and long-lived SSE stream compatibility
  server.keepAliveTimeout = 61_000;
  server.headersTimeout = 65_000;
  server.requestTimeout = 0;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down gracefully...`);

    const forceExitTimer = setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref?.();

    server.closeAllConnections?.();
    server.close((err) => {
      clearTimeout(forceExitTimer);
      if (err) {
        console.error('Error closing server:', err);
        process.exit(1);
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Talko server:', err);
  process.exit(1);
});

import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { config, ensureRuntimeDirs } from './backend/app/config.ts';
import { getDb } from './backend/app/db/database.ts';
import { seedInitialKnowledgeBase } from './backend/app/db/seed.ts';
import { createDocumentsRouter } from './backend/app/api/documents.ts';
import { createKnowledgeBaseRouter } from './backend/app/api/knowledge_base.ts';
import { createQaRouter } from './backend/app/api/qa.ts';
import { createInferenceRouter } from './backend/app/api/inference.ts';
import { createSettingsRouter } from './backend/app/api/settings.ts';
import { createDebugRouter } from './backend/app/api/debug.ts';

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', engine: 'symbolic-ai-only', nlp_rag_enabled: false });
  });

  app.use('/api/documents', createDocumentsRouter());
  app.use('/api/kb', createKnowledgeBaseRouter());
  app.use('/api/qa', createQaRouter());
  app.use('/api/inference', createInferenceRouter());
  app.use('/api/settings', createSettingsRouter());
  app.use('/api/debug', createDebugRouter());

  // Structured 404 for unknown /api routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ detail: 'API endpoint not found.' });
  });

  // Global Express error handler — never leak raw stack traces to clients (Section 14)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[KnowledgeVault] Unhandled server error:', err);
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      status < 500 && err instanceof Error
        ? err.message
        : 'An unexpected internal error occurred while processing the request.';
    res.status(status).json({ detail: message });
  });

  return app;
}

async function startServer() {
  ensureRuntimeDirs();
  getDb();
  await seedInitialKnowledgeBase();

  const app = createApiApp();
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`KNOWLEDGEVAULT server listening on http://0.0.0.0:${config.port}`);
  });
}

// Start HTTP server only when executed as entrypoint
if (
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'))
) {
  startServer().catch((err) => {
    console.error('Failed to start KNOWLEDGEVAULT server:', err);
    process.exit(1);
  });
}

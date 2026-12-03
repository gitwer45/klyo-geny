import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { initDatabase } from './server/db.ts';
import authRoutes from './server/routes/auth.ts';
import adminRoutes from './server/routes/admin.ts';
import resellerRoutes from './server/routes/reseller.ts';
import webhookRoutes from './server/routes/webhooks.ts';
import eventsRoutes from './server/routes/events.ts';
import tenantsRoutes from './server/routes/tenants.ts';
import payoutsRoutes from './server/routes/payouts.ts';
import automationRoutes from './server/routes/automation.ts';
import partnerApiRoutes from './server/routes/partnerApi.ts';
import publicShopRoutes from './server/routes/publicShop.ts';
import searchRoutes from './server/routes/search.ts';
import downloadsRoutes, { syncAppVersionsFromUpstream, warmDownloadsCache } from './server/routes/downloads.ts';
import { requireAuth } from './server/security.ts';
import { getAppDownloadsConfig } from './server/tenantUtils.ts';
import { startGenyPollingWorker, syncPlansFromGeny } from './server/genyClient.ts';
import { startTelegramBotWorker } from './server/telegramBot.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Raw body parser exclusively for Geny HMAC-SHA256 webhook verification
  app.use('/api/webhooks/geny', express.raw({ type: 'application/json', limit: '64kb' }));

  app.use(express.json({ limit: '64kb' }));

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/reseller', resellerRoutes);
  app.use('/api/tenants', tenantsRoutes);
  app.use('/api/payouts', payoutsRoutes);
  app.use('/api/automation', automationRoutes);
  app.use('/api/v1/partner', partnerApiRoutes);
  app.use('/api/public/shop', publicShopRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/downloads', downloadsRoutes);
  app.use('/api/webhooks', webhookRoutes);
  app.use('/api/events', eventsRoutes);

  app.get('/api/public/portal-info', async (_req, res) => {
    void syncAppVersionsFromUpstream({ warmFiles: true });
    const appDownloads = await getAppDownloadsConfig();
    res.json({ app_downloads: appDownloads });
  });

  app.get('/api/app-downloads', requireAuth, async (req, res) => {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    if (force) {
      const appDownloads = await syncAppVersionsFromUpstream({ force: true, warmFiles: true });
      res.json({ app_downloads: appDownloads });
      return;
    }
    const synced = await Promise.race([
      syncAppVersionsFromUpstream({ warmFiles: true }),
      getAppDownloadsConfig().then((cfg) => new Promise<typeof cfg>((resolve) => setTimeout(() => resolve(cfg), 2500))),
    ]);
    res.json({ app_downloads: synced });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'klyo' });
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});`
      );
    });
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('export {};\n');
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'klyo-disable-hmr-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middlewareMode */',
                ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', async () => {
    console.log(`KLYO server listening on http://0.0.0.0:${PORT}`);
    await syncPlansFromGeny().catch(() => undefined);
    startGenyPollingWorker();
    startTelegramBotWorker();
    setTimeout(() => {
      void warmDownloadsCache();
    }, 4000).unref();
    setInterval(() => {
      void syncAppVersionsFromUpstream({ force: true, warmFiles: true });
    }, 15 * 60 * 1000).unref();
  });
}

startServer();

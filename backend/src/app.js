/**
 * Construction de l'application Express (séparée de server.js pour
 * pouvoir la tester sans ouvrir de port réseau).
 *
 * Express 5 transmet automatiquement les erreurs des routes `async`
 * au gestionnaire d'erreurs : pas besoin de try/catch dans les routes.
 */
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { profileRoutes } from './api/routes/profileRoutes.js';
import { vehicleRoutes } from './api/routes/vehicleRoutes.js';
import { settingsRoutes } from './api/routes/settingsRoutes.js';
import { chargeRoutes } from './api/routes/chargeRoutes.js';
import { mobileRoutes, publicAccessGuard } from './api/routes/mobileRoutes.js';
import { errorHandler } from './api/errorHandler.js';

/**
 * @param {object} container services créés par createContainer()
 * @param {object} options
 * @param {string} [options.staticDir] build du frontend React à servir
 * @param {string} [options.mobileDir] build de l'application mobile (servie sur /m/)
 * @param {string} [options.apkFile]   APK Android à proposer au téléchargement (/m/ma-recharge.apk)
 */
export function createApp(container, { staticDir, mobileDir, apkFile, logger = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(publicAccessGuard());
  app.use(express.json());

  app.use('/api/mobile', mobileRoutes(container.sessions));
  app.use('/api/profiles', profileRoutes(container.profiles));
  app.use('/api/vehicles', vehicleRoutes(container.vehicles, container.webFinder));
  app.use('/api/settings', settingsRoutes(container.settings));
  app.use('/api', chargeRoutes(container.charging, container.sessions, container.monitor));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue.', code: 'UNKNOWN_ROUTE' }));

  // Application Android : téléchargement direct depuis le téléphone (sans Play Store)
  app.get('/m/ma-recharge.apk', (_req, res, next) => {
    if (!apkFile || !existsSync(apkFile)) return next();
    res.set('Cache-Control', 'no-cache');
    res.download(apkFile, 'ma-recharge.apk', { headers: { 'Content-Type': 'application/vnd.android.package-archive' } });
  });

  // Application mobile (PWA). Le service worker ne doit jamais être mis en
  // cache par le navigateur, sinon les mises à jour n'arrivent pas.
  if (mobileDir && existsSync(mobileDir)) {
    app.use(
      '/m',
      express.static(mobileDir, {
        setHeaders: (res, path) => {
          if (path.endsWith('sw.js') || path.endsWith('.html')) res.set('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get(/^\/m(\/.*)?$/, (_req, res) => res.sendFile(join(mobileDir, 'index.html')));
  }

  // En production, le backend sert aussi l'interface React compilée :
  // Chromium (mode kiosque) n'a qu'à ouvrir http://localhost:3000
  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    // Toute autre URL renvoie index.html (navigation gérée par React)
    app.use((_req, res) => res.sendFile(join(staticDir, 'index.html')));
  }

  app.use(errorHandler(logger));
  return app;
}
